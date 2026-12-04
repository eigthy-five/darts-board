/**
 * High-Score N-Round Darts Game Engine.
 * Supports 2..6 players, N rounds, 3 darts per turn, full undo/edit,
 * live leaderboard, and final-round clutch math.
 */

export class DartsGame {
  constructor(playerNames = ['Player 1', 'Player 2'], totalRounds = 10) {
    this.id = `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.createdAt = new Date().toISOString();
    this.updatedAt = this.createdAt;
    this.totalRounds = Math.max(1, Math.min(50, Math.floor(totalRounds) || 10));
    this.players = playerNames
      .map((name, idx) => (name || `Player ${idx + 1}`).trim() || `Player ${idx + 1}`)
      .map((name, id) => ({
        id,
        name,
        // rounds[r] = array of 0..3 dart objects for round r
        rounds: Array.from({ length: this.totalRounds }, () => []),
      }));

    this.currentRound = 0; // 0-indexed
    this.currentPlayerIdx = 0;
    this.isFinished = false;
    this.history = []; // stack of snapshots for reliable undo
  }

  /**
   * Serialize full game state (including undo history) for localStorage / JSON export.
   */
  toJSON() {
    this.updatedAt = new Date().toISOString();
    return {
      version: 1,
      id: this.id,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      totalRounds: this.totalRounds,
      currentRound: this.currentRound,
      currentPlayerIdx: this.currentPlayerIdx,
      isFinished: this.isFinished,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        rounds: p.rounds.map((r) => r.map((d) => ({ ...d }))),
      })),
      history: this.history.slice(-40),
    };
  }

  /**
   * Rehydrate a DartsGame instance from a serialized JSON object.
   */
  static fromJSON(data) {
    if (!data || !Array.isArray(data.players) || data.players.length === 0) {
      throw new Error('Invalid saved match data');
    }
    const totalRounds = Math.max(1, Math.min(50, Math.floor(data.totalRounds) || 10));
    const names = data.players.map((p, i) => p?.name || `Player ${i + 1}`);
    const game = new DartsGame(names, totalRounds);

    game.id = data.id || game.id;
    game.createdAt = data.createdAt || game.createdAt;
    game.updatedAt = data.updatedAt || game.createdAt;
    game.currentRound = Math.max(0, Math.min(totalRounds - 1, Number(data.currentRound) || 0));
    game.currentPlayerIdx = Math.max(0, Math.min(game.players.length - 1, Number(data.currentPlayerIdx) || 0));
    game.isFinished = Boolean(data.isFinished);

    game.players.forEach((p, idx) => {
      const savedRounds = data.players[idx]?.rounds;
      if (Array.isArray(savedRounds)) {
        p.rounds = Array.from({ length: totalRounds }, (_, r) =>
          Array.isArray(savedRounds[r]) ? savedRounds[r].slice(0, 3).map((d) => ({ ...d })) : []
        );
      }
    });

    if (Array.isArray(data.history)) {
      game.history = data.history;
    }

    return game;
  }

  get currentPlayer() {
    return this.players[this.currentPlayerIdx];
  }

  get currentTurnDarts() {
    if (this.isFinished) return [];
    return this.currentPlayer.rounds[this.currentRound];
  }

  get isTurnComplete() {
    return !this.isFinished && this.currentTurnDarts.length >= 3;
  }

  get isLastRound() {
    return this.currentRound === this.totalRounds - 1;
  }

  get isLastTurnOfMatch() {
    return this.isLastRound && this.currentPlayerIdx === this.players.length - 1;
  }

  _snapshot() {
    return {
      currentRound: this.currentRound,
      currentPlayerIdx: this.currentPlayerIdx,
      isFinished: this.isFinished,
      roundsByPlayer: this.players.map((p) => p.rounds.map((r) => r.map((d) => ({ ...d })))),
    };
  }

  _pushHistory() {
    this.history.push(this._snapshot());
    if (this.history.length > 200) this.history.shift();
  }

  /**
   * Record a dart for the current player's active turn.
   * Returns { accepted, dart, turnComplete, turnTotal }.
   */
  recordDart(dart) {
    if (this.isFinished) return { accepted: false, reason: 'match-finished' };
    const turn = this.currentTurnDarts;
    if (turn.length >= 3) {
      return { accepted: false, reason: 'turn-full' };
    }

    this._pushHistory();
    const entry = {
      score: dart.score,
      multiplier: dart.multiplier,
      sector: dart.sector,
      label: dart.label,
      ring: dart.ring,
      bx: dart.bx,
      by: dart.by,
      source: dart.source || 'manual',
    };
    turn.push(entry);

    const turnTotal = turn.reduce((sum, d) => sum + d.score, 0);
    return {
      accepted: true,
      dart: entry,
      dartIndex: turn.length - 1,
      turnComplete: turn.length >= 3,
      turnTotal,
    };
  }

  /**
   * Edit a specific dart slot (0, 1, or 2) in the current turn.
   */
  editCurrentTurnDart(slotIndex, newDart) {
    if (this.isFinished) return false;
    const turn = this.currentTurnDarts;
    if (slotIndex < 0 || slotIndex >= turn.length) return false;

    this._pushHistory();
    turn[slotIndex] = {
      score: newDart.score,
      multiplier: newDart.multiplier,
      sector: newDart.sector,
      label: newDart.label,
      ring: newDart.ring,
      bx: newDart.bx,
      by: newDart.by,
      source: 'edited',
    };
    return true;
  }

  /**
   * Advance to the next player's turn (or finish the match if it was the final turn).
   * If fewer than 3 darts were thrown, fills remaining darts with MISS only if `padMisses` is true.
   */
  nextTurn({ padMisses = false } = {}) {
    if (this.isFinished) return { finished: true };

    this._pushHistory();
    const turn = this.currentTurnDarts;
    if (padMisses) {
      while (turn.length < 3) {
        turn.push({ score: 0, multiplier: 0, sector: 0, label: 'MISS', ring: 'miss', bx: 1.15, by: 0, source: 'auto' });
      }
    }

    if (this.currentPlayerIdx < this.players.length - 1) {
      this.currentPlayerIdx += 1;
    } else if (this.currentRound < this.totalRounds - 1) {
      this.currentPlayerIdx = 0;
      this.currentRound += 1;
    } else {
      this.isFinished = true;
    }

    return {
      finished: this.isFinished,
      currentRound: this.currentRound,
      currentPlayerIdx: this.currentPlayerIdx,
    };
  }

  /**
   * Undo the most recent action (dart, edit, or turn transition).
   */
  undo() {
    if (this.history.length === 0) return false;
    const prev = this.history.pop();
    this.currentRound = prev.currentRound;
    this.currentPlayerIdx = prev.currentPlayerIdx;
    this.isFinished = prev.isFinished;
    this.players.forEach((p, idx) => {
      p.rounds = prev.roundsByPlayer[idx];
    });
    return true;
  }

  /**
   * Compute full stats for a player.
   */
  getPlayerStats(playerIdx) {
    const p = this.players[playerIdx];
    let totalScore = 0;
    let totalDarts = 0;
    let bestRound = 0;
    let trebles = 0;
    let doubles = 0;
    let bulls = 0;
    let misses = 0;

    const roundTotals = p.rounds.map((darts) => {
      if (darts.length === 0) return null;
      let rSum = 0;
      for (const d of darts) {
        rSum += d.score;
        totalDarts += 1;
        if (d.ring === 'treble') trebles += 1;
        else if (d.ring === 'double') doubles += 1;
        else if (d.ring === 'inner-bull' || d.ring === 'outer-bull') bulls += 1;
        else if (d.ring === 'miss') misses += 1;
      }
      totalScore += rSum;
      if (rSum > bestRound) bestRound = rSum;
      return rSum;
    });

    const threeDartAvg = totalDarts > 0 ? (totalScore / totalDarts) * 3 : 0;

    return {
      id: p.id,
      name: p.name,
      totalScore,
      totalDarts,
      threeDartAvg,
      bestRound,
      trebles,
      doubles,
      bulls,
      misses,
      roundTotals,
    };
  }

  /**
   * Sorted standings (highest score first).
   */
  getStandings() {
    const stats = this.players.map((_, idx) => this.getPlayerStats(idx));
    return stats.sort((a, b) => b.totalScore - a.totalScore || b.bestRound - a.bestRound);
  }

  /**
   * Compute live lead / clutch-target messaging for the active player.
   */
  getClutchStatus() {
    const standings = this.getStandings();

    if (this.isFinished) {
      const topScore = standings[0].totalScore;
      const winners = standings.filter((s) => s.totalScore === topScore);
      if (winners.length > 1) {
        return {
          mode: 'tie',
          headline: `It's a Draw at ${topScore} pts!`,
          detail: `${winners.map((w) => w.name).join(' & ')} tied for first.`,
          winners,
        };
      }
      const margin = standings.length > 1 ? topScore - standings[1].totalScore : topScore;
      return {
        mode: 'winner',
        headline: `${winners[0].name} Wins!`,
        detail: `${topScore} pts (+${margin} over ${standings[1]?.name ?? 'field'})`,
        winners,
      };
    }

    const me = this.getPlayerStats(this.currentPlayerIdx);
    const others = this.players
      .map((_, i) => (i === this.currentPlayerIdx ? null : this.getPlayerStats(i)))
      .filter(Boolean)
      .sort((a, b) => b.totalScore - a.totalScore);

    const topOpponent = others[0];
    if (!topOpponent) {
      return {
        mode: 'solo',
        headline: `Score: ${me.totalScore}`,
        detail: `Round ${this.currentRound + 1} of ${this.totalRounds}`,
      };
    }

    const diff = me.totalScore - topOpponent.totalScore;
    const dartsLeftThisTurn = 3 - this.currentTurnDarts.length;
    const roundsAfterThis = this.totalRounds - 1 - this.currentRound;
    const totalDartsLeft = dartsLeftThisTurn + roundsAfterThis * 3;

    // Final round, very last player throwing — exact target math!
    if (this.isLastTurnOfMatch) {
      const neededToTie = topOpponent.totalScore - me.totalScore;
      const neededToWin = neededToTie + 1;

      if (neededToWin <= 0) {
        return {
          mode: 'clinched-win',
          headline: `${me.name} takes the lead (+${me.totalScore - topOpponent.totalScore})!`,
          detail:
            dartsLeftThisTurn > 0
              ? `Victory clinched with ${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} to spare.`
              : `Finish match to crown ${me.name}!`,
          neededToWin: 0,
          neededToTie: 0,
        };
      }

      if (dartsLeftThisTurn === 0) {
        if (neededToTie === 0) {
          return {
            mode: 'tie',
            headline: `All tied at ${me.totalScore}!`,
            detail: `Finish match to record the draw.`,
            neededToWin: 1,
            neededToTie: 0,
          };
        }
        return {
          mode: 'clinched-loss',
          headline: `${topOpponent.name} holds on by ${neededToTie}!`,
          detail: `Final turn complete — verify darts or finish match.`,
          neededToWin,
          neededToTie,
        };
      }

      const maxPossible = dartsLeftThisTurn * 60;
      if (neededToWin > maxPossible) {
        if (neededToTie <= maxPossible) {
          return {
            mode: 'clutch',
            headline: `Need ${neededToTie} in ${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} to TIE`,
            detail: `Max possible is ${maxPossible} (${(neededToTie / dartsLeftThisTurn).toFixed(1)}/dart needed to tie).`,
            neededToWin,
            neededToTie,
          };
        }
        return {
          mode: 'clinched-loss',
          headline: `${topOpponent.name} has clinched it!`,
          detail: `${me.name} needs ${neededToWin}, max possible in ${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} is ${maxPossible}.`,
          neededToWin,
          neededToTie,
        };
      }

      const avgNeeded = (neededToWin / dartsLeftThisTurn).toFixed(1);
      return {
        mode: 'clutch',
        headline: `Need ${neededToWin} in ${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} to win`,
        detail: `Avg ${avgNeeded}/dart needed (${neededToTie} to tie ${topOpponent.name}).`,
        neededToWin,
        neededToTie,
      };
    }

    // Final round, earlier player throwing
    if (this.isLastRound) {
      if (diff > 0) {
        return {
          mode: 'leading',
          headline: `Final Round — ${me.name} leads by +${diff}`,
          detail: `${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} left to build a target for ${topOpponent.name}.`,
        };
      }
      if (diff === 0) {
        return {
          mode: 'tied',
          headline: `Final Round — Tied at ${me.totalScore}!`,
          detail: `Every point counts with ${dartsLeftThisTurn} dart${dartsLeftThisTurn === 1 ? '' : 's'} left.`,
        };
      }
      return {
        mode: 'trailing',
        headline: `Final Round — Trailing ${topOpponent.name} by ${-diff}`,
        detail: `Need ${-diff + 1} just to jump ahead before ${topOpponent.name} throws.`,
      };
    }

    // Regular rounds (1 .. N-1)
    if (diff > 0) {
      return {
        mode: 'leading',
        headline: `${me.name} leads by +${diff}`,
        detail: `Round ${this.currentRound + 1} of ${this.totalRounds} · ${totalDartsLeft} darts left in match`,
      };
    }
    if (diff === 0) {
      return {
        mode: 'tied',
        headline: `All square at ${me.totalScore}`,
        detail: `Round ${this.currentRound + 1} of ${this.totalRounds} · ${totalDartsLeft} darts left in match`,
      };
    }
    return {
      mode: 'trailing',
      headline: `Trailing ${topOpponent.name} by ${-diff}`,
      detail: `Round ${this.currentRound + 1} of ${this.totalRounds} · ${totalDartsLeft} darts left in match`,
    };
  }
}

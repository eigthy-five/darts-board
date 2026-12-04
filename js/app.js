/**
 * Main Application Controller for Darts Scoreboard.
 * N-Round High Score Darts with Interactive Board, Live Clutch Math,
 * Auto-Save Active Match, Saved Game History, JSON Export/Import, and Voice Announcer.
 */

import { makeDart, renderInteractiveBoard } from './dartboard.js';
import { DartsGame } from './game.js';
import { DartsAudio } from './audio.js';
import {
  buildExportPayload,
  clearActiveMatch,
  deleteSavedMatch,
  importMatchesFromPayload,
  listSavedMatches,
  loadActiveMatch,
  loadSetup,
  saveActiveMatch,
  saveMatchToHistory,
  saveSetup,
} from './storage.js';

// ================= STATE =================
let game = null;
let boardWidget = null;
let editingSlotIdx = null;

// Auto-end turn after 3 darts
let autoAdvanceTimer = null;
let autoAdvanceCountdown = 0;
const AUTO_ADVANCE_SECONDS = 3;

const audio = new DartsAudio();

// ================= DOM REFS =================
const el = {
  viewSetup: document.getElementById('view-setup'),
  viewMatch: document.getElementById('view-match'),
  resumeBanner: document.getElementById('resume-banner'),
  resumeSummary: document.getElementById('resume-summary'),
  btnResumeActive: document.getElementById('btn-resume-active'),
  btnDiscardActive: document.getElementById('btn-discard-active'),
  playerInputs: document.getElementById('player-inputs'),
  btnAddPlayer: document.getElementById('btn-add-player'),
  roundPresets: document.getElementById('round-presets'),
  roundsInput: document.getElementById('rounds-input'),
  btnStartMatch: document.getElementById('btn-start-match'),
  btnSetupSaved: document.getElementById('btn-setup-saved'),
  savedCountSetup: document.getElementById('saved-count-setup'),

  roundBadge: document.getElementById('round-badge'),
  btnSaveMatch: document.getElementById('btn-save-match'),
  btnOpenSaved: document.getElementById('btn-open-saved'),
  btnToggleAudio: document.getElementById('btn-toggle-audio'),
  btnNewGame: document.getElementById('btn-new-game'),

  clutchBanner: document.getElementById('clutch-banner'),
  clutchHeadline: document.getElementById('clutch-headline'),
  clutchDetail: document.getElementById('clutch-detail'),

  scoreboardCards: document.getElementById('scoreboard-cards'),
  activePlayerName: document.getElementById('active-player-name'),
  turnTotal: document.getElementById('turn-total'),
  editHint: document.getElementById('edit-hint'),
  editSlotNum: document.getElementById('edit-slot-num'),
  btnCancelEdit: document.getElementById('btn-cancel-edit'),
  dartSlots: document.getElementById('dart-slots'),
  btnUndo: document.getElementById('btn-undo'),
  btnMiss: document.getElementById('btn-miss'),
  btnNextTurn: document.getElementById('btn-next-turn'),
  historyTable: document.getElementById('history-table'),

  boardContainer: document.getElementById('interactive-board-container'),
  hoverReadout: document.getElementById('hover-readout'),

  modalSaved: document.getElementById('modal-saved'),
  savedBackdrop: document.getElementById('saved-backdrop'),
  btnCloseSaved: document.getElementById('btn-close-saved'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnImportJson: document.getElementById('btn-import-json'),
  inputImportFile: document.getElementById('input-import-file'),
  savedGamesList: document.getElementById('saved-games-list'),

  modalWinner: document.getElementById('modal-winner'),
  winnerHeadline: document.getElementById('winner-headline'),
  winnerSub: document.getElementById('winner-sub'),
  winnerStats: document.getElementById('winner-stats'),
  btnWinnerUndo: document.getElementById('btn-winner-undo'),
  btnRematch: document.getElementById('btn-rematch'),
  btnWinnerNew: document.getElementById('btn-winner-new'),
};

// ================= SETUP SCREEN =================
let setupPlayers = ['You', 'Partner'];

function initSavedSetup() {
  const saved = loadSetup();
  if (!saved) return;
  if (Array.isArray(saved.players) && saved.players.length >= 2) {
    setupPlayers = saved.players.slice(0, 6);
  }
  if (typeof saved.rounds === 'number' && saved.rounds >= 1 && saved.rounds <= 50) {
    el.roundsInput.value = String(saved.rounds);
    syncRoundPills(saved.rounds);
  }
}

function refreshSetupWidgets() {
  const savedList = listSavedMatches();
  el.savedCountSetup.textContent = String(savedList.length);

  const active = loadActiveMatch();
  if (active && !active.isFinished) {
    const scoreLine = active.players
      .map((p, idx) => `${p.name} ${active.getPlayerStats(idx).totalScore}`)
      .join(' · ');
    el.resumeSummary.textContent = `Round ${active.currentRound + 1}/${active.totalRounds} — ${scoreLine}`;
    el.resumeBanner.classList.remove('hidden');
  } else {
    el.resumeBanner.classList.add('hidden');
  }
}

function renderSetupPlayers() {
  el.playerInputs.innerHTML = '';
  setupPlayers.forEach((name, idx) => {
    const row = document.createElement('div');
    row.className = 'player-input-row';

    const badge = document.createElement('div');
    badge.className = 'player-badge';
    badge.textContent = `P${idx + 1}`;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = name;
    input.placeholder = `Player ${idx + 1} name`;
    input.maxLength = 24;
    input.addEventListener('input', (e) => {
      setupPlayers[idx] = e.target.value;
    });

    row.appendChild(badge);
    row.appendChild(input);

    if (setupPlayers.length > 2) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn-remove-player';
      rm.textContent = '✕';
      rm.title = 'Remove player';
      rm.addEventListener('click', () => {
        setupPlayers.splice(idx, 1);
        renderSetupPlayers();
      });
      row.appendChild(rm);
    }

    el.playerInputs.appendChild(row);
  });

  el.btnAddPlayer.disabled = setupPlayers.length >= 6;
}

el.btnAddPlayer.addEventListener('click', () => {
  if (setupPlayers.length >= 6) return;
  setupPlayers.push(`Player ${setupPlayers.length + 1}`);
  renderSetupPlayers();
});

el.roundPresets.addEventListener('click', (e) => {
  const pill = e.target.closest('.pill');
  if (!pill) return;
  const n = Number(pill.dataset.rounds);
  el.roundsInput.value = String(n);
  syncRoundPills(n);
});

el.roundsInput.addEventListener('input', () => {
  syncRoundPills(Number(el.roundsInput.value));
});

function syncRoundPills(n) {
  el.roundPresets.querySelectorAll('.pill').forEach((p) => {
    p.classList.toggle('active', Number(p.dataset.rounds) === n);
  });
}

el.btnStartMatch.addEventListener('click', () => {
  const names = setupPlayers.map((n, i) => (n || '').trim() || `Player ${i + 1}`);
  const rounds = Math.max(1, Math.min(50, Number(el.roundsInput.value) || 10));
  saveSetup(names, rounds);
  startMatch(names, rounds);
});

el.btnResumeActive.addEventListener('click', () => {
  const active = loadActiveMatch();
  if (active) openMatchInstance(active);
});

el.btnDiscardActive.addEventListener('click', () => {
  clearActiveMatch();
  refreshSetupWidgets();
});

// ================= MATCH FLOW =================
function startMatch(playerNames, totalRounds) {
  const fresh = new DartsGame(playerNames, totalRounds);
  openMatchInstance(fresh);
}

function openMatchInstance(matchGame) {
  cancelAutoAdvance();
  game = matchGame;
  editingSlotIdx = null;

  persistLiveState();

  el.viewSetup.classList.remove('active');
  el.viewMatch.classList.add('active');
  el.modalWinner.classList.add('hidden');
  el.modalSaved.classList.add('hidden');

  if (!boardWidget) {
    boardWidget = renderInteractiveBoard(el.boardContainer, handleBoardClick, handleBoardHover);
  }

  renderMatchUI();

  if (game.isFinished) {
    showWinnerModal();
  }
}

function persistLiveState() {
  if (!game) return;
  saveActiveMatch(game);
  if (game.isFinished) {
    saveMatchToHistory(game);
  }
}

function handleBoardHover(dart) {
  if (!dart) {
    el.hoverReadout.textContent = 'Hover any segment';
    el.hoverReadout.classList.remove('active');
    return;
  }
  el.hoverReadout.textContent = `${dart.label} · ${dart.score} pts`;
  el.hoverReadout.classList.add('active');
}

function cancelAutoAdvance() {
  if (autoAdvanceTimer) {
    clearInterval(autoAdvanceTimer);
    autoAdvanceTimer = null;
  }
  autoAdvanceCountdown = 0;
}

function scheduleAutoAdvanceIfNeeded() {
  cancelAutoAdvance();
  if (!game || game.isFinished || !game.isTurnComplete) return;

  autoAdvanceCountdown = AUTO_ADVANCE_SECONDS;
  updateNextTurnButtonLabel();

  autoAdvanceTimer = setInterval(() => {
    autoAdvanceCountdown -= 1;
    if (autoAdvanceCountdown <= 0) {
      cancelAutoAdvance();
      advanceTurn({ padMisses: false });
    } else {
      updateNextTurnButtonLabel();
    }
  }, 1000);
}

function updateNextTurnButtonLabel() {
  if (!game) return;
  if (autoAdvanceTimer && autoAdvanceCountdown > 0) {
    el.btnNextTurn.textContent = game.isLastTurnOfMatch
      ? `Finish Match in ${autoAdvanceCountdown}s…`
      : `Next Player in ${autoAdvanceCountdown}s…`;
    el.btnNextTurn.classList.add('pulse');
    return;
  }

  if (game.isLastTurnOfMatch && game.isTurnComplete) {
    el.btnNextTurn.textContent = 'Finish Match 🏆';
    el.btnNextTurn.classList.add('pulse');
  } else if (game.isTurnComplete) {
    el.btnNextTurn.textContent = 'Next Player →';
    el.btnNextTurn.classList.add('pulse');
  } else {
    el.btnNextTurn.textContent = 'End Turn →';
    el.btnNextTurn.classList.remove('pulse');
  }
}

function handleBoardClick(dart) {
  if (!game || game.isFinished) return;

  if (editingSlotIdx !== null) {
    cancelAutoAdvance();
    game.editCurrentTurnDart(editingSlotIdx, dart);
    audio.playDartSound(dart);
    editingSlotIdx = null;
    persistLiveState();
    renderMatchUI();
    return;
  }

  if (game.isTurnComplete) {
    cancelAutoAdvance();
    advanceTurn();
    if (game.isFinished) return;
  }

  const res = game.recordDart({ ...dart, source: 'manual' });
  if (res.accepted) {
    persistLiveState();
    audio.playDartSound(res.dart);
    if (res.turnComplete) {
      audio.playTurnComplete(res.turnTotal);
      audio.announceTurnTotal(res.turnTotal);
      scheduleAutoAdvanceIfNeeded();
    } else {
      audio.announceDart(res.dart);
    }
    renderMatchUI();
  }
}

function advanceTurn(opts = {}) {
  if (!game || game.isFinished) return;
  cancelAutoAdvance();
  editingSlotIdx = null;
  const res = game.nextTurn(opts);

  persistLiveState();
  renderMatchUI();

  if (res.finished) {
    audio.playWinnerFanfare();
    const clutch = game.getClutchStatus();
    audio.speak(clutch.headline);
    showWinnerModal();
  } else {
    const clutch = game.getClutchStatus();
    if (game.isLastTurnOfMatch && clutch.mode === 'clutch' && clutch.neededToWin) {
      audio.speak(`${game.currentPlayer.name}, need ${clutch.neededToWin} to win`);
    }
  }
}

function renderMatchUI() {
  if (!game) return;

  el.roundBadge.textContent = `ROUND ${Math.min(game.currentRound + 1, game.totalRounds)} / ${game.totalRounds}`;

  // Clutch banner (inline in topbar)
  const clutch = game.getClutchStatus();
  el.clutchBanner.className = `clutch-inline mode-${clutch.mode}`;
  el.clutchHeadline.textContent = clutch.headline;
  el.clutchDetail.textContent = clutch.detail;

  // Player scoreboard cards
  const standings = game.getStandings();
  const topScore = standings[0]?.totalScore ?? 0;
  const statsById = new Map(standings.map((s) => [s.id, s]));

  el.scoreboardCards.innerHTML = '';
  game.players.forEach((p, idx) => {
    const st = statsById.get(p.id);
    const isActive = !game.isFinished && idx === game.currentPlayerIdx;
    const isLeader = topScore > 0 && st.totalScore === topScore;

    const card = document.createElement('div');
    card.className = `player-card${isActive ? ' active' : ''}`;
    card.innerHTML = `
      <div class="player-card-top">
        <span class="player-name">${escapeHtml(p.name)}</span>
        ${isLeader ? '<span class="leader-pill">👑 LEAD</span>' : ''}
      </div>
      <div class="player-score-row">
        <div class="player-score">${st.totalScore}</div>
        <div class="player-meta">
          <span>3DA: <strong>${st.threeDartAvg.toFixed(1)}</strong></span>
          <span>Best: <strong>${st.bestRound}</strong></span>
        </div>
      </div>
    `;
    el.scoreboardCards.appendChild(card);
  });

  // Active turn panel
  const activePlayer = game.currentPlayer;
  const turnDarts = game.currentTurnDarts;
  const turnSum = turnDarts.reduce((a, d) => a + d.score, 0);

  el.activePlayerName.textContent = activePlayer ? activePlayer.name : 'Match Over';
  el.turnTotal.textContent = String(turnSum);

  // Edit mode banner
  if (editingSlotIdx !== null && editingSlotIdx < turnDarts.length) {
    el.editHint.classList.remove('hidden');
    el.editSlotNum.textContent = String(editingSlotIdx + 1);
  } else {
    editingSlotIdx = null;
    el.editHint.classList.add('hidden');
  }

  // Dart slots
  const slotButtons = el.dartSlots.querySelectorAll('.dart-slot');
  slotButtons.forEach((btn, idx) => {
    const dart = turnDarts[idx];
    btn.className = 'dart-slot';
    const labelEl = btn.querySelector('.slot-label');
    const ptsEl = btn.querySelector('.slot-pts');

    if (dart) {
      btn.classList.add('filled', `ring-${dart.ring}`);
      if (editingSlotIdx === idx) btn.classList.add('editing');
      labelEl.textContent = dart.label;
      ptsEl.textContent = `${dart.score} pts`;
    } else {
      labelEl.textContent = '—';
      ptsEl.textContent = '';
    }
  });

  el.btnUndo.disabled = game.history.length === 0;
  el.btnMiss.disabled = game.isFinished || game.isTurnComplete;
  updateNextTurnButtonLabel();

  if (boardWidget) {
    boardWidget.setMarkers(turnDarts);
  }

  renderHistoryTable();
}

function renderHistoryTable() {
  const cols = game.players.map((p) => `<th>${escapeHtml(p.name)}</th>`).join('');
  let rowsHtml = `<thead><tr><th>Rnd</th>${cols}</tr></thead><tbody>`;

  for (let r = 0; r < game.totalRounds; r++) {
    const isCurrent = !game.isFinished && r === game.currentRound;
    rowsHtml += `<tr class="${isCurrent ? 'current-round' : ''}"><td><strong>R${r + 1}</strong></td>`;
    for (const p of game.players) {
      const darts = p.rounds[r];
      if (!darts || darts.length === 0) {
        rowsHtml += `<td class="muted-hint">—</td>`;
      } else {
        const sum = darts.reduce((a, d) => a + d.score, 0);
        const labels = darts.map((d) => d.label).join(' · ');
        rowsHtml += `<td><span class="cell-sum">${sum}</span><span class="cell-darts">${labels}</span></td>`;
      }
    }
    rowsHtml += `</tr>`;
  }
  rowsHtml += '</tbody>';
  el.historyTable.innerHTML = rowsHtml;

  const curRow = el.historyTable.querySelector('tr.current-round');
  if (curRow) curRow.scrollIntoView({ block: 'nearest' });
}

function showWinnerModal() {
  const clutch = game.getClutchStatus();
  const standings = game.getStandings();

  el.winnerHeadline.textContent = clutch.headline;
  el.winnerSub.textContent = clutch.detail;

  el.winnerStats.innerHTML = standings
    .map(
      (s, i) => `
    <div class="winner-stat-row${i === 0 ? ' first' : ''}">
      <div>
        <strong>${i === 0 ? '👑 ' : `#${i + 1} `}${escapeHtml(s.name)}</strong>
        <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">
          3-Dart Avg: ${s.threeDartAvg.toFixed(1)} · Best Round: ${s.bestRound} · Trebles: ${s.trebles} · Bulls: ${s.bulls}
        </div>
      </div>
      <div class="winner-stat-score">${s.totalScore}</div>
    </div>
  `
    )
    .join('');

  el.modalWinner.classList.remove('hidden');
}

// ================= SAVED GAMES MODAL =================
function openSavedModal() {
  renderSavedGamesList();
  el.modalSaved.classList.remove('hidden');
}

function closeSavedModal() {
  el.modalSaved.classList.add('hidden');
  refreshSetupWidgets();
}

function formatDateTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function renderSavedGamesList() {
  const list = listSavedMatches();
  if (list.length === 0) {
    el.savedGamesList.innerHTML = `
      <div class="saved-empty">
        No saved games yet. Completed matches save automatically, or click <strong>💾 Save</strong> anytime during a match.
      </div>
    `;
    return;
  }

  el.savedGamesList.innerHTML = '';
  for (const item of list) {
    const row = document.createElement('div');
    row.className = 'saved-item';

    const statusText = item.isFinished
      ? `COMPLETED · ${item.totalRounds}R`
      : `IN PROGRESS · R${(item.currentRound || 0) + 1}/${item.totalRounds}`;

    const scoresText = (item.players || [])
      .map((p) => `${item.isFinished && item.winnerName === p.name ? '👑 ' : ''}${escapeHtml(p.name)} ${p.score}`)
      .join('  ·  ');

    row.innerHTML = `
      <div class="saved-item-main">
        <div class="saved-item-top">
          <span class="saved-status${item.isFinished ? ' done' : ''}">${statusText}</span>
          <span class="saved-date">${escapeHtml(formatDateTime(item.updatedAt || item.createdAt))}</span>
        </div>
        <div class="saved-scores">${scoresText}</div>
      </div>
      <div class="saved-item-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="load">${item.isFinished ? 'View' : 'Resume'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="delete" title="Delete saved game">✕</button>
      </div>
    `;

    row.querySelector('[data-action="load"]').addEventListener('click', () => {
      try {
        const loaded = DartsGame.fromJSON(item.data);
        openMatchInstance(loaded);
      } catch (err) {
        alert(`Could not load match: ${err.message}`);
      }
    });

    row.querySelector('[data-action="delete"]').addEventListener('click', () => {
      deleteSavedMatch(item.id);
      renderSavedGamesList();
      refreshSetupWidgets();
    });

    el.savedGamesList.appendChild(row);
  }
}

el.btnSaveMatch.addEventListener('click', () => {
  if (!game) return;
  saveActiveMatch(game);
  saveMatchToHistory(game);
  const orig = el.btnSaveMatch.textContent;
  el.btnSaveMatch.textContent = '✓ Saved';
  setTimeout(() => {
    el.btnSaveMatch.textContent = orig;
  }, 1300);
});

el.btnOpenSaved.addEventListener('click', openSavedModal);
el.btnSetupSaved.addEventListener('click', openSavedModal);
el.btnCloseSaved.addEventListener('click', closeSavedModal);
el.savedBackdrop.addEventListener('click', closeSavedModal);

el.btnExportJson.addEventListener('click', () => {
  const payload = buildExportPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `darts-scoreboard-backup-${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

el.btnImportJson.addEventListener('click', () => {
  el.inputImportFile.value = '';
  el.inputImportFile.click();
});

el.inputImportFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const count = importMatchesFromPayload(parsed);
    renderSavedGamesList();
    refreshSetupWidgets();
    alert(`Imported ${count} match${count === 1 ? '' : 'es'}!`);
  } catch (err) {
    alert(`Import failed: ${err.message}`);
  }
});

// ================= CONTROLS =================
el.dartSlots.addEventListener('click', (e) => {
  const slotBtn = e.target.closest('.dart-slot');
  if (!slotBtn || !game || game.isFinished) return;
  const idx = Number(slotBtn.dataset.slot);
  if (idx < game.currentTurnDarts.length) {
    cancelAutoAdvance();
    editingSlotIdx = editingSlotIdx === idx ? null : idx;
    renderMatchUI();
  }
});

el.btnCancelEdit.addEventListener('click', () => {
  editingSlotIdx = null;
  renderMatchUI();
});

el.btnUndo.addEventListener('click', () => {
  if (!game) return;
  cancelAutoAdvance();
  editingSlotIdx = null;
  if (game.undo()) {
    el.modalWinner.classList.add('hidden');
    persistLiveState();
    renderMatchUI();
  }
});

el.btnMiss.addEventListener('click', () => {
  handleBoardClick(makeDart(0, 0));
});

el.btnNextTurn.addEventListener('click', () => {
  advanceTurn({ padMisses: false });
});

el.btnToggleAudio.addEventListener('click', () => {
  audio.muted = !audio.muted;
  el.btnToggleAudio.textContent = audio.muted ? '🔇 Muted' : '🔊 Audio On';
});

el.btnNewGame.addEventListener('click', () => {
  cancelAutoAdvance();
  if (game) persistLiveState();
  el.viewMatch.classList.remove('active');
  el.viewSetup.classList.add('active');
  refreshSetupWidgets();
});

el.btnWinnerUndo.addEventListener('click', () => {
  if (game && game.undo()) {
    el.modalWinner.classList.add('hidden');
    persistLiveState();
    renderMatchUI();
  }
});

el.btnRematch.addEventListener('click', () => {
  if (!game) return;
  const names = game.players.map((p) => p.name);
  startMatch(names, game.totalRounds);
});

el.btnWinnerNew.addEventListener('click', () => {
  cancelAutoAdvance();
  clearActiveMatch();
  el.modalWinner.classList.add('hidden');
  el.viewMatch.classList.remove('active');
  el.viewSetup.classList.add('active');
  refreshSetupWidgets();
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (!el.viewMatch.classList.contains('active')) return;
  if (!el.modalWinner.classList.contains('hidden')) return;
  if (!el.modalSaved.classList.contains('hidden')) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    advanceTurn({ padMisses: false });
  } else if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault();
    el.btnUndo.click();
  } else if (e.key === 'm' || e.key === 'M') {
    e.preventDefault();
    el.btnMiss.click();
  }
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ================= INIT =================
initSavedSetup();
renderSetupPlayers();
refreshSetupWidgets();

// Auto-resume active unfinished match on page refresh
const savedActive = loadActiveMatch();
if (savedActive && !savedActive.isFinished) {
  openMatchInstance(savedActive);
}

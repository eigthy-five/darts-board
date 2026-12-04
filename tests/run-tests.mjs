import assert from 'node:assert/strict';
import { RINGS, makeDart, scoreFromNormalized } from '../js/dartboard.js';
import { DartsGame } from '../js/game.js';
import {
  buildExportPayload,
  clearActiveMatch,
  deleteSavedMatch,
  importMatchesFromPayload,
  listSavedMatches,
  loadActiveMatch,
  saveActiveMatch,
  saveMatchToHistory,
} from '../js/storage.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Running Darts Scoreboard unit tests...\n');

test('scores bullseye, outer bull, trebles, doubles, singles, and misses accurately', () => {
  assert.equal(scoreFromNormalized(0, 0).label, 'BULL');
  assert.equal(scoreFromNormalized(0, 0).score, 50);

  assert.equal(scoreFromNormalized(0.06, 0).label, '25');
  assert.equal(scoreFromNormalized(0.06, 0).score, 25);

  const t20 = scoreFromNormalized(0, -(RINGS.TREBLE_INNER + RINGS.TREBLE_OUTER) / 2);
  assert.equal(t20.label, 'T20');
  assert.equal(t20.score, 60);

  const d20 = scoreFromNormalized(0, -(RINGS.DOUBLE_INNER + RINGS.DOUBLE_OUTER) / 2);
  assert.equal(d20.label, 'D20');
  assert.equal(d20.score, 40);

  const s20 = scoreFromNormalized(0, -0.4);
  assert.equal(s20.label, '20');
  assert.equal(s20.score, 20);

  assert.equal(scoreFromNormalized(0.4, 0).sector, 6);
  assert.equal(scoreFromNormalized(0, 0.4).sector, 3);
  assert.equal(scoreFromNormalized(-0.4, 0).sector, 11);

  const miss = scoreFromNormalized(1.05, 0);
  assert.equal(miss.label, 'MISS');
  assert.equal(miss.score, 0);
});

test('game engine tracks N-round scores, edits, undo, and final-round clutch math', () => {
  const g = new DartsGame(['Vivek', 'Partner'], 2);

  // Round 1 - Vivek: 60 + 20 + 20 = 100
  g.recordDart(makeDart(20, 3));
  g.recordDart(makeDart(20, 1));
  g.recordDart(makeDart(20, 1));
  assert.equal(g.isTurnComplete, true);
  assert.equal(g.getPlayerStats(0).totalScore, 100);

  // Edit dart #2 from 20 to T20 (60) -> total becomes 140
  assert.equal(g.editCurrentTurnDart(1, makeDart(20, 3)), true);
  assert.equal(g.getPlayerStats(0).totalScore, 140);

  // Undo edit -> back to 100
  assert.equal(g.undo(), true);
  assert.equal(g.getPlayerStats(0).totalScore, 100);

  g.nextTurn();

  // Round 1 - Partner: 20 + 20 + 20 = 60
  g.recordDart(makeDart(20, 1));
  g.recordDart(makeDart(20, 1));
  g.recordDart(makeDart(20, 1));
  g.nextTurn();

  // Round 2 (Final round) - Vivek: 15 + 15 + 15 = 45 (Total 145)
  assert.equal(g.isLastRound, true);
  g.recordDart(makeDart(15, 1));
  g.recordDart(makeDart(15, 1));
  g.recordDart(makeDart(15, 1));
  g.nextTurn();

  // Round 2 (Final round) - Partner has 60, Vivek has 145 -> needs 86 in 3 darts to win!
  assert.equal(g.isLastTurnOfMatch, true);
  const clutchStart = g.getClutchStatus();
  assert.equal(clutchStart.mode, 'clutch');
  assert.equal(clutchStart.neededToWin, 86);
  assert.equal(clutchStart.neededToTie, 85);
  assert.match(clutchStart.headline, /Need 86 in 3 darts to win/);

  // Partner throws T20 (60) -> now at 120, needs 26 in 2 darts
  g.recordDart(makeDart(20, 3));
  const clutchMid = g.getClutchStatus();
  assert.equal(clutchMid.neededToWin, 26);
  assert.match(clutchMid.headline, /Need 26 in 2 darts to win/);

  // Partner throws BULL (50) -> now at 170 -> Victory clinched!
  g.recordDart(makeDart(25, 2));
  const clutchWon = g.getClutchStatus();
  assert.equal(clutchWon.mode, 'clinched-win');
  assert.equal(clutchWon.neededToWin, 0);

  g.recordDart(makeDart(0, 0));
  const fin = g.nextTurn();
  assert.equal(fin.finished, true);
  assert.equal(g.getClutchStatus().headline, 'Partner Wins!');
});

test('clutch math detects mathematically clinched loss and tie-only scenarios', () => {
  const g = new DartsGame(['A', 'B'], 1);
  g.recordDart(makeDart(20, 3));
  g.recordDart(makeDart(20, 3));
  g.recordDart(makeDart(20, 3));
  g.nextTurn();

  const tieOnly = g.getClutchStatus();
  assert.equal(tieOnly.mode, 'clutch');
  assert.match(tieOnly.headline, /Need 180 in 3 darts to TIE/);

  g.recordDart(makeDart(1, 1));
  const lost = g.getClutchStatus();
  assert.equal(lost.mode, 'clinched-loss');
});

test('game serialization, active auto-save, match history, and JSON export/import round-trip cleanly', () => {
  // Minimal in-memory Storage mock
  const map = new Map();
  const mockStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };

  const g = new DartsGame(['Vivek', 'Partner'], 5);
  g.recordDart(makeDart(20, 3));
  g.recordDart(makeDart(19, 1));
  saveActiveMatch(g, mockStorage);

  // Restore active match and verify state + undo stack survive reload
  const restored = loadActiveMatch(mockStorage);
  assert.ok(restored);
  assert.equal(restored.id, g.id);
  assert.equal(restored.totalRounds, 5);
  assert.equal(restored.getPlayerStats(0).totalScore, 79);
  assert.equal(restored.currentTurnDarts.length, 2);
  assert.equal(restored.undo(), true);
  assert.equal(restored.getPlayerStats(0).totalScore, 60);

  // Save to history & export/import into a fresh storage
  saveMatchToHistory(g, mockStorage);
  assert.equal(listSavedMatches(mockStorage).length, 1);

  const backup = buildExportPayload(mockStorage);
  const map2 = new Map();
  const mockStorage2 = {
    getItem: (k) => (map2.has(k) ? map2.get(k) : null),
    setItem: (k, v) => map2.set(k, String(v)),
    removeItem: (k) => map2.delete(k),
  };

  const importedCount = importMatchesFromPayload(backup, mockStorage2);
  assert.equal(importedCount, 1);
  assert.equal(listSavedMatches(mockStorage2)[0].id, g.id);

  // Delete & clear active
  deleteSavedMatch(g.id, mockStorage);
  assert.equal(listSavedMatches(mockStorage).length, 0);
  clearActiveMatch(mockStorage);
  assert.equal(loadActiveMatch(mockStorage), null);
});

console.log(`\nAll ${passed} tests passed!`);

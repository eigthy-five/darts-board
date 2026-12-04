/**
 * Persistent storage layer for Darts Scoreboard.
 * - Auto-saves active match on every action (survives reload / tab close)
 * - Stores named/completed match history in localStorage
 * - Supports JSON export & import for cross-device backup
 */

import { DartsGame } from './game.js';

const KEYS = {
  SETUP: 'dartsBoard.setup.v1',
  ACTIVE_MATCH: 'dartsBoard.activeMatch.v1',
  SAVED_MATCHES: 'dartsBoard.savedMatches.v1',
};

const MAX_SAVED_MATCHES = 100;

function getStore(storageOverride) {
  if (storageOverride) return storageOverride;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function loadSetup(storage) {
  const s = getStore(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(KEYS.SETUP);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSetup(players, rounds, storage) {
  const s = getStore(storage);
  if (!s) return;
  try {
    s.setItem(KEYS.SETUP, JSON.stringify({ players, rounds }));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Auto-save the currently active match state.
 */
export function saveActiveMatch(game, storage) {
  const s = getStore(storage);
  if (!s || !game) return;
  try {
    s.setItem(KEYS.ACTIVE_MATCH, JSON.stringify(game.toJSON()));
  } catch {
    // Ignore quota errors
  }
}

export function loadActiveMatch(storage) {
  const s = getStore(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(KEYS.ACTIVE_MATCH);
    if (!raw) return null;
    return DartsGame.fromJSON(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearActiveMatch(storage) {
  const s = getStore(storage);
  if (!s) return;
  try {
    s.removeItem(KEYS.ACTIVE_MATCH);
  } catch {
    // Ignore
  }
}

/**
 * Load all saved matches (newest first).
 */
export function listSavedMatches(storage) {
  const s = getStore(storage);
  if (!s) return [];
  try {
    const raw = s.getItem(KEYS.SAVED_MATCHES);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeSavedMatches(list, storage) {
  const s = getStore(storage);
  if (!s) return;
  try {
    s.setItem(KEYS.SAVED_MATCHES, JSON.stringify(list.slice(0, MAX_SAVED_MATCHES)));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Build a compact summary + full serialized match snapshot and upsert it by game.id.
 */
export function saveMatchToHistory(game, storage) {
  if (!game) return null;
  const data = game.toJSON();
  const standings = game.getStandings();
  const entry = {
    id: data.id,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    totalRounds: data.totalRounds,
    currentRound: data.currentRound,
    isFinished: data.isFinished,
    players: game.players.map((p, idx) => ({
      name: p.name,
      score: game.getPlayerStats(idx).totalScore,
    })),
    winnerName: data.isFinished && standings[0] ? standings[0].name : null,
    data,
  };

  const list = listSavedMatches(storage).filter((m) => m.id !== entry.id);
  list.unshift(entry);
  writeSavedMatches(list, storage);
  return entry;
}

export function deleteSavedMatch(matchId, storage) {
  const list = listSavedMatches(storage).filter((m) => m.id !== matchId);
  writeSavedMatches(list, storage);
  return list;
}

/**
 * Create a JSON export bundle containing all saved matches + active match.
 */
export function buildExportPayload(storage) {
  return {
    app: 'darts-scoreboard',
    version: 1,
    exportedAt: new Date().toISOString(),
    activeMatch: loadActiveMatch(storage)?.toJSON() || null,
    savedMatches: listSavedMatches(storage),
  };
}

/**
 * Import matches from a JSON export bundle (or a single serialized match).
 * Merges without duplicates and returns number of imported matches.
 */
export function importMatchesFromPayload(payload, storage) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid JSON file');
  }

  let incomingEntries = [];

  if (Array.isArray(payload.savedMatches)) {
    incomingEntries = payload.savedMatches;
  } else if (Array.isArray(payload.players)) {
    // Single serialized DartsGame object
    const g = DartsGame.fromJSON(payload);
    saveMatchToHistory(g, storage);
    return 1;
  } else {
    throw new Error('Unrecognized Darts Scoreboard backup format');
  }

  const existing = listSavedMatches(storage);
  const byId = new Map(existing.map((m) => [m.id, m]));
  let count = 0;

  for (const item of incomingEntries) {
    const rawGame = item?.data || item;
    try {
      const g = DartsGame.fromJSON(rawGame);
      const data = g.toJSON();
      const standings = g.getStandings();
      byId.set(data.id, {
        id: data.id,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        totalRounds: data.totalRounds,
        currentRound: data.currentRound,
        isFinished: data.isFinished,
        players: g.players.map((p, idx) => ({
          name: p.name,
          score: g.getPlayerStats(idx).totalScore,
        })),
        winnerName: data.isFinished && standings[0] ? standings[0].name : null,
        data,
      });
      count++;
    } catch {
      // Skip malformed entries
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
  writeSavedMatches(merged, storage);
  return count;
}

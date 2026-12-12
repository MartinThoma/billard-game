/*
 * Persistence in localStorage: settings, the running game and the results.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});
  const PREFIX = 'billard.v1.';

  const DEFAULT_SETTINGS = {
    guide: 'full', // 'off' | 'short' | 'full'
    callEight: true,
    sound: true,
    cloth: 'green',
    names: ['Player 1', 'Player 2'],
    mode: 'eight',
  };

  function load(key, fallback) {
    try {
      const raw = global.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      if (value === null || value === undefined) global.localStorage.removeItem(PREFIX + key);
      else global.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  const store = {
    loadSettings() {
      return { ...DEFAULT_SETTINGS, ...load('settings', {}) };
    },
    saveSettings(s) {
      save('settings', s);
    },
    loadGame() {
      return load('game', null);
    },
    saveGame(game) {
      save('game', game);
    },
    loadHistory() {
      return load('history', []);
    },
    addResult(result) {
      const h = store.loadHistory();
      h.unshift(result);
      save('history', h.slice(0, 500));
      return h;
    },
    clearHistory() {
      save('history', null);
    },
    /** Wins/games per player name for 8-ball, best result for training. */
    stats(history = store.loadHistory()) {
      const players = {};
      let bestTraining = null;
      for (const r of history) {
        if (r.mode === 'training') {
          if (bestTraining === null || r.shots[0] < bestTraining.shots[0]) bestTraining = r;
          continue;
        }
        r.players.forEach((name, i) => {
          const p = (players[name] = players[name] || { name, games: 0, wins: 0 });
          p.games++;
          if (r.winner === i) p.wins++;
        });
      }
      const table = Object.values(players).sort((a, b) => b.wins - a.wins || a.games - b.games);
      return { table, bestTraining };
    },
    requestPersistence() {
      try {
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      } catch (e) {
        /* ignore */
      }
    },
  };

  B.store = store;
})(typeof globalThis !== 'undefined' ? globalThis : this);

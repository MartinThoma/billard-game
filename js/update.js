/*
 * Service worker registration and automatic updates.
 *
 * Why it works behind Cloudflare: version.json is always requested with a
 * unique query string (never cached by the CDN). Its build id becomes part of
 * the service worker URL (sw.js?v=<build>), so a new build means a new worker
 * script URL, which the CDN has never seen either. The worker in turn fetches
 * every asset with ?v=<build>. Stale CDN copies are therefore never used.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});
  const info = global.APP_INFO || {};
  const BUILD = info.build;
  const IS_DEV = !BUILD || BUILD === '__' + 'BUILD__';
  const CHECK_INTERVAL = 30 * 60 * 1000;

  const state = { remote: null, lastCheck: null, status: 'idle', listeners: [] };

  function buildOf(worker) {
    try {
      return worker ? new URL(worker.scriptURL).searchParams.get('v') : null;
    } catch (e) {
      return null;
    }
  }

  function emit() {
    for (const fn of state.listeners) fn(state);
  }

  async function fetchRemote() {
    try {
      const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async function check() {
    if (!('serviceWorker' in navigator)) {
      state.status = 'unsupported';
      emit();
      return state;
    }
    if (IS_DEV) {
      // Running unbuilt sources: no offline cache, so edits show up directly.
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      state.status = 'dev';
      emit();
      return state;
    }
    state.status = 'checking';
    emit();
    const remote = await fetchRemote();
    state.lastCheck = new Date();
    state.remote = remote;
    const active = buildOf(navigator.serviceWorker.controller);
    const target = (remote && remote.build) || active || BUILD;
    try {
      const reg = await navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(target), {
        scope: './',
        updateViaCache: 'none',
      });
      if (target !== BUILD) state.status = 'updating';
      else state.status = remote ? 'current' : 'offline';
      watch(reg);
    } catch (e) {
      state.status = remote ? 'error' : 'offline';
    }
    emit();
    return state;
  }

  function watch(reg) {
    const onState = (w) => {
      if (w && w.state === 'redundant' && state.status === 'updating') {
        state.status = 'error';
        emit();
      }
    };
    for (const w of [reg.installing, reg.waiting]) if (w) w.addEventListener('statechange', () => onState(w));
  }

  function init() {
    if (!('serviceWorker' in navigator) || IS_DEV) {
      check();
      return;
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const b = buildOf(navigator.serviceWorker.controller);
      if (b && b !== BUILD) {
        state.status = 'ready';
        emit();
        if (B.onUpdateReady) B.onUpdateReady(b);
        else global.location.reload();
      }
    });
    check();
    setInterval(check, CHECK_INTERVAL);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!state.lastCheck || Date.now() - state.lastCheck > 60000)) check();
    });
    global.addEventListener('online', check);
  }

  B.updater = {
    init,
    check,
    state,
    isDev: IS_DEV,
    onChange(fn) {
      state.listeners.push(fn);
    },
    activeBuild() {
      return 'serviceWorker' in navigator ? buildOf(navigator.serviceWorker.controller) : null;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

/*
 * Game controller: input, game loop, HUD and dialogs.
 */
(function (global) {
  'use strict';
  const B = global.Billard;
  const P = B.physics;
  const Rules = B.rules;
  const store = B.store;
  const info = global.APP_INFO || {};
  const $ = (sel) => document.querySelector(sel);

  const settings = store.loadSettings();
  const sound = new B.Sound();
  sound.enabled = settings.sound;

  const canvas = $('#table');
  const stage = $('#stage');
  const renderer = new B.Renderer(canvas);

  let game = null;
  let phase = 'aim'; // 'aim' | 'rolling'
  let sim = null;
  let pre = null;
  let accum = 0;
  let lastFrame = 0;
  let eventIdx = 0;
  let stateVersion = 0;
  const aim = { angle: 0, power: 0.45, spin: 0 };
  let charging = null; // {id, x0, y0, power}
  let drag = null; // {kind: 'aim' | 'cue', id}
  let prediction = null;
  let predKey = '';
  let pendingReload = false;

  // ------------------------------------------------------------------ game

  function cueBall() {
    return game.balls.find((b) => b.id === 0);
  }

  function startGame(mode, names, breaker = 0) {
    game = Rules.newGame(mode, names, breaker);
    phase = 'aim';
    sim = null;
    aim.angle = 0;
    aim.spin = 0;
    stateVersion++;
    saveGame();
    updateHud();
    updateSpinUI();
  }

  function saveGame() {
    if (!game) return;
    store.saveGame(game.over ? null : game);
  }

  function isValidGame(g) {
    return (
      g &&
      Array.isArray(g.balls) &&
      g.balls.length === 16 &&
      g.balls.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)) &&
      Array.isArray(g.players) &&
      g.players.length >= 1 &&
      !g.over
    );
  }

  function needCall() {
    return (
      !!game &&
      settings.callEight &&
      game.mode === 'eight' &&
      !game.over &&
      phase === 'aim' &&
      Rules.targetOf(game) === 'eight'
    );
  }

  function targetIds() {
    if (game.mode !== 'eight') return null;
    const t = Rules.targetOf(game);
    if (t === 'open') return null;
    if (t === 'eight') return [8];
    return game.balls.filter((b) => b.on && P.groupOf(b.id) === t).map((b) => b.id);
  }

  function shoot(power) {
    if (!game || game.over || phase !== 'aim') return;
    if (needCall() && game.calledPocket === null) {
      toast('Sag zuerst die Tasche für die 8 an: tippe auf eine der Markierungen an den Taschen.');
      return;
    }
    sound.unlock();
    pre = { target: Rules.targetOf(game) };
    game.ballInHand = false;
    sim = P.createSim(game.balls);
    P.applyShot(sim, aim.angle, power, aim.spin);
    sound.cue(power);
    phase = 'rolling';
    accum = 0;
    eventIdx = 0;
    updateHud();
  }

  function finishShot() {
    const res = Rules.evaluate(game, sim, pre, settings);
    sim = null;
    phase = 'aim';
    stateVersion++;
    if (res.gameOver) {
      store.addResult({
        date: new Date().toISOString(),
        mode: game.mode,
        players: game.players.map((p) => p.name),
        winner: game.winner,
        reason: game.reason,
        shots: game.shots,
        duration: Math.round((Date.now() - game.startedAt) / 1000),
      });
      store.requestPersistence();
      store.saveGame(null);
      setTimeout(showGameOver, 500);
    } else {
      saveGame();
    }
    updateHud();
    if (pendingReload) reloadForUpdate();
  }

  function playEvents() {
    const ev = sim.events;
    for (; eventIdx < ev.length; eventIdx++) {
      const e = ev[eventIdx];
      if (e.type === 'hit') sound.hit(e.speed);
      else if (e.type === 'cushion') sound.cushion(e.speed);
      else if (e.type === 'pocket') {
        sound.pocket();
        updateHud();
      }
    }
  }

  // ------------------------------------------------------------------ loop

  function frame(t) {
    const dt = Math.min(0.1, lastFrame ? (t - lastFrame) / 1000 : 0);
    lastFrame = t;
    if (phase === 'rolling' && sim) {
      accum += dt;
      let n = 0;
      while (accum >= P.DT && n < 12) {
        P.step(sim, P.DT);
        accum -= P.DT;
        n++;
      }
      if (n === 12) accum = 0;
      playEvents();
      if (!P.anyMoving(sim)) finishShot();
    }
    draw(t);
    requestAnimationFrame(frame);
  }

  function getPrediction() {
    const cue = cueBall();
    const full = settings.guide === 'full';
    const power = full ? (charging ? charging.power : aim.power) : 0.6;
    const key = [stateVersion, aim.angle, power, aim.spin, cue.x, cue.y, settings.guide].join(',');
    if (key !== predKey) {
      prediction = P.predict(game.balls, aim.angle, Math.max(power, 0.01), aim.spin);
      predKey = key;
    }
    return prediction;
  }

  function draw(t) {
    if (!game || !renderer.view.w) return;
    const cue = cueBall();
    const aiming = phase === 'aim' && !game.over;
    const showAim = aiming && cue.on && !(drag && drag.kind === 'cue');
    renderer.draw({
      balls: game.balls,
      aim: showAim ? { angle: aim.angle, pull: charging ? charging.power : 0 } : null,
      prediction: showAim && settings.guide !== 'off' ? getPrediction() : null,
      guide: settings.guide,
      ballInHand: aiming && game.ballInHand,
      kitchenOnly: game.kitchenOnly,
      callPockets: needCall(),
      calledPocket: game.calledPocket,
      targetIds: aiming ? targetIds() : null,
      time: t / 1000,
    });
  }

  // ------------------------------------------------------------------ input

  function tablePoint(e) {
    const r = canvas.getBoundingClientRect();
    return renderer.toTable(e.clientX - r.left, e.clientY - r.top);
  }

  function canInteract() {
    return game && !game.over && phase === 'aim';
  }

  function aimAt([x, y]) {
    const cue = cueBall();
    if (Math.hypot(x - cue.x, y - cue.y) > 0.5) aim.angle = Math.atan2(y - cue.y, x - cue.x);
  }

  function moveCue([x, y]) {
    const cue = cueBall();
    const maxX = game.kitchenOnly ? P.HEAD_X : P.W - P.R;
    x = Math.max(P.R, Math.min(maxX, x));
    y = Math.max(P.R, Math.min(P.H - P.R, y));
    if (P.canPlace(game.balls, x, y, game.kitchenOnly)) {
      cue.x = x;
      cue.y = y;
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    if (!canInteract()) return;
    const p = tablePoint(e);
    const cue = cueBall();
    if (needCall()) {
      for (let i = 0; i < P.pockets.length; i++) {
        const [x, y] = B.render.pocketCallPos(i);
        if (Math.hypot(p[0] - x, p[1] - y) < 7) {
          game.calledPocket = game.calledPocket === i ? null : i;
          updateHud();
          return;
        }
      }
    }
    canvas.setPointerCapture(e.pointerId);
    if (game.ballInHand && Math.hypot(p[0] - cue.x, p[1] - cue.y) < P.R * 2.8) {
      drag = { kind: 'cue', id: e.pointerId };
      return;
    }
    drag = { kind: 'aim', id: e.pointerId };
    aimAt(p);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId || !canInteract()) return;
    const p = tablePoint(e);
    if (drag.kind === 'cue') moveCue(p);
    else aimAt(p);
  });

  const endDrag = (e) => {
    if (drag && drag.id === e.pointerId) {
      if (drag.kind === 'cue') saveGame();
      drag = null;
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!canInteract()) return;
      e.preventDefault();
      aim.angle += Math.sign(e.deltaY) * (e.shiftKey ? 0.01 : 0.0015);
    },
    { passive: false }
  );

  // power bar: press and pull (down or to the right), release to shoot
  const powerBar = $('#power');
  const powerFill = $('#power .fill');
  const powerLast = $('#power .last');
  const powerLabel = $('#power .label');

  function isHorizontal(el) {
    const r = el.getBoundingClientRect();
    return r.width > r.height;
  }

  function updatePowerUI() {
    const horiz = isHorizontal(powerBar);
    const p = charging ? charging.power : 0;
    powerFill.style[horiz ? 'width' : 'height'] = (p * 100).toFixed(1) + '%';
    powerFill.style[horiz ? 'height' : 'width'] = '';
    powerFill.style.background = `hsl(${Math.round(135 - 135 * p)}, 62%, 44%)`;
    powerLast.style[horiz ? 'left' : 'top'] = (aim.power * 100).toFixed(1) + '%';
    powerLast.style[horiz ? 'top' : 'left'] = '';
    powerLabel.textContent = charging ? `${Math.round(p * 100)} %` : 'Ziehen';
    powerBar.classList.toggle('active', !!charging);
  }

  powerBar.addEventListener('pointerdown', (e) => {
    sound.unlock();
    if (!canInteract()) return;
    if (needCall() && game.calledPocket === null) {
      toast('Sag zuerst die Tasche für die 8 an: tippe auf eine der Markierungen an den Taschen.');
      return;
    }
    powerBar.setPointerCapture(e.pointerId);
    charging = { id: e.pointerId, x0: e.clientX, y0: e.clientY, power: 0 };
    updatePowerUI();
  });
  powerBar.addEventListener('pointermove', (e) => {
    if (!charging || charging.id !== e.pointerId) return;
    const r = powerBar.getBoundingClientRect();
    const horiz = r.width > r.height;
    const d = horiz ? e.clientX - charging.x0 : e.clientY - charging.y0;
    const len = (horiz ? r.width : r.height) * 0.8;
    charging.power = Math.max(0, Math.min(1, d / len));
    updatePowerUI();
  });
  powerBar.addEventListener('pointerup', (e) => {
    if (!charging || charging.id !== e.pointerId) return;
    const p = charging.power;
    charging = null;
    if (p > 0.015) {
      aim.power = p;
      shoot(p);
    }
    updatePowerUI();
  });
  powerBar.addEventListener('pointercancel', () => {
    charging = null;
    updatePowerUI();
  });

  // spin (top/back spin) selector
  const spinEl = $('#spin');
  const spinDot = $('#spin .dot');
  const spinLabel = $('#spin-label');
  let spinDrag = null;

  function setSpinFromEvent(e) {
    const r = spinEl.getBoundingClientRect();
    const dy = (e.clientY - (r.top + r.height / 2)) / ((r.height / 2) * 0.75);
    let s = Math.max(-1, Math.min(1, -dy));
    if (Math.abs(s) < 0.15) s = 0;
    aim.spin = Math.round(s * 20) / 20;
    updateSpinUI();
  }

  function updateSpinUI() {
    spinDot.style.top = 50 - aim.spin * 37.5 + '%';
    const s = aim.spin;
    spinLabel.textContent = s === 0 ? 'Mitte' : s > 0 ? `Nachläufer ${Math.round(s * 100)} %` : `Rückläufer ${Math.round(-s * 100)} %`;
  }

  spinEl.addEventListener('pointerdown', (e) => {
    spinEl.setPointerCapture(e.pointerId);
    spinDrag = e.pointerId;
    setSpinFromEvent(e);
  });
  spinEl.addEventListener('pointermove', (e) => {
    if (spinDrag === e.pointerId) setSpinFromEvent(e);
  });
  const endSpin = () => {
    spinDrag = null;
  };
  spinEl.addEventListener('pointerup', endSpin);
  spinEl.addEventListener('pointercancel', endSpin);
  spinEl.addEventListener('dblclick', () => {
    aim.spin = 0;
    updateSpinUI();
  });

  // fine aiming buttons (hold to repeat, accelerating)
  function holdRepeat(btn, dir) {
    let timer = null;
    let start = 0;
    const stop = () => {
      clearTimeout(timer);
      timer = null;
    };
    const tick = () => {
      if (!canInteract()) return stop();
      const held = performance.now() - start;
      const stepSize = held < 900 ? 0.0012 : held < 2200 ? 0.005 : 0.015;
      aim.angle += dir * stepSize;
      timer = setTimeout(tick, 40);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!canInteract()) return;
      start = performance.now();
      aim.angle += dir * 0.0012;
      timer = setTimeout(tick, 350);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  }
  holdRepeat($('#rot-left'), -1);
  holdRepeat($('#rot-right'), 1);

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || !canInteract()) return;
    if (e.target && /input|select|textarea/i.test(e.target.tagName)) return;
    const fine = e.shiftKey ? 0.02 : e.altKey ? 0.0005 : 0.003;
    switch (e.key) {
      case 'ArrowLeft':
        aim.angle -= fine;
        break;
      case 'ArrowRight':
        aim.angle += fine;
        break;
      case 'ArrowUp':
        aim.power = Math.min(1, aim.power + 0.02);
        updatePowerUI();
        break;
      case 'ArrowDown':
        aim.power = Math.max(0.02, aim.power - 0.02);
        updatePowerUI();
        break;
      case ' ':
      case 'Enter':
        // keep a focused button (e.g. the menu) from being activated as well
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
        shoot(aim.power);
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  // ------------------------------------------------------------------ HUD

  function miniBall(id) {
    const el = document.createElement('span');
    el.className = 'mini' + (id > 8 ? ' stripe' : '');
    el.style.setProperty('--c', B.render.ballColor(id));
    el.title = String(id);
    return el;
  }

  function targetText(idx) {
    const t = Rules.targetOf(game, idx);
    if (t === 'open') return 'Tisch offen';
    if (t === 'eight') return 'spielt die 8';
    return `spielt ${Rules.GROUP_NAMES[t]}`;
  }

  function updateHud() {
    if (!game) return;
    const training = game.mode === 'training';
    document.body.classList.toggle('training', training);
    for (let i = 0; i < 2; i++) {
      const panel = $('#p' + i);
      const nameEl = panel.querySelector('.name');
      const infoEl = panel.querySelector('.info');
      const ballsEl = panel.querySelector('.balls');
      ballsEl.replaceChildren();
      if (training) {
        if (i === 0) {
          nameEl.textContent = game.players[0].name;
          const left = game.balls.filter((b) => b.on && b.id !== 0).length;
          infoEl.textContent = `Stöße: ${game.shots[0]} · noch ${left}`;
        } else {
          const best = store.stats().bestTraining;
          nameEl.textContent = 'Rekord';
          infoEl.textContent = best ? `${best.shots[0]} Stöße (${best.players[0]})` : 'noch keiner';
        }
        panel.classList.toggle('active', i === 0);
        continue;
      }
      const pl = game.players[i];
      nameEl.textContent = pl.name;
      infoEl.textContent = targetText(i);
      if (pl.group) {
        for (const b of game.balls) if (b.on && P.groupOf(b.id) === pl.group) ballsEl.appendChild(miniBall(b.id));
        if (!ballsEl.children.length && game.balls.find((b) => b.id === 8).on) ballsEl.appendChild(miniBall(8));
      }
      panel.classList.toggle('active', i === game.current && !game.over);
    }

    let status;
    const me = game.players[game.current];
    if (game.over) status = game.reason;
    else if (phase === 'rolling') status = '…';
    else if (training) status = game.ballInHand ? 'Ball in der Hand: Weiße verschieben' : 'Training – räume den Tisch ab';
    else {
      status = `${me.name} ist am Zug`;
      if (game.isBreak) status += ' – Anstoß';
      else {
        const t = Rules.targetOf(game);
        if (t === 'eight') status += needCall() ? ' – die 8: Tasche ansagen' : ' – die 8';
        else if (t === 'open') status += ' – Tisch offen';
      }
      if (game.ballInHand) status += game.kitchenOnly ? ' · Weiße hinter der Linie platzieren' : ' · Ball in der Hand';
    }
    $('#status').textContent = status;
    $('#message').textContent = phase === 'rolling' ? '' : game.message || '';
  }

  let toastTimer = null;
  function toast(text, ms = 3200) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  // ------------------------------------------------------------------ dialogs

  const dlgMenu = $('#dlg-menu');
  const dlgHelp = $('#dlg-help');
  const dlgOver = $('#dlg-over');

  function openDialog(d) {
    if (!d.open) d.showModal();
  }

  function selectTab(name) {
    for (const btn of dlgMenu.querySelectorAll('.tabs button')) btn.classList.toggle('active', btn.dataset.tab === name);
    for (const sec of dlgMenu.querySelectorAll('section[data-tab]')) sec.hidden = sec.dataset.tab !== name;
    if (name === 'results') renderResults();
  }

  function openMenu(tab = 'game') {
    const form = $('#form-new');
    form.elements.mode.value = settings.mode;
    form.elements.name1.value = settings.names[0];
    form.elements.name2.value = settings.names[1];
    syncModeFields();
    const s = $('#form-settings');
    s.elements.guide.value = settings.guide;
    s.elements.callEight.checked = settings.callEight;
    s.elements.sound.checked = settings.sound;
    s.elements.cloth.value = settings.cloth;
    selectTab(tab);
    openDialog(dlgMenu);
  }

  function syncModeFields() {
    const form = $('#form-new');
    const training = form.elements.mode.value === 'training';
    form.querySelector('.name2').hidden = training;
  }

  dlgMenu.querySelectorAll('.tabs button').forEach((btn) => btn.addEventListener('click', () => selectTab(btn.dataset.tab)));
  $('#form-new').addEventListener('change', syncModeFields);
  $('#form-new').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const running = game && !game.over && game.shots.some((n) => n > 0);
    if (running && !confirm('Das laufende Spiel wird abgebrochen. Neues Spiel starten?')) return;
    settings.mode = f.mode.value;
    settings.names = [f.name1.value.trim() || 'Spieler 1', f.name2.value.trim() || 'Spieler 2'];
    store.saveSettings(settings);
    startGame(settings.mode, settings.names, 0);
    dlgMenu.close();
  });

  $('#form-settings').addEventListener('change', (e) => {
    const f = e.currentTarget.elements;
    settings.guide = f.guide.value;
    settings.callEight = f.callEight.checked;
    settings.sound = f.sound.checked;
    settings.cloth = f.cloth.value;
    sound.enabled = settings.sound;
    if (settings.sound) sound.unlock();
    if (!settings.callEight && game) game.calledPocket = null;
    store.saveSettings(settings);
    renderer.resize(renderer.view.w, renderer.view.h, settings.cloth);
    predKey = '';
    updateHud();
  });

  function formatDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) +
      ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    return m ? `${m} min` : `${sec} s`;
  }

  function renderResults() {
    const history = store.loadHistory();
    const { table, bestTraining } = store.stats(history);
    const statsEl = $('#stats');
    statsEl.replaceChildren();
    if (table.length) {
      const t = document.createElement('table');
      t.innerHTML = '<thead><tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Quote</th></tr></thead>';
      const tb = document.createElement('tbody');
      for (const p of table) {
        const tr = document.createElement('tr');
        for (const v of [p.name, p.games, p.wins, Math.round((100 * p.wins) / p.games) + ' %']) {
          const td = document.createElement('td');
          td.textContent = v;
          tr.appendChild(td);
        }
        tb.appendChild(tr);
      }
      t.appendChild(tb);
      statsEl.appendChild(t);
    }
    if (bestTraining) {
      const p = document.createElement('p');
      p.textContent = `Trainingsrekord: ${bestTraining.shots[0]} Stöße (${bestTraining.players[0]}, ${formatDate(bestTraining.date)})`;
      statsEl.appendChild(p);
    }
    const list = $('#history');
    list.replaceChildren();
    if (!history.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Noch keine abgeschlossenen Spiele.';
      list.appendChild(li);
    }
    for (const r of history.slice(0, 50)) {
      const li = document.createElement('li');
      const head = document.createElement('div');
      const title =
        r.mode === 'training'
          ? `Training: ${r.players[0]} – ${r.shots[0]} Stöße`
          : `${r.players[r.winner]} schlägt ${r.players[1 - r.winner]}`;
      head.innerHTML = '<strong></strong> <span class="muted"></span>';
      head.querySelector('strong').textContent = title;
      head.querySelector('.muted').textContent = `${formatDate(r.date)} · ${formatDuration(r.duration)}`;
      const reason = document.createElement('div');
      reason.className = 'muted small';
      reason.textContent = r.reason;
      li.append(head, reason);
      list.appendChild(li);
    }
    $('#btn-clear').hidden = !history.length;
  }

  $('#btn-clear').addEventListener('click', () => {
    if (confirm('Alle gespeicherten Ergebnisse löschen?')) {
      store.clearHistory();
      renderResults();
      updateHud();
    }
  });

  function showGameOver() {
    if (!game || !game.over) return;
    const training = game.mode === 'training';
    $('#over-title').textContent = training ? 'Geschafft!' : `${game.players[game.winner].name} gewinnt!`;
    $('#over-reason').textContent = game.reason;
    $('#over-stats').textContent = training
      ? `Spielzeit: ${formatDuration(Math.round((Date.now() - game.startedAt) / 1000))}`
      : game.players.map((p, i) => `${p.name}: ${game.shots[i]} Stöße`).join(' · ');
    $('#btn-rematch').textContent = training ? 'Nochmal' : 'Revanche';
    openDialog(dlgOver);
  }

  $('#btn-rematch').addEventListener('click', () => {
    dlgOver.close();
    startGame(game.mode, game.players.map((p) => p.name), game.mode === 'training' ? 0 : 1 - game.breaker);
  });
  $('#btn-over-menu').addEventListener('click', () => {
    dlgOver.close();
    openMenu('results');
  });

  function renderVersion() {
    const dev = B.updater.isDev;
    $('#app-version').textContent = dev ? 'Entwicklungsversion (nicht gebaut)' : `Version ${info.version}`;
    $('#app-build').textContent = dev ? '' : `Build ${info.build} vom ${info.date}`;
    const repo = $('#repo-link');
    repo.href = info.repo;
    repo.textContent = info.repo.replace(/^https?:\/\//, '');
    renderUpdateStatus(B.updater.state);
  }

  function renderUpdateStatus(st) {
    const map = {
      idle: '',
      checking: 'Suche nach Updates …',
      current: 'Aktuell · offline verfügbar',
      offline: 'Offline · gespeicherte Version wird genutzt',
      updating: 'Neue Version wird geladen …',
      ready: 'Neue Version installiert – wird neu geladen …',
      error: 'Update fehlgeschlagen – wird später erneut versucht',
      dev: 'Entwicklungsmodus: kein Offline-Cache',
      unsupported: 'Dieser Browser unterstützt keinen Offline-Modus',
    };
    const el = $('#update-status');
    if (el) el.textContent = map[st.status] || '';
  }
  B.updater.onChange(renderUpdateStatus);

  $('#btn-help').addEventListener('click', () => {
    renderVersion();
    openDialog(dlgHelp);
  });
  $('#btn-menu').addEventListener('click', () => openMenu('game'));
  $('#btn-update').addEventListener('click', () => B.updater.check());
  for (const btn of document.querySelectorAll('[data-close]'))
    btn.addEventListener('click', () => btn.closest('dialog').close());
  for (const d of [dlgMenu, dlgHelp, dlgOver]) {
    // close when clicking the backdrop
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
  }

  // ------------------------------------------------------------------ updates

  function reloadForUpdate() {
    pendingReload = false;
    saveGame();
    toast('Neue Version wird geladen …', 2000);
    setTimeout(() => global.location.reload(), 600);
  }

  B.onUpdateReady = () => {
    if (phase === 'rolling') pendingReload = true;
    else reloadForUpdate();
  };

  // ------------------------------------------------------------------ init

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w && h) renderer.resize(w, h, settings.cloth);
    updatePowerUI();
  }

  function init() {
    const saved = store.loadGame();
    if (isValidGame(saved)) {
      game = saved;
      if (game.calledPocket === undefined) game.calledPocket = null;
    } else {
      game = Rules.newGame(settings.mode, settings.names, 0);
      setTimeout(() => openMenu('game'), 50);
    }
    new ResizeObserver(resize).observe(stage);
    resize();
    updateHud();
    updateSpinUI();
    updatePowerUI();
    requestAnimationFrame(frame);
    B.updater.init();
  }

  init();
  B.debug = {
    get game() {
      return game;
    },
    shoot(angle, power, spin = 0) {
      aim.angle = angle;
      aim.spin = spin;
      shoot(power);
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

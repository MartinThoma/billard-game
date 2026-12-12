/*
 * 8-ball rules (simplified WPA rules, see help dialog) and a training mode.
 */
(function (global) {
  'use strict';
  const B = (global.Billard = global.Billard || {});
  const P = B.physics;

  const GROUP_NAMES = { solids: 'Volle', stripes: 'Halbe', eight: 'die 8', open: 'offen' };

  function newGame(mode, names, breaker = 0) {
    const players =
      mode === 'training'
        ? [{ name: names[0] || 'Spieler 1', group: null }]
        : [
            { name: names[0] || 'Spieler 1', group: null },
            { name: names[1] || 'Spieler 2', group: null },
          ];
    return {
      mode, // 'eight' | 'training'
      players,
      current: mode === 'training' ? 0 : breaker,
      breaker,
      balls: P.rackBalls(),
      isBreak: true,
      ballInHand: true,
      kitchenOnly: true,
      calledPocket: null,
      shots: players.map(() => 0),
      startedAt: Date.now(),
      over: false,
      winner: null,
      reason: '',
      message: '',
      foul: null,
    };
  }

  function remaining(balls, group) {
    return balls.filter((b) => b.on && P.groupOf(b.id) === group).length;
  }

  /** What the given player has to hit next: 'open', 'solids', 'stripes' or 'eight'. */
  function targetOf(game, idx = game.current) {
    if (game.mode === 'training') return 'any';
    const g = game.players[idx].group;
    if (!g) return 'open';
    return remaining(game.balls, g) === 0 ? 'eight' : g;
  }

  function placeCueBall(game) {
    const cue = game.balls.find((b) => b.id === 0);
    const [x, y] = P.freeSpot(game.balls, P.HEAD_X, P.H / 2, 0, P.R, P.HEAD_X);
    Object.assign(cue, { x, y, vx: 0, vy: 0, wx: 0, wy: 0, on: true });
  }

  function respotEight(game) {
    const eight = game.balls.find((b) => b.id === 8);
    eight.on = true;
    const [x, y] = P.freeSpot(game.balls, P.FOOT_X, P.H / 2, 8);
    Object.assign(eight, { x, y, vx: 0, vy: 0, wx: 0, wy: 0 });
  }

  function pocketOf(sim, id) {
    const e = sim.events.find((ev) => ev.type === 'pocket' && ev.id === id);
    return e ? e.pocket : null;
  }

  /**
   * Applies the result of a finished shot to the game.
   * pre: {target} as computed before the shot; sim: the finished simulation.
   */
  function evaluate(game, sim, pre, settings = {}) {
    game.balls = sim.balls;
    return game.mode === 'training' ? evaluateTraining(game, sim) : evaluateEight(game, sim, pre, settings);
  }

  function evaluateTraining(game, sim) {
    game.shots[0]++;
    game.isBreak = false;
    game.ballInHand = false;
    game.kitchenOnly = false;
    game.foul = null;
    const n = sim.potted.filter((id) => id !== 0).length;
    let msg = n ? `${n} ${n === 1 ? 'Kugel' : 'Kugeln'} versenkt.` : '';
    if (sim.potted.includes(0)) {
      placeCueBall(game);
      game.ballInHand = true;
      msg = (msg + ' Weiße versenkt – du darfst sie neu platzieren.').trim();
    }
    const left = game.balls.filter((b) => b.on && b.id !== 0).length;
    if (left === 0) {
      game.over = true;
      game.winner = 0;
      game.reason = `Tisch in ${game.shots[0]} Stößen abgeräumt!`;
      msg = game.reason;
    }
    game.message = msg || `Stoß ${game.shots[0]}: noch ${left} Kugeln.`;
    return { gameOver: game.over };
  }

  function evaluateEight(game, sim, pre, settings) {
    const meIdx = game.current;
    const oppIdx = 1 - meIdx;
    const me = game.players[meIdx];
    const opp = game.players[oppIdx];
    const potted = sim.potted;
    const cueIn = potted.includes(0);
    const eightIn = potted.includes(8);
    const objPotted = potted.filter((id) => id !== 0 && id !== 8);
    const wasBreak = game.isBreak;
    game.shots[meIdx]++;

    // ---- fouls ----
    let foul = null;
    if (cueIn) foul = 'Weiße versenkt';
    else if (sim.firstHit === null) foul = 'Keine Kugel getroffen';
    else if (!wasBreak) {
      const fg = P.groupOf(sim.firstHit);
      if (pre.target === 'open' && fg === 'eight') foul = 'Bei offenem Tisch die 8 zuerst getroffen';
      else if (pre.target === 'eight' && fg !== 'eight') foul = 'Nicht die 8 zuerst getroffen';
      else if ((pre.target === 'solids' || pre.target === 'stripes') && fg !== pre.target)
        foul = `Falsche Kugel zuerst getroffen (${fg === 'eight' ? 'die 8' : GROUP_NAMES[fg]})`;
    }
    if (!foul && !wasBreak && potted.length === 0 && !sim.cushionAfterContact)
      foul = 'Nach dem Kontakt keine Bande berührt';

    game.isBreak = false;
    const called = game.calledPocket;
    game.calledPocket = null;
    game.foul = foul;
    const msgs = [];

    // ---- the 8 ----
    if (eightIn) {
      if (wasBreak) {
        respotEight(game);
        msgs.push('Die 8 fiel beim Anstoß und wird wieder aufgesetzt.');
      } else {
        const pocket = pocketOf(sim, 8);
        const calledOk = !settings.callEight || called === pocket;
        game.over = true;
        if (pre.target === 'eight' && !foul && calledOk) {
          game.winner = meIdx;
          game.reason = `${me.name} versenkt die 8 und gewinnt!`;
        } else {
          game.winner = oppIdx;
          if (foul) game.reason = `${me.name} versenkt die 8 mit Foul (${foul}).`;
          else if (pre.target !== 'eight') game.reason = `${me.name} versenkt die 8 zu früh.`;
          else game.reason = `${me.name} versenkt die 8 in der falschen Tasche.`;
        }
        game.message = game.reason;
        game.ballInHand = false;
        return { gameOver: true, foul };
      }
    }

    // ---- assign groups on an open table ----
    if (!wasBreak && pre.target === 'open' && !foul && objPotted.length) {
      me.group = P.groupOf(objPotted[0]);
      opp.group = me.group === 'solids' ? 'stripes' : 'solids';
      msgs.push(`${me.name} spielt die ${GROUP_NAMES[me.group]}, ${opp.name} die ${GROUP_NAMES[opp.group]}.`);
    }

    // ---- does the player continue? ----
    let cont = false;
    if (!foul) {
      if (wasBreak) cont = objPotted.length > 0 || eightIn;
      else if (me.group) cont = objPotted.some((id) => P.groupOf(id) === me.group);
    }

    if (cueIn) placeCueBall(game);
    game.ballInHand = !!foul;
    game.kitchenOnly = !!foul && wasBreak && cueIn;

    if (foul) {
      game.current = oppIdx;
      msgs.unshift(`Foul: ${foul}.`);
      msgs.push(`${opp.name} hat Ball in der Hand${game.kitchenOnly ? ' (hinter der Kopflinie)' : ''}.`);
    } else if (cont) {
      if (objPotted.length) msgs.push(`${me.name} hat versenkt und bleibt am Tisch.`);
    } else {
      game.current = oppIdx;
      msgs.push(`${opp.name} ist am Zug.`);
    }
    game.message = msgs.join(' ');
    return { gameOver: false, foul };
  }

  B.rules = { GROUP_NAMES, newGame, targetOf, remaining, evaluate, placeCueBall };
})(typeof globalThis !== 'undefined' ? globalThis : this);

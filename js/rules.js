/*
 * 8-ball rules (simplified WPA rules, see help dialog) and a training mode.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});
  const P = B.physics;

  const GROUP_NAMES = { solids: 'solids', stripes: 'stripes', eight: 'the 8', open: 'open' };

  function newGame(mode, names, breaker = 0) {
    const players =
      mode === 'training'
        ? [{ name: names[0] || 'Player 1', group: null }]
        : [
            { name: names[0] || 'Player 1', group: null },
            { name: names[1] || 'Player 2', group: null },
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
    let msg = n ? `${n} ${n === 1 ? 'ball' : 'balls'} potted.` : '';
    if (sim.potted.includes(0)) {
      placeCueBall(game);
      game.ballInHand = true;
      msg = (msg + ' Cue ball potted – place it anywhere.').trim();
    }
    const left = game.balls.filter((b) => b.on && b.id !== 0).length;
    if (left === 0) {
      game.over = true;
      game.winner = 0;
      game.reason = `Table cleared in ${game.shots[0]} shots!`;
      msg = game.reason;
    }
    game.message = msg || `Shot ${game.shots[0]}: ${left} balls left.`;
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
    if (cueIn) foul = 'cue ball potted';
    else if (sim.firstHit === null) foul = 'no ball hit';
    else if (!wasBreak) {
      const fg = P.groupOf(sim.firstHit);
      if (pre.target === 'open' && fg === 'eight') foul = 'hit the 8 first on an open table';
      else if (pre.target === 'eight' && fg !== 'eight') foul = 'did not hit the 8 first';
      else if ((pre.target === 'solids' || pre.target === 'stripes') && fg !== pre.target)
        foul = `hit the wrong ball first (${GROUP_NAMES[fg]})`;
    }
    if (!foul && !wasBreak && potted.length === 0 && !sim.cushionAfterContact)
      foul = 'no cushion touched after contact';

    game.isBreak = false;
    const called = game.calledPocket;
    game.calledPocket = null;
    game.foul = foul;
    const msgs = [];

    // ---- the 8 ----
    if (eightIn) {
      if (wasBreak) {
        respotEight(game);
        msgs.push('The 8 dropped on the break and is re-spotted.');
      } else {
        const pocket = pocketOf(sim, 8);
        const calledOk = !settings.callEight || called === pocket;
        game.over = true;
        if (pre.target === 'eight' && !foul && calledOk) {
          game.winner = meIdx;
          game.reason = `${me.name} pots the 8 and wins!`;
        } else {
          game.winner = oppIdx;
          if (foul) game.reason = `${me.name} pots the 8 with a foul (${foul}).`;
          else if (pre.target !== 'eight') game.reason = `${me.name} pots the 8 too early.`;
          else game.reason = `${me.name} pots the 8 in the wrong pocket.`;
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
      msgs.push(`${me.name} plays the ${GROUP_NAMES[me.group]}, ${opp.name} the ${GROUP_NAMES[opp.group]}.`);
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
      msgs.unshift(`Foul: ${foul[0].toUpperCase() + foul.slice(1)}.`);
      msgs.push(`${opp.name} has ball in hand${game.kitchenOnly ? ' (behind the head string)' : ''}.`);
    } else if (cont) {
      if (objPotted.length) msgs.push(`${me.name} potted and stays at the table.`);
    } else {
      game.current = oppIdx;
      msgs.push(`${opp.name}'s turn.`);
    }
    game.message = msgs.join(' ');
    return { gameOver: false, foul };
  }

  B.rules = { GROUP_NAMES, newGame, targetOf, remaining, evaluate, placeCueBall };
})(typeof globalThis !== 'undefined' ? globalThis : this);

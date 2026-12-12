/* Physics and rules tests. Run with `node tests/run-node.js` or open tests/index.html. */
(function (global) {
  'use strict';
  const B = global.Billiards;
  const P = B.physics;
  const Rules = B.rules;
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });
  const assert = (cond, msg) => {
    if (!cond) throw new Error(msg || 'assertion failed');
  };

  function run(sim, maxTime = 60) {
    for (let t = 0; t < maxTime && P.anyMoving(sim); t += P.DT) P.step(sim, P.DT);
    return sim;
  }

  function seeded(seed) {
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }

  function noOverlap(balls) {
    const on = balls.filter((b) => b.on);
    for (let i = 0; i < on.length; i++)
      for (let j = i + 1; j < on.length; j++)
        if (Math.hypot(on[i].x - on[j].x, on[i].y - on[j].y) < 2 * P.R - 0.05) return false;
    return true;
  }

  test('rack has 16 balls without overlap, the 8 in the middle', () => {
    const balls = P.rackBalls(seeded(1));
    assert(balls.length === 16);
    assert(new Set(balls.map((b) => b.id)).size === 16);
    assert(noOverlap(balls), 'overlap in rack');
    const eight = balls.find((b) => b.id === 8);
    assert(Math.abs(eight.y - P.H / 2) < 1e-9, '8 not centred');
  });

  test('break shots terminate and keep all balls on the table or in pockets', () => {
    for (let s = 1; s <= 12; s++) {
      const sim = P.createSim(P.rackBalls(seeded(s)));
      P.applyShot(sim, (s - 6) * 0.004, 1, 0);
      run(sim);
      assert(!P.anyMoving(sim), 'balls still moving after 60 s');
      for (const b of sim.balls) {
        assert(Number.isFinite(b.x) && Number.isFinite(b.y), 'NaN position');
        if (b.on) assert(b.x >= 0 && b.x <= P.W && b.y >= 0 && b.y <= P.H, `ball ${b.id} off table at ${b.x},${b.y}`);
      }
      assert(noOverlap(sim.balls), 'balls overlap after break');
      assert(sim.firstHit !== null, 'break did not hit the rack');
    }
  });

  test('stun shot transfers the speed, draw comes back, follow goes on', () => {
    const setup = () => [P.makeBall(0, 100, P.H / 2), P.makeBall(1, 108, P.H / 2)];
    const final = (spin) => {
      const sim = P.createSim(setup());
      P.applyShot(sim, 0, 0.35, spin);
      run(sim);
      return sim.balls[0].x;
    };
    const draw = final(-1);
    const stun = final(0);
    const follow = final(0.8);
    assert(draw < 100, `draw should come back (x=${draw.toFixed(1)})`);
    assert(Math.abs(stun - 102.3) < 6, `stun should stop near contact (x=${stun.toFixed(1)})`);
    assert(follow > 115, `follow should continue (x=${follow.toFixed(1)})`);
  });

  test('a ball sent into the corner is pocketed', () => {
    const sim = P.createSim([P.makeBall(0, 40, 40), P.makeBall(3, 20, 20)]);
    P.applyShot(sim, Math.atan2(-1, -1), 0.4, 0);
    run(sim);
    assert(sim.potted.includes(3), 'not pocketed');
    assert(sim.events.find((e) => e.type === 'pocket').pocket === 0, 'wrong pocket');
  });

  test('ball rolling along the rail into the side pocket region does not escape', () => {
    const sim = P.createSim([P.makeBall(0, 60, P.R + 0.01)]);
    P.applyShot(sim, 0, 0.6, 0);
    run(sim);
    const c = sim.balls[0];
    assert(!c.on || (c.y >= 0 && c.y <= P.H), 'escaped');
  });

  test('cushion reflects the ball', () => {
    const sim = P.createSim([P.makeBall(0, P.W / 4, P.H / 2)]);
    P.applyShot(sim, -Math.PI / 2, 0.3, 0);
    run(sim);
    assert(sim.events.some((e) => e.type === 'cushion'), 'no cushion contact');
    assert(sim.balls[0].on && sim.balls[0].y > 0);
  });

  test('prediction equals the real shot', () => {
    for (let s = 1; s <= 5; s++) {
      const balls = P.rackBalls(seeded(s));
      const angle = 0.05 * (s - 3);
      const pred = P.predict(balls, angle, 0.5, (s - 3) * 0.3);
      const sim = P.createSim(P.cloneBalls(balls));
      P.applyShot(sim, angle, 0.5, (s - 3) * 0.3);
      run(sim);
      const cue = sim.balls.find((b) => b.id === 0);
      const end = pred.cuePath[pred.cuePath.length - 1];
      assert(pred.firstHit === sim.firstHit, 'first hit differs');
      if (cue.on) assert(Math.hypot(end[0] - cue.x, end[1] - cue.y) < 0.5, 'end position differs');
      else assert(pred.cuePotted, 'potted state differs');
    }
  });

  // ---- rules ----
  function game8(groups) {
    const g = Rules.newGame('eight', ['A', 'B'], 0);
    g.isBreak = false;
    g.ballInHand = false;
    g.kitchenOnly = false;
    if (groups) {
      g.players[0].group = groups[0];
      g.players[1].group = groups[1];
    }
    return g;
  }
  function fakeSim(g, { potted = [], firstHit = null, rail = false, pocket = 0 }) {
    for (const id of potted) {
      const b = g.balls.find((x) => x.id === id);
      b.on = false;
    }
    return {
      balls: g.balls,
      potted,
      firstHit,
      cushionAfterContact: rail,
      events: potted.map((id) => ({ type: 'pocket', id, pocket })),
    };
  }
  function shot(g, opts, settings = { callEight: true }) {
    const pre = { target: Rules.targetOf(g) };
    return Rules.evaluate(g, fakeSim(g, opts), pre, settings);
  }

  test('open table: first pocketed ball assigns the groups', () => {
    const g = game8();
    shot(g, { potted: [11], firstHit: 2 });
    assert(g.players[0].group === 'stripes' && g.players[1].group === 'solids');
    assert(g.current === 0 && !g.foul, 'player should continue');
  });

  test('scratch is a foul and gives ball in hand', () => {
    const g = game8(['solids', 'stripes']);
    shot(g, { potted: [0, 3], firstHit: 3 });
    assert(g.foul && g.current === 1 && g.ballInHand && !g.kitchenOnly);
    assert(g.balls.find((b) => b.id === 0).on, 'cue ball not re-placed');
  });

  test('hitting the opponent ball first is a foul', () => {
    const g = game8(['solids', 'stripes']);
    shot(g, { firstHit: 12, rail: true });
    assert(g.foul && g.current === 1 && g.ballInHand);
  });

  test('no rail after contact is a foul', () => {
    const g = game8(['solids', 'stripes']);
    shot(g, { firstHit: 2, rail: false });
    assert(g.foul && g.current === 1);
  });

  test('legal miss passes the turn without foul', () => {
    const g = game8(['solids', 'stripes']);
    shot(g, { firstHit: 2, rail: true });
    assert(!g.foul && g.current === 1 && !g.ballInHand);
  });

  test('pocketing the 8 early loses', () => {
    const g = game8(['solids', 'stripes']);
    const r = shot(g, { potted: [8], firstHit: 2 });
    assert(r.gameOver && g.winner === 1);
  });

  test('8 on the break is re-spotted', () => {
    const g = Rules.newGame('eight', ['A', 'B'], 0);
    shot(g, { potted: [8], firstHit: 1 });
    assert(!g.over && g.balls.find((b) => b.id === 8).on && g.current === 0);
  });

  test('scratch on the break: ball in hand behind the head string', () => {
    const g = Rules.newGame('eight', ['A', 'B'], 0);
    shot(g, { potted: [0], firstHit: 1 });
    assert(g.current === 1 && g.ballInHand && g.kitchenOnly);
  });

  test('legal 8 in the called pocket wins, other pocket loses', () => {
    const clear = (g) => g.balls.forEach((b) => b.id >= 1 && b.id <= 7 && (b.on = false));
    let g = game8(['solids', 'stripes']);
    clear(g);
    g.calledPocket = 2;
    let r = shot(g, { potted: [8], firstHit: 8, pocket: 2 });
    assert(r.gameOver && g.winner === 0, 'should win');

    g = game8(['solids', 'stripes']);
    clear(g);
    g.calledPocket = 3;
    r = shot(g, { potted: [8], firstHit: 8, pocket: 2 });
    assert(r.gameOver && g.winner === 1, 'wrong pocket should lose');

    g = game8(['solids', 'stripes']);
    clear(g);
    g.calledPocket = 2;
    r = shot(g, { potted: [8, 0], firstHit: 8, pocket: 2 });
    assert(r.gameOver && g.winner === 1, '8 with scratch should lose');
  });

  test('training ends when the table is cleared', () => {
    const g = Rules.newGame('training', ['A']);
    const ids = g.balls.filter((b) => b.id !== 0).map((b) => b.id);
    const r = Rules.evaluate(g, fakeSim(g, { potted: ids, firstHit: 1 }), { target: 'any' });
    assert(r.gameOver && g.shots[0] === 1);
  });

  function runAll(log) {
    let failed = 0;
    for (const t of tests) {
      try {
        t.fn();
        log(`ok   ${t.name}`);
      } catch (e) {
        failed++;
        log(`FAIL ${t.name}: ${e.message}`);
      }
    }
    log(`${tests.length - failed}/${tests.length} passed`);
    return failed;
  }

  B.tests = { runAll };
})(typeof globalThis !== 'undefined' ? globalThis : this);

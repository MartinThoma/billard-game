/*
 * Billiards physics: table geometry, ball dynamics and shot prediction.
 * Units: centimetres and seconds. The simulation is deterministic, which is
 * what makes the aiming guide (a dry run of the very same physics) exact.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});

  // ---- Table (9 ft pool table, playing surface between cushion noses) ----
  const W = 254;
  const H = 127;
  const R = 2.8575; // ball radius (57.15 mm diameter)
  const D = 5.2; // cushion depth from nose to wooden rail
  const CORNER = 8.4; // distance from table corner to corner-pocket jaw point
  const SIDE = 6.9; // half width of the side-pocket mouth
  const SIDE_NARROW = 1.1; // how much side-pocket jaws narrow towards the back
  const CORNER_NARROW = 1.25; // slope factor of corner-pocket jaws

  // ---- Physical constants ----
  const G = 981;
  const MU_SLIDE = 0.2; // sliding friction cloth/ball
  const MU_ROLL = 0.014; // rolling resistance
  const E_BALL = 0.95; // restitution ball/ball
  const E_CUSHION = 0.78; // restitution ball/cushion
  const CUSHION_GRIP = 0.94; // fraction of tangential speed kept at the cushion
  const MAX_SPEED = 850; // cm/s, a hard break
  const STOP_SPEED = 0.8; // below this a rolling ball stops
  const DT = 1 / 120; // fixed simulation step

  const HEAD_X = W / 4; // head string
  const FOOT_X = (W * 3) / 4; // foot spot x

  const pockets = [
    { x: -3.2, y: -3.2, r: 5.3, corner: true },
    { x: W / 2, y: -5.0, r: 5.0, corner: false },
    { x: W + 3.2, y: -3.2, r: 5.3, corner: true },
    { x: -3.2, y: H + 3.2, r: 5.3, corner: true },
    { x: W / 2, y: H + 5.0, r: 5.0, corner: false },
    { x: W + 3.2, y: H + 3.2, r: 5.3, corner: true },
  ];

  // Cushions as polylines (nose line plus the angled pocket jaws).
  function buildCushions() {
    const c = CORNER;
    const cj = c - D * CORNER_NARROW;
    const s = SIDE;
    const lines = [
      // top rail, left and right of the side pocket
      [[cj, -D], [c, 0], [W / 2 - s, 0], [W / 2 - s + SIDE_NARROW, -D]],
      [[W / 2 + s - SIDE_NARROW, -D], [W / 2 + s, 0], [W - c, 0], [W - cj, -D]],
      // bottom rail
      [[cj, H + D], [c, H], [W / 2 - s, H], [W / 2 - s + SIDE_NARROW, H + D]],
      [[W / 2 + s - SIDE_NARROW, H + D], [W / 2 + s, H], [W - c, H], [W - cj, H + D]],
      // left and right rail
      [[-D, cj], [0, c], [0, H - c], [-D, H - cj]],
      [[W + D, cj], [W, c], [W, H - c], [W + D, H - cj]],
    ];
    const segs = [];
    for (const line of lines) {
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, ay] = line[i];
        const [bx, by] = line[i + 1];
        const dx = bx - ax;
        const dy = by - ay;
        segs.push({ ax, ay, bx, by, dx, dy, len2: dx * dx + dy * dy });
      }
    }
    return { lines, segs };
  }
  const cushions = buildCushions();

  // ---- Balls ----
  function makeBall(id, x, y) {
    return { id, x, y, vx: 0, vy: 0, wx: 0, wy: 0, on: true };
  }

  function cloneBalls(balls) {
    return balls.map((b) => ({ ...b }));
  }

  function groupOf(id) {
    if (id === 0) return 'cue';
    if (id === 8) return 'eight';
    return id < 8 ? 'solids' : 'stripes';
  }

  /** Standard 8-ball rack: 8 in the middle, one solid and one stripe in the back corners. */
  function rackBalls(random = Math.random) {
    const solids = [1, 2, 3, 4, 5, 6, 7];
    const stripes = [9, 10, 11, 12, 13, 14, 15];
    const shuffle = (a) => {
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    shuffle(solids);
    shuffle(stripes);
    const leftCorner = random() < 0.5 ? solids.pop() : stripes.pop();
    const rightCorner = groupOf(leftCorner) === 'solids' ? stripes.pop() : solids.pop();
    const rest = shuffle(solids.concat(stripes));

    const gap = 0.012;
    const dx = (2 * R + gap) * Math.cos(Math.PI / 6);
    const dy = R + gap / 2;
    const balls = [makeBall(0, HEAD_X, H / 2)];
    for (let row = 0; row < 5; row++) {
      for (let k = 0; k <= row; k++) {
        let id;
        if (row === 2 && k === 1) id = 8;
        else if (row === 4 && k === 0) id = leftCorner;
        else if (row === 4 && k === 4) id = rightCorner;
        else id = rest.pop();
        balls.push(makeBall(id, FOOT_X + row * dx, H / 2 + (2 * k - row) * dy));
      }
    }
    return balls;
  }

  // ---- Simulation ----
  function createSim(balls) {
    return {
      balls,
      time: 0,
      events: [],
      firstHit: null, // id of the first ball touched by the cue ball
      firstHitPos: null, // cue ball centre at that moment
      cushionAfterContact: false,
      potted: [], // ids in order of pocketing
      trace: null, // {cue: [[x,y]...], obj: [[x,y]...]} when predicting
    };
  }

  function speedOf(b) {
    return Math.hypot(b.vx, b.vy);
  }

  function isMoving(b) {
    return b.on && (b.vx !== 0 || b.vy !== 0 || b.wx !== 0 || b.wy !== 0);
  }

  function anyMoving(sim) {
    for (const b of sim.balls) if (isMoving(b)) return true;
    return false;
  }

  /**
   * Cloth friction. (wx, wy) is the spin expressed as the velocity the ball
   * would have if it rolled without slipping. While v != w the ball slides,
   * friction pulls both together until it rolls naturally (5/7 rule).
   */
  function applyFriction(b, h) {
    const sx = b.vx - b.wx;
    const sy = b.vy - b.wy;
    const slip = Math.hypot(sx, sy);
    const dv = MU_SLIDE * G * h;
    if (slip > 1e-9 && slip > 3.5 * dv) {
      const ux = sx / slip;
      const uy = sy / slip;
      b.vx -= ux * dv;
      b.vy -= uy * dv;
      b.wx += ux * 2.5 * dv;
      b.wy += uy * 2.5 * dv;
      return;
    }
    if (slip > 1e-9) {
      // slip ends within this step: switch to natural roll
      b.vx = (5 * b.vx + 2 * b.wx) / 7;
      b.vy = (5 * b.vy + 2 * b.wy) / 7;
    }
    const sp = Math.hypot(b.vx, b.vy);
    const dec = MU_ROLL * G * h;
    if (sp <= dec || sp < STOP_SPEED) {
      b.vx = b.vy = b.wx = b.wy = 0;
      return;
    }
    const f = (sp - dec) / sp;
    b.vx *= f;
    b.vy *= f;
    b.wx = b.vx;
    b.wy = b.vy;
  }

  function collideBalls(sim, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    const min = 2 * R;
    if (d2 >= min * min || d2 === 0) return;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const ny = dy / d;
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rel > 0) {
      const imp = ((1 + E_BALL) / 2) * rel;
      a.vx -= imp * nx;
      a.vy -= imp * ny;
      b.vx += imp * nx;
      b.vy += imp * ny;
      sim.events.push({ type: 'hit', a: a.id, b: b.id, speed: rel, t: sim.time });
      if (sim.firstHit === null && (a.id === 0 || b.id === 0)) {
        const cue = a.id === 0 ? a : b;
        sim.firstHit = a.id === 0 ? b.id : a.id;
        sim.firstHitPos = [cue.x, cue.y];
      }
    }
    // separate overlapping balls
    const push = (min - d) / 2 + 1e-6;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }

  function collideCushions(sim, b) {
    // Far away from every rail there is nothing to test.
    if (b.x > R + 0.5 && b.x < W - R - 0.5 && b.y > R + 0.5 && b.y < H - R - 0.5) return;
    for (const s of cushions.segs) {
      let t = ((b.x - s.ax) * s.dx + (b.y - s.ay) * s.dy) / s.len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = s.ax + t * s.dx;
      const py = s.ay + t * s.dy;
      const ex = b.x - px;
      const ey = b.y - py;
      const d2 = ex * ex + ey * ey;
      if (d2 >= R * R || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = ex / d;
      const ny = ey / d;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        const tx = b.vx - vn * nx;
        const ty = b.vy - vn * ny;
        b.vx = tx * CUSHION_GRIP - E_CUSHION * vn * nx;
        b.vy = ty * CUSHION_GRIP - E_CUSHION * vn * ny;
        const wn = b.wx * nx + b.wy * ny;
        const twx = b.wx - wn * nx;
        const twy = b.wy - wn * ny;
        b.wx = twx * CUSHION_GRIP - E_CUSHION * wn * nx;
        b.wy = twy * CUSHION_GRIP - E_CUSHION * wn * ny;
        sim.events.push({ type: 'cushion', id: b.id, speed: -vn, t: sim.time });
        if (sim.firstHit !== null) sim.cushionAfterContact = true;
      }
      b.x = px + nx * R;
      b.y = py + ny * R;
    }
  }

  function checkPocket(sim, b) {
    if (b.x > 0 && b.x < W && b.y > 0 && b.y < H) return;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < pockets.length; i++) {
      const p = pockets[i];
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const p = pockets[best];
    const escaped = b.x < -D || b.x > W + D || b.y < -D || b.y > H + D;
    if (bestD < p.r || escaped) {
      b.on = false;
      b.vx = b.vy = b.wx = b.wy = 0;
      b.x = p.x;
      b.y = p.y;
      sim.potted.push(b.id);
      sim.events.push({ type: 'pocket', id: b.id, pocket: best, t: sim.time });
    }
  }

  function substep(sim, h) {
    const balls = sim.balls;
    const n = balls.length;
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (!b.on) continue;
      if (b.vx || b.vy || b.wx || b.wy) {
        applyFriction(b, h);
        b.x += b.vx * h;
        b.y += b.vy * h;
      }
    }
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (!a.on) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.on) collideBalls(sim, a, b);
      }
    }
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (!b.on) continue;
      collideCushions(sim, b);
      checkPocket(sim, b);
    }
    if (sim.trace) {
      const tr = sim.trace;
      const cue = balls.find((b) => b.id === 0);
      if (cue && cue.on) addPoint(tr.cue, cue.x, cue.y);
      if (sim.firstHit !== null) {
        const ob = balls.find((b) => b.id === sim.firstHit);
        if (!tr.obj.length) tr.obj.push([ob.x, ob.y]);
        else if (ob.on) addPoint(tr.obj, ob.x, ob.y);
        if (tr.cueAtContact === null) tr.cueAtContact = tr.cue.length;
      }
    }
  }

  function addPoint(path, x, y) {
    const last = path[path.length - 1];
    if (!last || Math.abs(last[0] - x) + Math.abs(last[1] - y) > 0.4) path.push([x, y]);
  }

  function step(sim, dt = DT) {
    let maxV = 0;
    for (const b of sim.balls) if (b.on) maxV = Math.max(maxV, speedOf(b));
    const n = Math.min(48, Math.max(1, Math.ceil((maxV * dt) / (R * 0.35))));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      substep(sim, h);
      sim.time += h;
    }
  }

  /** Converts a power value 0..1 into a cue ball speed. Quadratic for fine control. */
  function powerToSpeed(power) {
    const p = Math.max(0, Math.min(1, power));
    return MAX_SPEED * (0.08 * p + 0.92 * p * p);
  }

  /**
   * Strikes the cue ball. spin in -1..1: positive = top spin (follow),
   * negative = back spin (draw). It corresponds to hitting the cue ball up to
   * half a radius above/below its centre.
   */
  function applyShot(sim, angle, power, spin) {
    const cue = sim.balls.find((b) => b.id === 0);
    const v = powerToSpeed(power);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    cue.vx = dx * v;
    cue.vy = dy * v;
    const w = v * 1.25 * Math.max(-1, Math.min(1, spin));
    cue.wx = dx * w;
    cue.wy = dy * w;
  }

  /**
   * Dry run of a shot. Returns the path of the cue ball and of the first
   * object ball it touches.
   */
  function predict(balls, angle, power, spin, maxTime = 15) {
    const sim = createSim(cloneBalls(balls));
    const cue = sim.balls.find((b) => b.id === 0);
    sim.trace = { cue: [[cue.x, cue.y]], obj: [], cueAtContact: null };
    applyShot(sim, angle, power, spin);
    const steps = Math.ceil(maxTime / DT);
    for (let i = 0; i < steps; i++) {
      step(sim, DT);
      const ob = sim.firstHit !== null ? sim.balls.find((b) => b.id === sim.firstHit) : null;
      const cueDone = !isMoving(cue);
      const objDone = !ob || !isMoving(ob);
      if (cueDone && objDone) break;
    }
    const ob = sim.firstHit !== null ? sim.balls.find((b) => b.id === sim.firstHit) : null;
    return {
      cuePath: sim.trace.cue,
      cueAtContact: sim.trace.cueAtContact,
      cuePotted: !cue.on,
      firstHit: sim.firstHit,
      contact: sim.firstHitPos,
      objPath: sim.trace.obj,
      objPotted: ob ? !ob.on : false,
    };
  }

  /** Finds a free spot for a ball near (x, y), searching along the table's long axis. */
  function freeSpot(balls, x, y, ignoreId = -1, minX = R, maxX = W - R) {
    const ok = (px, py) =>
      px >= minX &&
      px <= maxX &&
      py >= R &&
      py <= H - R &&
      balls.every((b) => !b.on || b.id === ignoreId || Math.hypot(b.x - px, b.y - py) >= 2 * R + 0.05);
    if (ok(x, y)) return [x, y];
    for (let r = 0.5; r < W; r += 0.5) {
      for (const sgn of [1, -1]) {
        const px = x + sgn * r;
        if (ok(px, y)) return [px, y];
      }
      for (let a = 0; a < 16; a++) {
        const px = x + r * Math.cos((a * Math.PI) / 8);
        const py = y + r * Math.sin((a * Math.PI) / 8);
        if (ok(px, py)) return [px, py];
      }
    }
    return [x, y];
  }

  function canPlace(balls, x, y, kitchenOnly) {
    if (x < R || x > (kitchenOnly ? HEAD_X : W - R) || y < R || y > H - R) return false;
    return balls.every((b) => !b.on || b.id === 0 || Math.hypot(b.x - x, b.y - y) >= 2 * R);
  }

  B.physics = {
    W,
    H,
    R,
    D,
    DT,
    CORNER,
    SIDE,
    HEAD_X,
    FOOT_X,
    MAX_SPEED,
    pockets,
    cushions,
    makeBall,
    cloneBalls,
    groupOf,
    rackBalls,
    createSim,
    step,
    anyMoving,
    isMoving,
    applyShot,
    powerToSpeed,
    predict,
    freeSpot,
    canPlace,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

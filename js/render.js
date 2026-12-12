/*
 * Canvas rendering of table, balls, cue and aiming guide.
 * In portrait orientation the table is rotated by 90 degrees counter-clockwise,
 * so the break is played from the bottom of the screen upwards.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});
  const P = B.physics;
  const { W, H, R, D } = P;
  const RAIL = 10; // visible wooden rail
  const M = D + RAIL; // margin around the playing surface

  const BALL_COLORS = {
    0: '#f7f3e8',
    1: '#f4c21b',
    2: '#1f4fb8',
    3: '#d4262a',
    4: '#5c2a8c',
    5: '#f07a17',
    6: '#138049',
    7: '#7c1d1f',
    8: '#141414',
  };
  const ballColor = (id) => BALL_COLORS[id > 8 ? id - 8 : id];

  const CLOTH = {
    green: ['#2a9160', '#17603c', '#14553a'],
    blue: ['#2a77b5', '#185486', '#144a78'],
    red: ['#b33a3a', '#842525', '#742020'],
  };

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.bg = document.createElement('canvas');
      this.view = { rot: false, s: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
      this.cloth = 'green';
    }

    resize(cssW, cssH, cloth) {
      const dpr = Math.min(global.devicePixelRatio || 1, 3);
      const rot = cssH > cssW * 1.05;
      let s, ox, oy;
      if (!rot) {
        s = 0.98 * Math.min(cssW / (W + 2 * M), cssH / (H + 2 * M));
        ox = (cssW - W * s) / 2;
        oy = (cssH - H * s) / 2;
      } else {
        s = 0.98 * Math.min(cssW / (H + 2 * M), cssH / (W + 2 * M));
        ox = (cssW - H * s) / 2;
        oy = (cssH - W * s) / 2;
      }
      this.view = { rot, s, ox, oy, dpr, w: cssW, h: cssH };
      if (cloth) this.cloth = cloth;
      for (const c of [this.canvas, this.bg]) {
        c.width = Math.round(cssW * dpr);
        c.height = Math.round(cssH * dpr);
      }
      this.canvas.style.width = cssW + 'px';
      this.canvas.style.height = cssH + 'px';
      this.drawBackground();
    }

    setTableTransform(ctx) {
      const { rot, s, ox, oy, dpr } = this.view;
      if (!rot) ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
      else ctx.setTransform(0, -dpr * s, dpr * s, 0, dpr * ox, dpr * (oy + W * s));
    }

    /** CSS pixel position (relative to the canvas) -> table coordinates. */
    toTable(X, Y) {
      const { rot, s, ox, oy } = this.view;
      if (!rot) return [(X - ox) / s, (Y - oy) / s];
      return [W - (Y - oy) / s, (X - ox) / s];
    }

    toScreen(x, y) {
      const { rot, s, ox, oy } = this.view;
      if (!rot) return [ox + x * s, oy + y * s];
      return [ox + y * s, oy + (W - x) * s];
    }

    /** Converts a screen direction into a table direction (for keyboard/fine aiming). */
    get rotated() {
      return this.view.rot;
    }

    drawBackground() {
      const ctx = this.bg.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.bg.width, this.bg.height);
      this.setTableTransform(ctx);
      const [light, mid, dark] = CLOTH[this.cloth] || CLOTH.green;

      // shadow under the table
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 30 * this.view.dpr;
      roundRect(ctx, -M, -M, W + 2 * M, H + 2 * M, 6);
      ctx.fillStyle = '#4a2a14';
      ctx.fill();
      ctx.restore();

      // wooden rail
      const wood = ctx.createLinearGradient(-M, -M, W + M, H + M);
      wood.addColorStop(0, '#7a4521');
      wood.addColorStop(0.5, '#5e3216');
      wood.addColorStop(1, '#7a4521');
      roundRect(ctx, -M, -M, W + 2 * M, H + 2 * M, 6);
      ctx.fillStyle = wood;
      ctx.fill();
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = 'rgba(255,220,170,0.25)';
      roundRect(ctx, -M + 1.2, -M + 1.2, W + 2 * M - 2.4, H + 2 * M - 2.4, 5);
      ctx.stroke();

      // cloth (incl. the area below the cushions)
      const cloth = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.65);
      cloth.addColorStop(0, light);
      cloth.addColorStop(1, mid);
      ctx.fillStyle = cloth;
      ctx.fillRect(-D, -D, W + 2 * D, H + 2 * D);

      // pockets
      for (const p of P.pockets) {
        const r = p.r + 0.7;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        g.addColorStop(0, '#000');
        g.addColorStop(0.75, '#0b0b0b');
        g.addColorStop(1, '#2b2b2b');
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      }

      // cushions
      for (const line of P.cushions.lines) {
        ctx.beginPath();
        ctx.moveTo(line[0][0], line[0][1]);
        for (let i = 1; i < line.length; i++) ctx.lineTo(line[i][0], line[i][1]);
        ctx.closePath();
        ctx.fillStyle = dark;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(line[1][0], line[1][1]);
        ctx.lineTo(line[2][0], line[2][1]);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }

      // diamonds
      ctx.fillStyle = '#efe6cf';
      const off = D + RAIL / 2;
      const diamond = (x, y) => {
        ctx.beginPath();
        ctx.moveTo(x - 1.1, y);
        ctx.lineTo(x, y - 0.7);
        ctx.lineTo(x + 1.1, y);
        ctx.lineTo(x, y + 0.7);
        ctx.closePath();
        ctx.fill();
      };
      for (let i = 1; i < 8; i++) {
        if (i === 4) continue;
        diamond((W * i) / 8, -off);
        diamond((W * i) / 8, H + off);
      }
      for (let i = 1; i < 4; i++) {
        diamond(-off, (H * i) / 4);
        diamond(W + off, (H * i) / 4);
      }

      // head string and spots
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.moveTo(P.HEAD_X, 0);
      ctx.lineTo(P.HEAD_X, H);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      for (const x of [P.HEAD_X, P.FOOT_X]) {
        ctx.beginPath();
        ctx.arc(x, H / 2, 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /**
     * state: {balls, aim: {angle, power, pull}|null, prediction, guide,
     *         ballInHand, kitchenOnly, callPockets, calledPocket, targetIds}
     */
    draw(state) {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.drawImage(this.bg, 0, 0);
      this.setTableTransform(ctx);

      const cue = state.balls.find((b) => b.id === 0);

      if (state.ballInHand && state.kitchenOnly) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(0, 0, P.HEAD_X, H);
      }

      if (state.callPockets) this.drawPocketCalls(ctx, state.calledPocket, state.time || 0);

      // light direction is fixed on screen (top left)
      const light = this.view.rot ? [0.38, -0.38] : [-0.38, -0.38];

      for (const b of state.balls) if (b.on) this.drawShadow(ctx, b, light);
      if (state.prediction && cue && cue.on) this.drawPrediction(ctx, state.prediction, state.guide);
      if (state.targetIds) {
        ctx.lineWidth = 0.35;
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        for (const b of state.balls) {
          if (!b.on || !state.targetIds.includes(b.id)) continue;
          ctx.beginPath();
          ctx.arc(b.x, b.y, R + 0.7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      for (const b of state.balls) if (b.on) this.drawBall(ctx, b, light);

      if (cue && cue.on && state.ballInHand) {
        ctx.save();
        ctx.setLineDash([1.2, 1.2]);
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(cue.x, cue.y, R + 2.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (state.aim && cue && cue.on) this.drawCue(ctx, cue, state.aim);

      this.drawNumbers(state.balls);
    }

    drawShadow(ctx, b, light) {
      ctx.beginPath();
      ctx.arc(b.x - light[0] * 1.6, b.y - light[1] * 1.6, R * 1.02, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fill();
    }

    drawBall(ctx, b, light) {
      const col = ballColor(b.id);
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, R, 0, Math.PI * 2);
      if (b.id > 8) {
        ctx.fillStyle = '#f7f3e8';
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = col;
        if (this.view.rot) ctx.fillRect(b.x - R * 0.55, b.y - R, R * 1.1, 2 * R);
        else ctx.fillRect(b.x - R, b.y - R * 0.55, 2 * R, R * 1.1);
      } else {
        ctx.fillStyle = col;
        ctx.fill();
      }
      ctx.restore();
      if (b.id > 0) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, R * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fbf8ef';
        ctx.fill();
      }
      const g = ctx.createRadialGradient(b.x + light[0] * R, b.y + light[1] * R, R * 0.05, b.x, b.y, R);
      g.addColorStop(0, 'rgba(255,255,255,0.75)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.7, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.4)');
      ctx.beginPath();
      ctx.arc(b.x, b.y, R, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }

    drawNumbers(balls) {
      const ctx = this.ctx;
      const { dpr, s } = this.view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = R * 0.62 * s;
      if (size < 5) return;
      ctx.font = `700 ${size.toFixed(1)}px system-ui, sans-serif`;
      for (const b of balls) {
        if (!b.on || b.id === 0) continue;
        const [x, y] = this.toScreen(b.x, b.y);
        ctx.fillText(String(b.id), x, y + size * 0.06);
      }
      this.setTableTransform(ctx);
    }

    drawCue(ctx, cue, aim) {
      const pull = 1.2 + (aim.pull || 0) * 22;
      const len = 135;
      ctx.save();
      ctx.translate(cue.x, cue.y);
      ctx.rotate(aim.angle + Math.PI);
      const x0 = R + pull;
      // shadow
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.moveTo(x0 + 1.2, -0.45 + 1.2);
      ctx.lineTo(x0 + len + 1.2, -1.4 + 1.2);
      ctx.lineTo(x0 + len + 1.2, 1.4 + 1.2);
      ctx.lineTo(x0 + 1.2, 0.45 + 1.2);
      ctx.fill();
      const g = ctx.createLinearGradient(x0, 0, x0 + len, 0);
      g.addColorStop(0, '#3a6fb0');
      g.addColorStop(0.012, '#3a6fb0');
      g.addColorStop(0.013, '#f3f0e6');
      g.addColorStop(0.04, '#f3f0e6');
      g.addColorStop(0.041, '#e2c48f');
      g.addColorStop(0.62, '#c99a5b');
      g.addColorStop(0.63, '#2a1a10');
      g.addColorStop(0.7, '#5a2c14');
      g.addColorStop(1, '#1d120b');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x0, -0.45);
      ctx.lineTo(x0 + len, -1.4);
      ctx.lineTo(x0 + len, 1.4);
      ctx.lineTo(x0, 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawPrediction(ctx, pred, guide) {
      const full = guide === 'full';
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      let cuePath = pred.cuePath;
      let after = null;
      if (pred.cueAtContact !== null) {
        after = cuePath.slice(Math.max(0, pred.cueAtContact - 1));
        cuePath = cuePath.slice(0, pred.cueAtContact);
        if (pred.contact) cuePath = cuePath.concat([pred.contact]);
      } else if (!full) {
        cuePath = truncate(cuePath, 160);
      }

      // path of the cue ball up to the first contact
      ctx.setLineDash([]);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      polyline(ctx, cuePath);

      if (pred.contact) {
        const [cx, cy] = pred.contact;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.lineWidth = 0.35;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fill();

        // object ball
        if (pred.objPath.length > 1) {
          const obj = full ? pred.objPath : truncate(pred.objPath, 45);
          ctx.setLineDash([]);
          ctx.lineWidth = 0.55;
          ctx.strokeStyle = 'rgba(255,214,90,0.9)';
          polyline(ctx, obj);
          if (full) endMarker(ctx, obj, pred.objPotted, 'rgba(255,214,90,0.9)');
        }
      }

      // cue ball after the contact
      if (after && after.length > 1) {
        const path = full ? after : truncate(after, 30);
        ctx.setLineDash([1.4, 1.2]);
        ctx.lineWidth = 0.45;
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        polyline(ctx, path);
        ctx.setLineDash([]);
        if (full) endMarker(ctx, path, pred.cuePotted, 'rgba(255,255,255,0.75)');
      } else if (full && !pred.contact) {
        endMarker(ctx, cuePath, pred.cuePotted, 'rgba(255,255,255,0.75)');
      }
      ctx.restore();
    }

    drawPocketCalls(ctx, called, time) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 5);
      P.pockets.forEach((p, i) => {
        const [x, y] = pocketCallPos(i);
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, Math.PI * 2);
        if (called === i) {
          ctx.fillStyle = '#141414';
          ctx.fill();
          ctx.lineWidth = 0.7;
          ctx.strokeStyle = '#ffd65a';
          ctx.stroke();
        } else {
          ctx.lineWidth = 0.5;
          ctx.strokeStyle = `rgba(255,214,90,${called === null ? pulse : 0.35})`;
          ctx.setLineDash([1, 0.8]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      });
      if (called !== null) {
        const [x, y] = pocketCallPos(called);
        const ctx2 = this.ctx;
        const [sx, sy] = this.toScreen(x, y);
        ctx2.save();
        ctx2.setTransform(this.view.dpr, 0, 0, this.view.dpr, 0, 0);
        ctx2.fillStyle = '#fff';
        ctx2.textAlign = 'center';
        ctx2.textBaseline = 'middle';
        ctx2.font = `700 ${Math.max(8, 3 * this.view.s).toFixed(1)}px system-ui, sans-serif`;
        ctx2.fillText('8', sx, sy + 0.5);
        ctx2.restore();
      }
    }
  }

  /** Where the "call pocket" marker for pocket i is drawn (on the rail). */
  function pocketCallPos(i) {
    const p = P.pockets[i];
    if (p.corner) {
      const sx = p.x < W / 2 ? -1 : 1;
      const sy = p.y < H / 2 ? -1 : 1;
      return [p.x + sx * 6.2, p.y + sy * 6.2];
    }
    return [p.x, p.y + (p.y < 0 ? -7.6 : 7.6)];
  }

  function polyline(ctx, pts) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  function endMarker(ctx, pts, potted, color) {
    if (pts.length < 2 || potted) return;
    const [x, y] = pts[pts.length - 1];
    ctx.save();
    ctx.setLineDash([0.8, 0.8]);
    ctx.lineWidth = 0.3;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function truncate(pts, maxLen) {
    const out = [pts[0]];
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (len + d >= maxLen) {
        const f = (maxLen - len) / d;
        out.push([pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1])]);
        return out;
      }
      len += d;
      out.push(pts[i]);
    }
    return out;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  B.Renderer = Renderer;
  B.render = { ballColor, pocketCallPos, MARGIN: M };
})(typeof globalThis !== 'undefined' ? globalThis : this);

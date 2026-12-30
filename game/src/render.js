// Frostline Curling — broadcast-style top-down renderer.
// Procedural ice texture, house, broom trails, stones, aiming arc, HUD and side panels.

import {
  SHEET_HALF_W, DELIVERY_Y, HOG_LINE, FAR_HOG_LINE, TEE_LINE, BACK_LINE, SHEET_END,
  HOUSE_R, STONE_R, TEAMS, WEIGHTS, distToTee, predictPath,
} from './physics.js';


export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.icePattern = this.makeIceTexture();
    this.dpr = 1;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.modeBox = null;
    this.startBox = null;
    this.cw = 1280;
    this.ch = 800;
    this.left = 0;
    this.sheetW = 0;
    this.sheetTop = 0;
    this.sheetH = 0;
  }

  /** Procedural frozen-pebble ice texture, drawn once into an offscreen tile. */
  makeIceTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#d9eef7');
    grad.addColorStop(0.5, '#eaf8fc');
    grad.addColorStop(1, '#d3eaf4');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    let seed = 1337;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 1800; i++) {
      const x = rnd() * 256, y = rnd() * 256, r = 0.4 + rnd() * 1.6;
      g.fillStyle = rnd() > 0.48 ? 'rgba(255,255,255,0.45)' : 'rgba(126,175,196,0.14)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 0.7;
    for (let i = 0; i < 26; i++) {
      const y = rnd() * 256;
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + (rnd() - 0.5) * 9); g.stroke();
    }
    return this.ctx.createPattern(c, 'repeat');
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cw = w; this.ch = h;

    const top = 94, bottom = 78;
    const availH = h - top - bottom;
    this.showPanels = w >= 1080;
    const sideGap = this.showPanels ? 32 : 20;
    const panelReserve = this.showPanels ? 2 * (246 + 72) : 0;
    const maxSheetW = w - panelReserve - 40;
    const sheetWorldH = SHEET_END + 0.18;
    this.scale = Math.min(availH / sheetWorldH, maxSheetW / (SHEET_HALF_W * 2 + 0.9));
    this.sheetW = SHEET_HALF_W * 2 * this.scale;
    this.left = (w - this.sheetW) / 2;
    this.ox = w / 2;
    this.sheetTop = top + (availH - sheetWorldH * this.scale) / 2;
    this.oy = this.sheetTop + 0.18 * this.scale;
    this.sheetH = sheetWorldH * this.scale;
  }

  toScreen(x, y) { return [this.ox + x * this.scale, this.oy + y * this.scale]; }
  toWorld(sx, sy) { return [(sx - this.ox) / this.scale, (sy - this.oy) / this.scale]; }

  render(state, time) {
    const g = this.ctx;
    const { cw, ch, scale, ox, oy } = this;
    this.modeBox = null;
    this.startBox = null;

    // Arena backdrop with warm overhead rink lights
    const bg = g.createRadialGradient(cw * 0.5, ch * 0.42, 40, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.8);
    bg.addColorStop(0, '#173044');
    bg.addColorStop(0.55, '#0d1c2a');
    bg.addColorStop(1, '#060d16');
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);

    const left = this.left;
    const sheetW = this.sheetW;
    const top = this.sheetTop;
    const sheetH = this.sheetH;

    // Sheet drop shadow and surrounding rink frame
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.7)';
    g.shadowBlur = 38;
    g.shadowOffsetY = 12;
    g.fillStyle = '#123247';
    g.beginPath();
    g.roundRect(left - 0.24 * scale, top - 0.22 * scale, sheetW + 0.48 * scale, sheetH + 0.34 * scale, 0.28 * scale);
    g.fill();
    g.restore();

    // Sheet ice clipped to rounded rectangle
    g.save();
    g.beginPath();
    g.roundRect(left, top, sheetW, sheetH, 0.18 * scale);
    g.clip();
    g.fillStyle = this.icePattern;
    g.fillRect(left, top, sheetW, sheetH);

    const sheen = g.createLinearGradient(left, 0, left + sheetW, 0);
    sheen.addColorStop(0, 'rgba(90,145,170,0.22)');
    sheen.addColorStop(0.14, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(0.86, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(1, 'rgba(90,145,170,0.22)');
    g.fillStyle = sheen;
    g.fillRect(left, top, sheetW, sheetH);

    this.drawLines(g);
    this.drawHouse(g);
    this.drawTrails(g, state.stones);
    this.drawSweepZone(g, state, time);
    for (const s of state.stones) {
      if (!s.removed) this.drawStone(g, s, state.selectedId === s.id);
    }
    if (state.mode === 'aim' && state.aim) this.drawAim(g, state, time);
    // Banner drawn over the sheet so aiming guides and stones are never hidden
    if (state.banner && state.bannerUntil > time) this.drawBanner(g, state, time);
    g.restore();

    this.drawBoards(g, left, top, sheetW, sheetH, scale);
    this.drawHUD(g, state, time);
    if (this.showPanels) {
      this.drawLeftPanel(g, state, left);
      this.drawRightPanel(g, state, left + sheetW);
    }
    if (state.screen === 'title' || state.screen === 'gameover') this.drawOverlay(g, state);
  }

  drawLines(g) {
    const s = this.scale;
    const line = (y, color, width = 0.03, dash = []) => {
      const [, sy] = this.toScreen(0, y);
      g.save();
      g.strokeStyle = color; g.lineWidth = Math.max(1, width * s);
      g.setLineDash(dash.map(d => d * s));
      const [lx] = this.toScreen(-SHEET_HALF_W, y);
      const [rx] = this.toScreen(SHEET_HALF_W, y);
      g.beginPath(); g.moveTo(lx, sy); g.lineTo(rx, sy); g.stroke();
      g.restore();
    };
    line(HOG_LINE, 'rgba(205,52,64,0.82)', 0.042);
    line(FAR_HOG_LINE, 'rgba(205,52,64,0.82)', 0.042);
    line(TEE_LINE, 'rgba(44,96,140,0.42)', 0.018);
    line(BACK_LINE, 'rgba(44,96,140,0.35)', 0.018);
    // centre line (dashed)
    g.save();
    g.strokeStyle = 'rgba(70,120,150,0.24)';
    g.lineWidth = Math.max(1, 0.014 * s);
    g.setLineDash([0.16 * s, 0.16 * s]);
    const [cx, y0] = this.toScreen(0, HOG_LINE);
    const [, y1] = this.toScreen(0, BACK_LINE);
    g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, y1); g.stroke();
    g.restore();
    // label the hog lines subtly
    g.save();
    g.font = `700 ${Math.max(8, Math.round(0.16 * s))}px system-ui, sans-serif`;
    g.fillStyle = 'rgba(190,55,65,0.65)';
    g.textAlign = 'left';
    const [lx] = this.toScreen(-SHEET_HALF_W + 0.12, HOG_LINE);
    const [, hy] = this.toScreen(0, HOG_LINE);
    g.fillText('HOG', lx, hy - 0.08 * s);
    g.restore();
  }

  drawHouse(g) {
    const [cx, cy] = this.toScreen(0, TEE_LINE);
    const s = this.scale;
    const rings = [
      { r: HOUSE_R, c: '#244f88' },
      { r: HOUSE_R * 0.75, c: '#f5f8fc' },
      { r: HOUSE_R * 0.50, c: '#c9383b' },
      { r: HOUSE_R * 0.25, c: '#f5f8fc' },
    ];
    for (const ring of rings) {
      g.beginPath(); g.arc(cx, cy, ring.r * s, 0, Math.PI * 2);
      g.fillStyle = ring.c; g.globalAlpha = 0.90; g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(15,40,65,0.28)'; g.lineWidth = Math.max(1, 0.012 * s); g.stroke();
    }
    g.beginPath(); g.arc(cx, cy, 0.042 * s, 0, Math.PI * 2);
    g.fillStyle = '#1d3c62'; g.fill();
  }

  drawTrails(g, stones) {
    const s = this.scale;
    for (const st of stones) {
      if (st.trail.length < 2 || st.removed) continue;
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (let i = 1; i < st.trail.length; i++) {
        const a = st.trail[i - 1], b = st.trail[i];
        const [ax, ay] = this.toScreen(a.x, a.y);
        const [bx, by] = this.toScreen(b.x, b.y);
        const swept = Math.max(a.sweep, b.sweep);
        g.strokeStyle = swept > 0.05
          ? `rgba(255,255,255,${0.32 + 0.48 * swept})`
          : 'rgba(92,150,178,0.24)';
        g.lineWidth = (swept > 0.05 ? 0.075 + swept * 0.065 : 0.036) * s;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      }
      for (let i = 2; i < st.trail.length; i += 3) {
        const p = st.trail[i];
        if (p.sweep < 0.15) continue;
        const [px, py] = this.toScreen(p.x, p.y);
        g.strokeStyle = `rgba(255,255,255,${0.28 + 0.35 * p.sweep})`;
        g.lineWidth = Math.max(1, 0.015 * s);
        g.beginPath();
        g.moveTo(px - 0.14 * s, py + 0.04 * s);
        g.lineTo(px + 0.14 * s, py - 0.04 * s);
        g.stroke();
      }
    }
  }

  drawSweepZone(g, state, time) {
    if (state.mode !== 'sweep' || !state.sweepActive) return;
    const st = state.stones.find(x => x.id === state.activeStoneId);
    if (!st) return;
    const [x, y] = this.toScreen(st.x, st.y);
    const s = this.scale;
    const r = (0.36 + 0.10 * Math.sin(time * 18)) * s;
    const grd = g.createRadialGradient(x, y, 0.05 * s, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.62)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(x, y + 0.16 * s, r * 1.3, r * 0.55, 0, 0, Math.PI * 2); g.fill();
    for (const side of [-1, 1]) {
      const bx = x + side * 0.28 * s;
      const by = y + (0.14 + 0.05 * Math.sin(time * 22 + side)) * s;
      g.strokeStyle = '#c98d4f'; g.lineWidth = Math.max(2, 0.028 * s);
      g.beginPath(); g.moveTo(bx, by - 0.26 * s); g.lineTo(bx + side * 0.04 * s, by); g.stroke();
      g.strokeStyle = '#f3e2bd'; g.lineWidth = Math.max(3, 0.065 * s);
      g.beginPath(); g.moveTo(bx - 0.08 * s, by); g.lineTo(bx + 0.08 * s, by); g.stroke();
    }
  }

  drawStone(g, st, selected) {
    const [x, y] = this.toScreen(st.x, st.y);
    const s = this.scale;
    const r = STONE_R * s;
    const team = TEAMS[st.team];
    g.fillStyle = 'rgba(16,42,64,0.36)';
    g.beginPath(); g.ellipse(x + 0.015 * s, y + 0.028 * s, r * 1.16, r * 0.94, 0, 0, Math.PI * 2); g.fill();

    const body = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
    body.addColorStop(0, '#7a8895');
    body.addColorStop(0.48, '#3d4b58');
    body.addColorStop(1, '#1e2935');
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = body; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = Math.max(1, 0.012 * s); g.stroke();

    g.beginPath(); g.arc(x, y, r * 0.75, 0, Math.PI * 2);
    const cap = g.createRadialGradient(x - r * 0.28, y - r * 0.3, r * 0.05, x, y, r * 0.75);
    cap.addColorStop(0, team.light);
    cap.addColorStop(0.55, team.accent);
    cap.addColorStop(1, team.dark);
    g.fillStyle = cap; g.fill();
    g.strokeStyle = team.trim; g.lineWidth = Math.max(1, 0.014 * s); g.stroke();

    g.save();
    g.translate(x, y); g.rotate(st.angle);
    g.fillStyle = '#f6f0e3';
    g.strokeStyle = '#27323c';
    g.lineWidth = Math.max(1, 0.012 * s);
    g.beginPath();
    g.roundRect(-r * 0.16, -r * 0.48, r * 0.32, r * 0.92, r * 0.09);
    g.fill(); g.stroke();
    g.fillStyle = team.accent;
    g.beginPath(); g.arc(0, 0, r * 0.10, 0, Math.PI * 2); g.fill();
    g.restore();

    if (selected) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1.5, 0.022 * s);
      g.setLineDash([0.06 * s, 0.05 * s]);
      g.beginPath(); g.arc(x, y, r * 1.55, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    }
  }

  drawAim(g, state, time) {
    const aim = state.aim;
    const s = this.scale;
    const [sx, sy] = this.toScreen(0, DELIVERY_Y);
    const path = predictPath(0, DELIVERY_Y, aim.speed, aim.angle, aim.spin);
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.72)';
    g.lineWidth = Math.max(1.5, 0.024 * s);
    g.setLineDash([0.12 * s, 0.10 * s]);
    g.lineDashOffset = -time * 16;
    g.beginPath(); g.moveTo(sx, sy);
    for (const p of path) {
      const [px, py] = this.toScreen(p.x, p.y);
      g.lineTo(px, py);
    }
    g.stroke();
    g.setLineDash([]);

    if (path.length) {
      const last = path[path.length - 1];
      const [ex, ey] = this.toScreen(last.x, last.y);
      g.strokeStyle = 'rgba(255,255,255,0.90)';
      g.lineWidth = Math.max(1.5, 0.02 * s);
      g.beginPath(); g.arc(ex, ey, 0.13 * s, 0, Math.PI * 2); g.stroke();
      // small crosshair at predicted resting spot
      g.beginPath();
      g.moveTo(ex - 0.06 * s, ey); g.lineTo(ex + 0.06 * s, ey);
      g.moveTo(ex, ey - 0.06 * s); g.lineTo(ex, ey + 0.06 * s);
      g.stroke();
    }

    // Aim arrow near the delivery point
    const len = (0.38 + aim.power * 0.55) * s;
    const ax = sx + Math.sin(aim.angle) * len;
    const ay = sy + Math.cos(aim.angle) * len;
    g.strokeStyle = '#fff4d2';
    g.lineWidth = Math.max(2, 0.032 * s);
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(ax, ay); g.stroke();
    g.fillStyle = '#fff4d2';
    g.beginPath(); g.arc(ax, ay, 0.055 * s, 0, Math.PI * 2); g.fill();

    const dir = aim.spin > 0.12 ? '↶  CCW' : aim.spin < -0.12 ? '↷  CW' : '·  STRAIGHT';
    g.font = `700 ${Math.max(10, Math.round(0.17 * s))}px system-ui, sans-serif`;
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.textAlign = 'center';
    g.fillText(dir, sx, sy - 0.16 * s);
    g.restore();
  }

  drawBoards(g, left, top, sheetW, sheetH, s) {
    for (const side of [-1, 1]) {
      const bx = side < 0 ? left - 0.24 * s : left + sheetW;
      g.fillStyle = '#3a261c';
      g.fillRect(bx, top - 0.10 * s, 0.24 * s, sheetH + 0.20 * s);
      g.fillStyle = '#5e3e2b';
      g.fillRect(bx + 0.03 * s, top - 0.10 * s, 0.05 * s, sheetH + 0.20 * s);
      g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 1;
      for (let y = 0; y < SHEET_END; y += 1.2) {
        const [, sy] = this.toScreen(0, y);
        g.beginPath(); g.moveTo(bx, sy); g.lineTo(bx + 0.24 * s, sy); g.stroke();
      }
    }
    g.fillStyle = 'rgba(190,220,238,0.5)';
    g.font = '600 10px system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillText('DELIVERY END', left, top - 0.11 * s);
    g.textAlign = 'right';
    g.fillText('HOUSE END', left + sheetW, top - 0.11 * s);
  }

  drawHUD(g, state, time) {
    const c = g, w = this.cw;
    const bar = c.createLinearGradient(0, 0, 0, 82);
    bar.addColorStop(0, 'rgba(9,20,31,0.98)');
    bar.addColorStop(1, 'rgba(9,20,31,0.72)');
    c.fillStyle = bar;
    c.fillRect(0, 0, w, 82);
    c.strokeStyle = 'rgba(160,205,230,0.16)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, 82); c.lineTo(w, 82); c.stroke();

    c.textAlign = 'left';
    c.fillStyle = '#f4f9fc';
    c.font = '800 20px system-ui, -apple-system, sans-serif';
    c.fillText('FROSTLINE', 24, 32);
    c.fillStyle = '#7eb9d6';
    c.font = '700 10px system-ui, sans-serif';
    c.fillText('C U R L I N G   C L U B', 25, 48);
    c.fillStyle = 'rgba(204,226,240,0.62)';
    c.font = '600 11px system-ui, sans-serif';
    c.fillText(`${state.modeName}  ·  ${state.mode === 'aim' ? 'Aim & deliver' : state.mode === 'sweep' ? 'Sweep the stone' : 'Between shots'}`, 25, 68);

    const bx = Math.max(250, w * 0.30);
    const bw = Math.min(500, w - bx - 24);
    this.drawScoreboard(c, bx, 10, bw, 62, state);

    // Bottom bar
    const bot = c.createLinearGradient(0, this.ch - 76, 0, this.ch);
    bot.addColorStop(0, 'rgba(9,20,31,0.0)');
    bot.addColorStop(0.35, 'rgba(9,20,31,0.88)');
    bot.addColorStop(1, 'rgba(9,20,31,0.98)');
    c.fillStyle = bot;
    c.fillRect(0, this.ch - 76, w, 76);

    c.textAlign = 'left';
    c.font = '600 12px system-ui, sans-serif';
    c.fillStyle = 'rgba(225,240,250,0.88)';
    c.fillText(this.controlHint(state), 24, this.ch - 45);
    c.fillStyle = 'rgba(160,195,214,0.55)';
    c.font = '500 11px system-ui, sans-serif';
    c.fillText('Mouse: aim / click to deliver  ·  Q/E or wheel: spin  ·  1–5: weight  ·  SPACE: deliver / hold to sweep  ·  M: mute', 24, this.ch - 23);

    if (state.mode === 'aim' && state.aim) {
      const mx = w - 262, my = this.ch - 56, mw = 238;
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.beginPath(); c.roundRect(mx, my, mw, 11, 5.5); c.fill();
      const grad = c.createLinearGradient(mx, 0, mx + mw, 0);
      grad.addColorStop(0, '#63d6c4'); grad.addColorStop(0.55, '#f2cb68'); grad.addColorStop(1, '#e6634d');
      c.fillStyle = grad;
      c.beginPath(); c.roundRect(mx, my, Math.max(4, mw * state.aim.power), 11, 5.5); c.fill();
      c.textAlign = 'right';
      c.font = '700 11px system-ui, sans-serif';
      c.fillStyle = '#e9f4fa';
      c.fillText(`${state.aim.weightLabel}   ·   ${state.aim.weight}/5`, w - 24, my - 7);
    }

  }

  drawBanner(c, state, time) {
    if (!state.banner || state.bannerUntil <= time) return;
    const w = this.cw;
    const a = Math.min(1, (state.bannerUntil - time) * 2);
    c.save(); c.globalAlpha = a;
    c.font = '800 13px system-ui, sans-serif';
    c.textAlign = 'center';
    const tw = Math.min(this.sheetW - 20, c.measureText(state.banner).width + 22);
    const by = this.sheetTop + 26;
    c.fillStyle = 'rgba(8,22,34,0.90)';
    c.strokeStyle = 'rgba(232,177,60,0.72)';
    c.lineWidth = 1.4;
    c.beginPath(); c.roundRect((w - tw) / 2, by, tw, 32, 8); c.fill(); c.stroke();
    c.fillStyle = '#fff2cf';
    c.fillText(state.banner, w / 2, by + 21);
    c.restore();
  }

  drawScoreboard(c, x, y, w, h, state) {
    const teamW = 100;
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.strokeStyle = 'rgba(160,205,230,0.22)';
    c.lineWidth = 1;
    c.beginPath(); c.roundRect(x, y, w, h, 10); c.fill(); c.stroke();

    const drawTeam = (tx, team, score, isTurn, hasHammer) => {
      const t = TEAMS[team];
      c.fillStyle = isTurn ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.02)';
      c.beginPath(); c.roundRect(tx + 3, y + 4, teamW - 6, h - 8, 7); c.fill();
      if (isTurn) {
        c.strokeStyle = t.light; c.lineWidth = 1.6;
        c.beginPath(); c.roundRect(tx + 3, y + 4, teamW - 6, h - 8, 7); c.stroke();
      }
      c.fillStyle = t.accent;
      c.beginPath(); c.arc(tx + 16, y + 20, 6.5, 0, Math.PI * 2); c.fill();
      c.textAlign = 'left';
      c.fillStyle = '#f1f7fb';
      c.font = '800 10px system-ui, sans-serif';
      c.fillText(t.name, tx + 28, y + 23);
      c.font = '700 9px system-ui, sans-serif';
      c.fillStyle = hasHammer ? '#ffd270' : 'rgba(190,215,230,0.45)';
      c.fillText(hasHammer ? '◆ HAMMER' : '· STONE', tx + 28, y + 38);
      c.font = '800 28px system-ui, sans-serif';
      c.fillStyle = isTurn ? '#ffffff' : 'rgba(230,242,250,0.75)';
      c.textAlign = 'right';
      c.fillText(String(score), tx + teamW - 9, y + 43);
    };
    drawTeam(x + 4, 'red', state.scores.red, state.turn === 'red' && state.screen === 'play', state.hammer === 'red');
    drawTeam(x + w - teamW - 4, 'gold', state.scores.gold, state.turn === 'gold' && state.screen === 'play', state.hammer === 'gold');

    const midX = x + teamW + 6;
    const midW = w - 2 * teamW - 12;
    c.textAlign = 'center';
    c.fillStyle = '#a9cee1';
    c.font = '700 10px system-ui, sans-serif';
    c.fillText(`END ${Math.min(state.end, state.totalEnds)} / ${state.totalEnds}`, midX + midW / 2, y + 17);
    const cell = Math.min(22, (midW - 10) / state.totalEnds);
    const startX = midX + (midW - cell * state.totalEnds) / 2;
    for (let i = 0; i < state.totalEnds; i++) {
      const cx = startX + i * cell;
      const rec = state.endHistory[i];
      c.fillStyle = rec
        ? (rec.winner === 'red' ? TEAMS.red.accent : rec.winner === 'gold' ? TEAMS.gold.accent : 'rgba(255,255,255,0.08)')
        : 'rgba(255,255,255,0.05)';
      c.strokeStyle = (i === state.end - 1 && state.screen === 'play') ? '#ffffff' : 'rgba(255,255,255,0.14)';
      c.lineWidth = 1.2;
      c.beginPath(); c.roundRect(cx + 1, y + 23, cell - 2, 22, 3); c.fill(); c.stroke();
      if (rec) {
        c.fillStyle = '#fff'; c.font = '700 10px system-ui, sans-serif'; c.textAlign = 'center';
        c.fillText(rec.points ? String(rec.points) : '0', cx + cell / 2, y + 38);
      }
    }
    c.textAlign = 'center';
    c.font = '600 9px system-ui, sans-serif';
    c.fillStyle = 'rgba(210,230,242,0.65)';
    c.fillText(`STONE ${Math.min(state.shotInEnd, 16)} / 16`, midX + midW / 2, y + 57);
  }

  drawLeftPanel(g, state, sheetLeft) {
    const c = g;
    const pw = Math.min(246, Math.max(160, sheetLeft - 72));
    const px = 24;
    const py = this.sheetTop, ph = this.sheetH;
    this.panel(c, px, py, pw, ph);
    c.textAlign = 'left';
    c.fillStyle = '#8fd0e8'; c.font = '800 11px system-ui, sans-serif';
    c.fillText('HOUSE REPORT', px + 16, py + 26);
    c.strokeStyle = 'rgba(160,205,230,0.16)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(px + 14, py + 36); c.lineTo(px + pw - 14, py + 36); c.stroke();

    // Current shot stone / ranking in the house
    const inHouse = state.stones
      .filter(s => !s.removed && distToTee(s.x, s.y) <= HOUSE_R + STONE_R)
      .map(s => ({ s, d: distToTee(s.x, s.y) }))
      .sort((a, b) => a.d - b.d);
    c.font = '700 11px system-ui, sans-serif';
    c.fillStyle = 'rgba(195,220,235,0.65)';
    c.fillText('SHOT STONE', px + 16, py + 58);
    if (inHouse.length) {
      const top = inHouse[0];
      const t = TEAMS[top.s.team];
      c.fillStyle = t.accent;
      c.beginPath(); c.arc(px + 23, py + 78, 7, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#f3f9fd'; c.font = '800 15px system-ui, sans-serif';
      c.fillText(t.name, px + 37, py + 83);
      c.fillStyle = '#9fd0e6'; c.font = '600 11px system-ui, sans-serif';
      c.fillText(`${(top.d * 3.28084).toFixed(1)} ft from button`, px + 16, py + 104);
    } else {
      c.fillStyle = '#e7f2f8'; c.font = '700 14px system-ui, sans-serif';
      c.fillText('EMPTY HOUSE', px + 16, py + 80);
      c.fillStyle = 'rgba(160,195,214,0.6)'; c.font = '500 11px system-ui, sans-serif';
      c.fillText('Draw to the button to score', px + 16, py + 100);
    }

    c.strokeStyle = 'rgba(160,205,230,0.16)';
    c.beginPath(); c.moveTo(px + 14, py + 118); c.lineTo(px + pw - 14, py + 118); c.stroke();
    c.fillStyle = 'rgba(195,220,235,0.65)'; c.font = '700 11px system-ui, sans-serif';
    c.fillText('IN THE HOUSE', px + 16, py + 140);
    if (inHouse.length === 0) {
      c.fillStyle = 'rgba(180,205,220,0.45)'; c.font = '500 11px system-ui, sans-serif';
      c.fillText('No stones yet', px + 16, py + 161);
    } else {
      inHouse.slice(0, 6).forEach((r, i) => {
        const yy = py + 157 + i * 21;
        const t = TEAMS[r.s.team];
        c.fillStyle = t.accent;
        c.beginPath(); c.arc(px + 21, yy - 4, 4.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#e5f1f8'; c.font = '600 11px system-ui, sans-serif';
        c.fillText(`${i + 1}.  ${t.short}`, px + 32, yy);
        c.textAlign = 'right';
        c.fillStyle = 'rgba(180,208,224,0.7)';
        c.fillText(`${(r.d * 3.28084).toFixed(1)} ft`, px + pw - 16, yy);
        c.textAlign = 'left';
      });
    }

    const ly = py + ph - 122;
    c.strokeStyle = 'rgba(160,205,230,0.16)';
    c.beginPath(); c.moveTo(px + 14, ly - 12); c.lineTo(px + pw - 14, ly - 12); c.stroke();
    c.fillStyle = '#8fd0e8'; c.font = '800 11px system-ui, sans-serif';
    c.fillText('MATCH INFO', px + 16, ly + 8);
    const info = [
      `Format: 4 ends · 8 stones/team`,
      `Hammer: ${TEAMS[state.hammer].name}`,
      `Opponent: ${state.vsAI ? 'Solstice AI' : 'Pass & play'}`,
      `Sound: ${state.muted ? 'Muted (M)' : 'On (M)'}`,
    ];
    c.font = '500 11px system-ui, sans-serif';
    c.fillStyle = 'rgba(205,226,240,0.72)';
    info.forEach((line, i) => c.fillText(line, px + 16, ly + 31 + i * 20));
  }

  drawRightPanel(g, state, sheetRight) {
    const c = g;
    const pw = Math.min(246, Math.max(160, this.cw - sheetRight - 72));
    const px = this.cw - 24 - pw, py = this.sheetTop, ph = this.sheetH;
    this.panel(c, px, py, pw, ph);
    c.textAlign = 'left';
    c.fillStyle = '#8fd0e8'; c.font = '800 11px system-ui, sans-serif';
    c.fillText('DELIVERY CONSOLE', px + 16, py + 26);
    c.strokeStyle = 'rgba(160,205,230,0.16)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(px + 14, py + 36); c.lineTo(px + pw - 14, py + 36); c.stroke();

    const aim = state.aim || { weight: 3, spin: 0, power: 0.5, weightLabel: 'DRAW' };
    c.fillStyle = 'rgba(195,220,235,0.65)'; c.font = '700 11px system-ui, sans-serif';
    c.fillText('WEIGHT  (1–5 / ↑↓)', px + 16, py + 58);
    const barW = pw - 32;
    for (let w = 1; w <= 5; w++) {
      const yy = py + 70 + (w - 1) * 27;
      const active = aim.weight === w;
      c.fillStyle = active ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.035)';
      c.beginPath(); c.roundRect(px + 16, yy, barW, 21, 5); c.fill();
      c.fillStyle = active ? (w >= 4 ? '#e88465' : w === 3 ? '#efc862' : '#6fd6c4') : 'rgba(160,195,214,0.22)';
      c.beginPath(); c.roundRect(px + 16, yy, barW * (0.24 + w * 0.15), 21, 5); c.fill();
      c.textAlign = 'left';
      c.fillStyle = active ? '#0d1b26' : 'rgba(215,232,244,0.75)';
      c.font = '800 10px system-ui, sans-serif';
      c.fillText(`${w}  ${WEIGHTS[w].label}`, px + 24, yy + 14);
      c.textAlign = 'right';
      c.fillText(['', 'GUARD', 'DRAW', 'DRAW+', 'TAKEOUT', 'PEEL'][w], px + pw - 22, yy + 14);
      c.textAlign = 'left';
    }

    const sy = py + 226;
    c.strokeStyle = 'rgba(160,205,230,0.16)';
    c.beginPath(); c.moveTo(px + 14, sy - 8); c.lineTo(px + pw - 14, sy - 8); c.stroke();
    c.fillStyle = 'rgba(195,220,235,0.65)'; c.font = '700 11px system-ui, sans-serif';
    c.fillText('CURL / ROTATION  (Q / E)', px + 16, sy + 12);
    const dialX = px + pw / 2, dialY = sy + 55, dialR = 26;
    c.strokeStyle = 'rgba(180,215,232,0.28)'; c.lineWidth = 2;
    c.beginPath(); c.arc(dialX, dialY, dialR, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#e8b13c';
    const ang = -Math.PI / 2 + aim.spin * 1.15;
    c.beginPath(); c.arc(dialX + Math.cos(ang) * dialR, dialY + Math.sin(ang) * dialR, 5, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(dialX, dialY); c.lineTo(dialX + Math.cos(ang) * (dialR - 7), dialY + Math.sin(ang) * (dialR - 7)); c.stroke();
    c.textAlign = 'center';
    c.fillStyle = '#e5f1f8'; c.font = '700 11px system-ui, sans-serif';
    const spinLabel = aim.spin > 0.12 ? `CCW  +${Math.round(aim.spin * 100)}%` : aim.spin < -0.12 ? `CW  ${Math.round(aim.spin * 100)}%` : 'STRAIGHT';
    c.fillText(spinLabel, dialX, sy + 102);
    c.textAlign = 'left';

    const cy = py + ph - 102;
    c.strokeStyle = 'rgba(160,205,230,0.16)';
    c.beginPath(); c.moveTo(px + 14, cy - 12); c.lineTo(px + pw - 14, cy - 12); c.stroke();
    c.fillStyle = '#8fd0e8'; c.font = '800 11px system-ui, sans-serif';
    c.fillText('ICE NOTES', px + 16, cy + 8);
    c.font = '500 11px system-ui, sans-serif';
    c.fillStyle = 'rgba(205,226,240,0.72)';
    [
      'Pebbled ice · -5°C',
      'Sweeping reduces drag',
      'and straightens the curl',
      'Hit the button to score',
    ].forEach((line, i) => c.fillText(line, px + 16, cy + 30 + i * 18));
  }

  panel(c, x, y, w, h) {
    c.fillStyle = 'rgba(11,28,41,0.78)';
    c.strokeStyle = 'rgba(140,200,230,0.18)';
    c.lineWidth = 1;
    c.beginPath(); c.roundRect(x, y, w, h, 12); c.fill(); c.stroke();
  }

  controlHint(state) {
    if (state.screen === 'title') return 'Press ENTER or click START MATCH to begin';
    if (state.screen === 'gameover') return 'Press ENTER or click PLAY AGAIN for a rematch';
    if (state.mode === 'aim') return state.vsAI && state.turn === 'gold'
      ? 'Solstice AI is reading the house and selecting a shot…'
      : `Your shot: mouse or ←/→ aim · Q/E spin · 1–5 weight · SPACE to deliver`;
    if (state.mode === 'sweep') return `Hold SPACE or drag on the ice to sweep · sweeping carries the stone further and straighter`;
    return 'Stones are settling…';
  }

  drawOverlay(c, state) {
    const w = this.cw, h = this.ch;
    c.fillStyle = 'rgba(4,12,20,0.80)';
    c.fillRect(0, 0, w, h);
    const pw = Math.min(680, w - 40), ph = state.screen === 'title' ? 444 : 330;
    const px = (w - pw) / 2, py = (h - ph) / 2;
    c.fillStyle = '#101f2d';
    c.strokeStyle = 'rgba(140,200,230,0.38)';
    c.lineWidth = 1.5;
    c.beginPath(); c.roundRect(px, py, pw, ph, 16); c.fill(); c.stroke();
    c.textAlign = 'center';

    if (state.screen === 'title') {
      c.fillStyle = '#8fd0e8'; c.font = '700 11px system-ui, sans-serif';
      c.fillText('AN ORIGINAL ICE CURLING GAME', w / 2, py + 46);
      c.fillStyle = '#f5fbff'; c.font = '800 44px system-ui, sans-serif';
      c.fillText('FROSTLINE CURLING', w / 2, py + 98);
      c.fillStyle = '#e8b13c'; c.font = '600 14px system-ui, sans-serif';
      c.fillText('Cinder  vs  Solstice  ·  Four ends  ·  Hammer & last-stone advantage', w / 2, py + 128);

      c.textAlign = 'left';
      c.font = '500 13px system-ui, sans-serif';
      c.fillStyle = 'rgba(222,238,248,0.90)';
      [
        'AIM       Move the mouse over the ice, or use ← / → (hold Shift for fine aim)',
        'SPIN      Q / E or scroll wheel sets clockwise / counter-clockwise curl',
        'WEIGHT    1–5 or ↑ / ↓ selects the delivery weight; SPACE releases the stone',
        'SWEEP     Hold SPACE or drag on the ice while the stone slides to carry it further',
        'SCORING   Only stones in the house count — every stone of the closest team scores',
      ].forEach((l, i) => c.fillText(l, px + 42, py + 174 + i * 27));

      c.textAlign = 'center';
      const bw = 250, bh = 48;
      c.fillStyle = '#e8b13c';
      c.beginPath(); c.roundRect(w / 2 - bw / 2, py + ph - 78, bw, bh, 10); c.fill();
      c.fillStyle = '#0d1b26'; c.font = '800 16px system-ui, sans-serif';
      c.fillText('START MATCH   ↵', w / 2, py + ph - 47);
      c.fillStyle = 'rgba(190,215,230,0.60)'; c.font = '600 11px system-ui, sans-serif';
      c.fillText('Play vs AI or pass-and-play · toggle mode on this card', w / 2, py + ph - 12);

      const mx = px + pw - 232, my = py + 14;
      c.fillStyle = 'rgba(255,255,255,0.09)';
      c.beginPath(); c.roundRect(mx, my, 214, 26, 6); c.fill();
      c.fillStyle = '#dfeef7'; c.font = '700 11px system-ui, sans-serif';
      c.fillText(state.vsAI ? 'MODE: VS AI  (click to change)' : 'MODE: 2 PLAYERS  (click to change)', mx + 107, my + 17);
      this.modeBox = { x: mx, y: my, w: 214, h: 26 };
      this.startBox = { x: w / 2 - bw / 2, y: py + ph - 78, w: bw, h: bh };
    } else {
      const win = state.winner;
      c.fillStyle = '#8fd0e8'; c.font = '700 12px system-ui, sans-serif';
      c.fillText('FINAL RESULT', w / 2, py + 48);
      c.fillStyle = win === 'red' ? TEAMS.red.light : TEAMS.gold.light;
      c.font = '800 38px system-ui, sans-serif';
      c.fillText(win === 'draw' ? 'A DRAW ON THE ICE' : `${TEAMS[win].name} WINS THE MATCH`, w / 2, py + 100);
      c.fillStyle = '#f3f9fd'; c.font = '700 26px system-ui, sans-serif';
      c.fillText(`${state.scores.red}  —  ${state.scores.gold}`, w / 2, py + 145);
      c.fillStyle = 'rgba(210,232,245,0.78)'; c.font = '600 13px system-ui, sans-serif';
      c.fillText(`Ends: ${state.endHistory.map((e, i) => `E${i + 1}:${e.winner ? TEAMS[e.winner].name[0] + e.points : '0'}`).join('   ')}`, w / 2, py + 182);
      c.fillStyle = '#e8b13c';
      c.beginPath(); c.roundRect(w / 2 - 132, py + ph - 82, 264, 48, 10); c.fill();
      c.fillStyle = '#0d1b26'; c.font = '800 16px system-ui, sans-serif';
      c.fillText('PLAY AGAIN   ↵', w / 2, py + ph - 51);
      this.startBox = { x: w / 2 - 132, y: py + ph - 82, w: 264, h: 48 };
    }
  }
}

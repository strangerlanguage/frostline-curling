// Frostline Curling — match state machine, input handling and animation loop.

import {
  DELIVERY_Y, HOG_LINE, FAR_HOG_LINE, TEE_LINE, SHEET_END, SHEET_HALF_W,
  STONE_R, TEAMS, WEIGHTS, speedForWeight,
  makeStone, stepPhysics, scoreEnd, distToTee,
} from './physics.js';
import { Renderer } from './render.js';
import { SoundKit } from './audio.js';
import { planAIShot, shouldAISweep } from './ai.js';

const TOTAL_ENDS = 4;
const STONES_PER_TEAM = 8;
const FIXED_DT = 1 / 120;

export class Game {
  constructor(canvas) {
    this.renderer = new Renderer(canvas);
    this.sound = new SoundKit();
    this.canvas = canvas;
    this.vsAI = true;
    this.time = 0;
    this.accumulator = 0;
    this.lastFrame = 0;
    this.keys = new Set();
    this.pointer = { x: 0, y: 0, down: false, worldX: 0, worldY: 0 };
    this.sweepActive = false;
    this.aiSweep = false;
    this.aiPlan = null;
    this.aiThinkUntil = 0;
    this.nextId = 1;
    this.clackCount = 0;
    this.modeBox = null;
    this.startBox = null;

    this.resetMatch(false);
    this.screen = 'title';
    this.seedDemoStones();
    this.bindEvents();
    window.addEventListener('resize', () => this.renderer.resize());
    this.renderer.resize();
    this.parseShotQuery();
    requestAnimationFrame(t => this.frame(t));
  }

  resetMatch(titleDemo = false) {
    this.scores = { red: 0, gold: 0 };
    this.end = 1;
    this.endHistory = [];
    this.hammer = 'gold';
    this.turn = 'red';
    this.shotInEnd = 1;
    this.stones = [];
    this.nextId = 1;
    this.mode = 'aim';
    this.modeName = 'Delivery';
    this.activeStoneId = null;
    this.aiPlan = null;
    this.selectedId = null;
    this.banner = '';
    this.bannerUntil = 0;
    this.aim = this.defaultAim(3);
  }

  defaultAim(weight) {
    return {
      angle: 0, power: 0.55, weight, spin: 0,
      speed: speedForWeight(weight), weightLabel: WEIGHTS[weight].label,
    };
  }

  /** A plausible mid-end position shown behind the title card and used for screenshots. */
  seedDemoStones() {
    this.stones = [];
    this.nextId = 1;
    const demo = [
      ['gold', -0.22, TEE_LINE + 0.08, 0.30],
      ['gold', 0.62, TEE_LINE + 0.66, -0.35],
      ['red', 0.16, TEE_LINE + 0.74, 0.40],
      ['red', -0.78, TEE_LINE - 0.52, -0.25],
      ['gold', 0.08, TEE_LINE - 2.05, 0.10],
      ['red', -1.16, TEE_LINE + 0.82, 0.30],
    ];
    for (const [team, x, y, spin] of demo) {
      const s = makeStone(this.nextId++, team, x, y, 0, 0, spin);
      s.active = false;
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const yy = DELIVERY_Y + (y - DELIVERY_Y) * t;
        const bend = spin * 1.05 * (1 - t) * t * 2.4;
        const xx = x + bend + (1 - t) * 0.12;
        s.trail.push({ x: xx, y: yy, sweep: t > 0.30 && t < 0.85 ? 0.78 : 0 });
      }
      this.stones.push(s);
    }
    this.scores = { red: 1, gold: 2 };
    this.end = 3;
    this.shotInEnd = 11;
    this.hammer = 'gold';
    this.turn = 'red';
    this.endHistory = [{ winner: 'red', points: 1 }, { winner: 'gold', points: 2 }];
    this.modeName = 'Delivery';
    this.aim = { angle: -0.03, power: 0.52, weight: 2, spin: 0.24, speed: speedForWeight(2), weightLabel: 'DRAW' };
    this.mode = 'aim';
  }

  /** Deterministic shots for real screenshots (rendered by the actual game loop). */
  parseShotQuery() {
    const q = new URLSearchParams(location.search);
    if (q.get('mute') === '1') this.sound.setMuted(true);
    const shot = q.get('shot');
    if (!shot) return;
    if (shot === 'start') {
      this.screen = 'title';
    } else if (shot === 'play') {
      this.screen = 'play';
      this.seedDemoStones();
      this.aim = { angle: -0.032, power: 0.55, weight: 2, spin: -0.32, speed: speedForWeight(2), weightLabel: 'DRAW' };
      this.mode = 'aim';
      this.banner = 'END 3 · CINDER TO DELIVER';
      this.bannerUntil = this.time + 99;
    } else if (shot === 'sweep') {
      this.screen = 'play';
      this.seedDemoStones();
      const s = makeStone(this.nextId++, 'red', -0.06, FAR_HOG_LINE + 0.75, 0.03, 1.42, -0.55);
      s.active = true;
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        s.trail.push({
          x: -0.06 - 0.10 * t,
          y: DELIVERY_Y + (FAR_HOG_LINE + 0.75 - DELIVERY_Y) * t,
          sweep: t > 0.45 ? 0.95 : 0,
        });
      }
      this.stones.push(s);
      this.activeStoneId = s.id;
      this.selectedId = s.id;
      this.mode = 'sweep';
      this.modeName = 'Sweeping';
      this.sweepActive = true;
      this.banner = 'CINDER SWEEPS THE LINE';
      this.bannerUntil = this.time + 99;
    } else if (shot === 'end') {
      this.screen = 'gameover';
      this.seedDemoStones();
      this.scores = { red: 5, gold: 7 };
      this.end = 4;
      this.endHistory = [
        { winner: 'red', points: 1 }, { winner: 'gold', points: 2 },
        { winner: 'red', points: 3 }, { winner: 'gold', points: 1 },
      ];
      this.winner = 'gold';
      this.mode = 'idle';
      this.modeName = 'Final';
      this.banner = '';
      this.bannerUntil = 0;
    }
  }

  bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointermove', e => {
      const r = c.getBoundingClientRect();
      this.pointer.x = e.clientX - r.left;
      this.pointer.y = e.clientY - r.top;
      [this.pointer.worldX, this.pointer.worldY] = this.renderer.toWorld(this.pointer.x, this.pointer.y);
      if (this.pointer.down && this.mode === 'aim' && this.screen === 'play' && !this.isAITurn()) {
        this.aimFromPointer();
      }
    });
    c.addEventListener('pointerdown', e => {
      this.sound.ensure();
      const r = c.getBoundingClientRect();
      this.pointer.x = e.clientX - r.left;
      this.pointer.y = e.clientY - r.top;
      [this.pointer.worldX, this.pointer.worldY] = this.renderer.toWorld(this.pointer.x, this.pointer.y);
      this.pointer.down = true;
      if (this.screen === 'title' || this.screen === 'gameover') {
        if (this.modeBox && this.hit(this.modeBox)) { this.vsAI = !this.vsAI; this.sound.tick(); return; }
        if (this.startBox && this.hit(this.startBox)) this.startMatch();
        return;
      }
      if (this.mode === 'aim' && !this.isAITurn()) {
        this.aimFromPointer();
        if (this.pointer.worldY > HOG_LINE + 1.5) this.deliver();
      } else if (this.mode === 'sweep' && !this.isAITurn()) {
        this.sweepActive = true;
      }
    });
    window.addEventListener('pointerup', () => {
      this.pointer.down = false;
      if (this.mode === 'sweep' && !this.isAITurn()) this.sweepActive = false;
    });
    c.addEventListener('wheel', e => {
      if (this.screen !== 'play' || this.mode !== 'aim' || this.isAITurn()) return;
      e.preventDefault();
      this.setSpin(this.aim.spin - Math.sign(e.deltaY) * 0.12);
      this.sound.tick();
    }, { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());

    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if ([' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
      this.keys.add(k);
      if (k === 'm') {
        this.sound.setMuted(!this.sound.muted);
        this.muted = this.sound.muted;
        this.notify(this.sound.muted ? 'SOUND OFF' : 'SOUND ON', 1.2);
      }
      if (this.screen !== 'play') {
        if (k === 'enter' || k === ' ') this.startMatch();
        return;
      }
      if (this.isAITurn()) return;
      if (this.mode === 'aim') {
        if (k === 'q') this.setSpin(this.aim.spin + 0.15);
        if (k === 'e') this.setSpin(this.aim.spin - 0.15);
        if (k === 'a') this.setSpin(0);
        if (k >= '1' && k <= '5') this.setWeight(Number(k));
        if (k === 'arrowup') this.setWeight(this.aim.weight + 1);
        if (k === 'arrowdown') this.setWeight(this.aim.weight - 1);
        if (k === 'r') { this.setSpin(0); this.aim.angle = 0; this.sound.tick(); }
        if (k === ' ' || k === 'enter') this.deliver();
      } else if (this.mode === 'sweep') {
        if (k === ' ') this.sweepActive = true;
      }
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === ' ' && this.mode === 'sweep' && !this.isAITurn()) this.sweepActive = false;
    });
  }

  hit(box) {
    return this.pointer.x >= box.x && this.pointer.x <= box.x + box.w &&
           this.pointer.y >= box.y && this.pointer.y <= box.y + box.h;
  }

  startMatch() {
    this.sound.ensure();
    this.resetMatch(false);
    this.screen = 'play';
    this.winner = null;
    this.notify('END 1  ·  CINDER TO DELIVER', 2.2);
    this.sound.score(1, true);
  }

  isAITurn() { return this.vsAI && this.turn === 'gold'; }

  setSpin(v) {
    this.aim.spin = Math.max(-1, Math.min(1, Math.round(v * 100) / 100));
  }

  setWeight(w) {
    w = Math.max(1, Math.min(5, Math.round(w)));
    this.aim.weight = w;
    this.aim.power = 0.22 + (w - 1) * 0.18;
    this.aim.weightLabel = WEIGHTS[w].label;
    this.aim.speed = speedForWeight(w);
    this.sound.tick();
  }

  aimFromPointer() {
    const wx = this.pointer.worldX;
    const wy = this.pointer.worldY;
    const dy = Math.max(0.8, wy - DELIVERY_Y);
    this.aim.angle = Math.max(-0.26, Math.min(0.26, Math.atan2(wx, dy)));
    if (this.pointer.down && wy < HOG_LINE + 2.2) {
      this.aim.power = Math.max(0.2, Math.min(1, (wy - DELIVERY_Y + 0.5) / 3.0));
      this.aim.speed = 1.12 + this.aim.power * 1.28;
      const w = Math.max(1, Math.min(5, Math.round((this.aim.speed - 1.08) / 0.285) + 1));
      this.aim.weight = w;
      this.aim.weightLabel = WEIGHTS[w].label;
    }
  }

  prepareAim() {
    this.mode = 'aim';
    this.modeName = 'Delivery';
    this.activeStoneId = null;
    this.setWeight(2);
    this.aim.angle = (Math.random() - 0.5) * 0.02;
    if (this.isAITurn()) {
      this.aiPlan = planAIShot(this.stones, this.turn, this.end, this.shotInEnd);
      this.aim.angle = this.aiPlan.angle;
      this.aim.speed = this.aiPlan.speed;
      this.aim.spin = this.aiPlan.spin;
      this.aim.weight = this.aiPlan.weight || 2;
      this.aim.power = 0.22 + (this.aim.weight - 1) * 0.18;
      this.aim.weightLabel = WEIGHTS[this.aim.weight].label;
      this.aiThinkUntil = this.time + 0.85;
    }
  }

  deliver() {
    if (this.mode !== 'aim') return;
    const team = this.turn;
    const st = makeStone(this.nextId++, team, 0, DELIVERY_Y,
      Math.sin(this.aim.angle) * this.aim.speed,
      Math.cos(this.aim.angle) * this.aim.speed,
      this.aim.spin);
    this.stones.push(st);
    this.activeStoneId = st.id;
    this.selectedId = st.id;
    this.mode = 'sweep';
    this.modeName = 'Sweeping';
    this.sweepActive = false;
    this.aiSweep = this.isAITurn();
    this.sound.release();
    this.notify(`${TEAMS[team].name} DELIVERS`, 1.1);
  }

  notify(text, secs = 1.8) {
    this.banner = text;
    this.bannerUntil = this.time + secs;
  }

  step(dt) {
    this.time += dt;
    if (this.screen !== 'play') {
      if (this.screen === 'title' && this.mode === 'aim') {
        this.aim.angle = Math.sin(this.time * 0.5) * 0.04;
      }
      return;
    }

    if (this.isAITurn() && this.mode === 'aim' && this.time >= this.aiThinkUntil) {
      this.deliver();
    }

    if (this.mode === 'aim' && !this.isAITurn()) {
      const fine = this.keys.has('shift') ? 0.25 : 1;
      if (this.keys.has('arrowleft')) this.aim.angle = Math.max(-0.26, this.aim.angle - 0.20 * dt * fine);
      if (this.keys.has('arrowright')) this.aim.angle = Math.min(0.26, this.aim.angle + 0.20 * dt * fine);
    }

    let sweep = 0;
    if (this.mode === 'sweep') {
      if (!this.isAITurn()) {
        const inZone = this.stones.some(s => s.id === this.activeStoneId && s.active && s.y > FAR_HOG_LINE - 1.5);
        const holding = this.pointer.down || this.keys.has(' ');
        this.sweepActive = holding && inZone;
        sweep = this.sweepActive ? 1 : 0;
      } else {
        const st = this.stones.find(s => s.id === this.activeStoneId);
        this.sweepActive = !!(st && this.aiSweep && shouldAISweep(st, this.aim.weight));
        sweep = this.sweepActive ? 0.85 : 0;
      }
    }

    const live = this.stones.filter(s => !s.removed);
    stepPhysics(live, dt, sweep);

    for (const s of live) {
      const sp = Math.hypot(s.vx, s.vy);
      if (s._prevSpeed - sp > 0.22) {
    this.sound.clack(Math.min(1, (s._prevSpeed - sp) / 1.4));
    this.clackCount++;
  }
      s._prevSpeed = sp;
    }

    const lead = this.stones.find(s => s.id === this.activeStoneId);
    this.sound.loopLevels(lead && lead.active ? Math.hypot(lead.vx, lead.vy) : 0, sweep);

    const anyMoving = live.some(s => s.active);
    if (!anyMoving && this.mode === 'sweep') {
      this.sound.loopLevels(0, 0);
      this.finishShot();
    }
  }

  finishShot() {
    this.selectedId = null;
    this.shotInEnd++;
    if (this.shotInEnd > STONES_PER_TEAM * 2) {
      this.finishEnd();
      return;
    }
    this.turn = this.turn === 'red' ? 'gold' : 'red';
    this.prepareAim();
    if (this.isAITurn()) this.notify('SOLSTICE IS THINKING…', 1.1);
    else this.notify(`${TEAMS[this.turn].name.toUpperCase()} TO DELIVER`, 1.4);
  }

  finishEnd() {
    const res = scoreEnd(this.stones);
    if (res.winner) {
      this.scores[res.winner] += res.points;
      this.notify(`${TEAMS[res.winner].name} SCORES ${res.points}`, 2.6);
    } else {
      this.notify('BLANK END — NO POINTS', 2.6);
    }
    this.endHistory.push({ winner: res.winner, points: res.points, end: this.end });
    this.sound.score(res.points, !!res.winner);

    if (this.end >= TOTAL_ENDS && this.scores.red !== this.scores.gold) {
      this.winner = this.scores.red > this.scores.gold ? 'red' : 'gold';
      this.screen = 'gameover';
      this.mode = 'idle';
      this.modeName = 'Final';
      return;
    }
    if (this.end >= TOTAL_ENDS) this.notify('TIED AFTER 4 ENDS — EXTRA END!', 2.6);
    this.end++;
    this.shotInEnd = 1;
    this.hammer = res.winner
      ? (res.winner === 'red' ? 'gold' : 'red')
      : (this.hammer === 'red' ? 'gold' : 'red');
    this.turn = this.hammer === 'red' ? 'gold' : 'red';
    this.stones = [];
    this.prepareAim();
  }

  frame(t) {
    if (!this.lastFrame) this.lastFrame = t;
    const elapsed = Math.min(0.05, (t - this.lastFrame) / 1000);
    this.lastFrame = t;
    this.accumulator += elapsed;
    while (this.accumulator >= FIXED_DT) {
      this.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
    this.renderer.render({
      stones: this.stones,
      mode: this.mode,
      modeName: this.modeName,
      aim: this.aim,
      activeStoneId: this.activeStoneId,
      selectedId: this.selectedId,
      sweepActive: this.sweepActive,
      turn: this.turn,
      hammer: this.hammer,
      end: this.end,
      totalEnds: TOTAL_ENDS,
      shotInEnd: this.shotInEnd,
      scores: this.scores,
      endHistory: this.endHistory,
      banner: this.banner,
      bannerUntil: this.bannerUntil,
      screen: this.screen,
      vsAI: this.vsAI,
      winner: this.winner,
      muted: this.sound.muted,
      time: this.time,
    }, this.time);
    this.modeBox = this.renderer.modeBox;
    this.startBox = this.renderer.startBox;
    requestAnimationFrame(nt => this.frame(nt));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__curling = new Game(document.getElementById('game'));
});

// AI skip and shot planner: reads the house, evaluates candidate deliveries, and sweeps intelligently.

import {
  HOUSE_R, STONE_R, TEE_LINE, FAR_HOG_LINE, SHEET_END, SHEET_HALF_W,
  FRICTION, GRAVITY, CURL_ACCEL, SWEEP_REDUCTION, CURL_SWEEP_REDUCTION, RESTITUTION, STONE_MASS,
  DELIVERY_Y, WEIGHTS, speedForWeight, distToTee, predictPath, scoreEnd,
} from './physics.js';

/** Choose a delivery (angle, speed, spin) for the AI team. */
export function planAIShot(stones, team, end, shotInEnd) {
  const theirs = stones.filter(s => !s.removed && s.team !== team);
  const inHouseTheirs = theirs.filter(s => distToTee(s.x, s.y) < HOUSE_R + 0.35);
  const current = scoreEnd(stones);
  const weAreHammer = (end % 2 === 1) ? team === 'gold' : team === 'red';

  const candidates = [];
  const add = (label, targetX, targetY, weight, spin) => {
    candidates.push({ label, targetX, targetY, weight, spin });
  };

  const buttonBusy = stones.some(s => !s.removed && distToTee(s.x, s.y) < 0.42);
  add('draw-button', buttonBusy ? (Math.random() > 0.5 ? 0.62 : -0.62) : 0.05,
    TEE_LINE - 0.08, 2, (Math.random() - 0.5) * 0.45);
  add('draw-fourfoot', 0.92, TEE_LINE + 0.62, 2, 0.55);
  add('draw-backfour', -0.88, TEE_LINE + 0.80, 2, -0.55);
  add('draw-open', -0.45, TEE_LINE - 0.95, 2, 0.30);

  const threats = [...inHouseTheirs].sort((a, b) => distToTee(a.x, a.y) - distToTee(b.x, b.y));
  for (const t of threats.slice(0, 2)) {
    add('takeout', t.x, t.y, 5, (Math.random() - 0.5) * 0.18);
    add('peel', t.x - Math.sign(t.x || 1) * 0.26, t.y + 0.20, 4, 0.20);
  }
  if (weAreHammer && inHouseTheirs.length && current.winner !== team) {
    add('guard', 0.12, TEE_LINE - 2.15, 1, 0.10);
  }
  if (weAreHammer && current.winner === team && shotInEnd >= 15) {
    add('blank-safe', 1.25, TEE_LINE - 1.25, 2, -0.25);
  }

  let best = null;
  for (const cand of candidates) {
    const delivery = solveDelivery(cand.targetX, cand.targetY, speedForWeight(cand.weight), cand.spin);
    if (!delivery) continue;
    const simulated = simulateShot(stones, team, delivery.speed, delivery.angle, delivery.spin);
    const value = evaluatePosition(simulated, team, weAreHammer, shotInEnd)
      + (Math.random() - 0.5) * 0.55;
    if (!best || value > best.value) best = { ...delivery, value, label: cand.label, weight: cand.weight };
  }
  return best || { speed: speedForWeight(2), angle: 0, spin: 0, weight: 2, label: 'draw' };
}

/** Search launch angle and weight for a trajectory ending nearest the target. */
function solveDelivery(tx, ty, baseSpeed, spin) {
  let best = null;
  for (const speed of [baseSpeed * 0.96, baseSpeed, baseSpeed * 1.04]) {
    for (let i = -16; i <= 16; i++) {
      const angle = i * 0.011;
      const path = predictPath(0, DELIVERY_Y, speed, angle, spin);
      if (!path.length) continue;
      const last = path[path.length - 1];
      const err = Math.hypot(last.x - tx, last.y - ty);
      if (!best || err < best.err) best = { angle, speed, spin, err };
    }
  }
  return best;
}

function simulateShot(stones, team, speed, angle, spin) {
  const sim = stones.filter(s => !s.removed).map(s => ({
    x: s.x, y: s.y, vx: 0, vy: 0, spin: 0, team: s.team, active: false,
  }));
  sim.push({
    x: 0, y: DELIVERY_Y, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed,
    spin, team, active: true,
  });
  const dt = 0.02;
  for (let step = 0; step < 1100; step++) {
    let moving = false;
    for (const s of sim) {
      if (!s.active) continue;
      const sp = Math.hypot(s.vx, s.vy);
      if (sp < 0.022) { s.active = false; continue; }
      moving = true;
      const ux = s.vx / sp, uy = s.vy / sp;
      const decel = FRICTION * GRAVITY;
      const curl = CURL_ACCEL * s.spin * Math.min(1, 1.05 / Math.max(sp, 0.25));
      s.vx += (-ux * decel - uy * curl) * dt;
      s.vy += (-uy * decel + ux * curl) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    }
    if (!moving) break;
    const minD = STONE_R * 2;
    for (let i = 0; i < sim.length; i++) for (let j = i + 1; j < sim.length; j++) {
      const a = sim[i], b = sim[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= minD || d < 1e-5) continue;
      const nx = dx / d, ny = dy / d, ov = (minD - d) * 0.5 + 0.0003;
      a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
      const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (vn < 0) {
        const imp = -(1 + RESTITUTION) * vn * STONE_MASS * 0.5;
        a.vx -= (imp / STONE_MASS) * nx; a.vy -= (imp / STONE_MASS) * ny;
        b.vx += (imp / STONE_MASS) * nx; b.vy += (imp / STONE_MASS) * ny;
      }
    }
  }
  return sim;
}

function evaluatePosition(sim, team, weAreHammer, shotInEnd) {
  const end = scoreEnd(sim.map((s, i) => ({ ...s, id: i, removed: false })));
  let value = 0;
  if (end.winner === team) value += end.points * 3.2;
  if (end.winner && end.winner !== team) value -= end.points * 3.5;
  for (const s of sim) {
    const d = distToTee(s.x, s.y);
    if (d > HOUSE_R + 0.25) continue;
    const w = 1 - d / (HOUSE_R + 0.25);
    value += (s.team === team ? 1 : -1) * (0.65 + w * 1.55);
  }
  if (shotInEnd > 12 && weAreHammer && end.winner === team) value += 1.4;
  return value;
}

export function shouldAISweep(st, weight) {
  if (!st.active) return false;
  if (weight >= 4) return false;
  const yToTee = TEE_LINE - st.y;
  return yToTee > 0.0 && yToTee < 3.4 && Math.abs(st.x) < 1.25;
}

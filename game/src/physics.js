// Frostline Curling — physics and scoring.
// World coordinates in metres: x across the sheet (-SHEET_HALF_W .. +SHEET_HALF_W),
// y down the sheet from the delivery zone (y ~ 0) toward the house (y = TEE_LINE).
// The sheet is compactly scaled for a readable top-down broadcast view while keeping
// real curling proportions (house diameter = 80% of sheet width, stone = 29 cm).

export const SHEET_HALF_W = 2.30;
export const DELIVERY_Y = 0.35;
export const HOG_LINE = 0.92;
export const FAR_HOG_LINE = 8.45;
export const TEE_LINE = 10.55;
export const BACK_LINE = 12.05;
export const SHEET_END = 12.42;
export const HOUSE_R = 1.83;
export const STONE_R = 0.145;
export const STONE_MASS = 19.0;

export const FRICTION = 0.0118;       // coefficient of kinetic friction on pebbled ice
export const GRAVITY = 9.81;
export const CURL_ACCEL = 0.0145;     // lateral acceleration at full rotation
export const SWEEP_REDUCTION = 0.30;  // friction removed by vigorous sweeping
export const CURL_SWEEP_REDUCTION = 0.55;
export const RESTITUTION = 0.86;

export const TEAMS = {
  red:  { name: 'CINDER',   short: 'CIN', accent: '#e2553f', light: '#ff8a6b', dark: '#8f241c', trim: '#ffd2a8' },
  gold: { name: 'SOLSTICE', short: 'SOL', accent: '#e8b13c', light: '#ffd876', dark: '#8e6215', trim: '#fff0ba' },
};

export const WEIGHTS = [
  null,
  { label: 'GUARD',   speed: 1.28 },
  { label: 'DRAW',    speed: 1.50 },
  { label: 'DRAW +',  speed: 1.56 },
  { label: 'TAKEOUT', speed: 1.95 },
  { label: 'PEEL',    speed: 2.30 },
];

export function speedForWeight(weight) {
  const w = Math.max(1, Math.min(5, Math.round(weight)));
  return WEIGHTS[w].speed;
}

export function makeStone(id, team, x, y, vx, vy, spin) {
  return {
    id, team, x, y, vx, vy, spin,
    angle: Math.random() * Math.PI * 2,
    active: true, removed: false,
    trail: [{ x, y, sweep: 0 }],
    _prevSpeed: 0,
  };
}

export function distToTee(x, y) {
  return Math.hypot(x, y - TEE_LINE);
}

/** Integrate physics for all stones over dt seconds, including elastic stone collisions. */
export function stepPhysics(stones, dt, sweepStrength) {
  for (const s of stones) {
    if (!s.active || s.removed) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 0.002) {
      s.vx = 0; s.vy = 0; s.active = false;
      continue;
    }
    const sweep = sweepStrength > 0 && s.y > FAR_HOG_LINE - 1.5 && s.y < BACK_LINE + 0.3
      ? sweepStrength : 0;
    const mu = FRICTION * (1 - SWEEP_REDUCTION * sweep);
    const decel = mu * GRAVITY;
    const ux = s.vx / speed, uy = s.vy / speed;
    const curl = CURL_ACCEL * s.spin * (1 - CURL_SWEEP_REDUCTION * sweep)
      * Math.min(1, 1.05 / Math.max(speed, 0.25));
    let nvx = s.vx - ux * decel * dt - uy * curl * dt;
    let nvy = s.vy - uy * decel * dt + ux * curl * dt;
    if (Math.hypot(nvx, nvy) < 0.022) {
      s.vx = 0; s.vy = 0; s.active = false;
    } else {
      s.vx = nvx; s.vy = nvy;
    }
    s.angle += (s.spin * 2.2 + speed * 1.4) * dt;
    const last = s.trail[s.trail.length - 1];
    if (!last || Math.hypot(s.x - last.x, s.y - last.y) > 0.075) {
      s.trail.push({ x: s.x, y: s.y, sweep });
      if (s.trail.length > 500) s.trail.shift();
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;

    // Sideboards and back line: soft rebound so shots stay on the sheet.
    if (s.x < -SHEET_HALF_W + STONE_R) {
      s.x = -SHEET_HALF_W + STONE_R;
      s.vx = Math.abs(s.vx) * 0.35;
    } else if (s.x > SHEET_HALF_W - STONE_R) {
      s.x = SHEET_HALF_W - STONE_R;
      s.vx = -Math.abs(s.vx) * 0.35;
    }
    if (s.y > SHEET_END - STONE_R) {
      s.y = SHEET_END - STONE_R;
      s.vy = -Math.abs(s.vy) * 0.20;
      s.vx *= 0.55;
    }
    if (s.y < DELIVERY_Y - 0.8) {
      s.y = DELIVERY_Y - 0.8;
      s.vy = Math.abs(s.vy) * 0.15;
    }
  }

  // Elastic circle-circle collisions, 3 solver passes for piles in the house.
  const minDist = STONE_R * 2;
  for (let pass = 0; pass < 3; pass++) {
    let hit = false;
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (!a.active && Math.hypot(a.vx, a.vy) < 0.01) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (!b.active && Math.hypot(b.vx, b.vy) < 0.01) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        if (d < 1e-5) { dx = 0.0004; dy = 0.0004; d = Math.hypot(dx, dy); }
        const nx = dx / d, ny = dy / d;
        const overlap = (minDist - d) * 0.5 + 0.0003;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn > 0) continue;
        const imp = -(1 + RESTITUTION) * vn * STONE_MASS * 0.5;
        a.vx -= (imp / STONE_MASS) * nx;
        a.vy -= (imp / STONE_MASS) * ny;
        b.vx += (imp / STONE_MASS) * nx;
        b.vy += (imp / STONE_MASS) * ny;
        a.spin *= 0.65;
        b.spin = b.spin * 0.55 + a.spin * 0.2;
        hit = true;
      }
    }
    if (!hit) break;
  }
}

/** Predict a trajectory (no collisions) for the aiming guide. */
export function predictPath(x0, y0, speed, angle, spin) {
  const pts = [];
  let x = x0, y = y0;
  let vx = Math.sin(angle) * speed;
  let vy = Math.cos(angle) * speed;
  const dt = 0.03;
  for (let i = 0; i < 1400; i++) {
    const s = Math.hypot(vx, vy);
    if (s < 0.025) break;
    const ux = vx / s, uy = vy / s;
    const decel = FRICTION * GRAVITY;
    const curl = CURL_ACCEL * spin * Math.min(1, 1.05 / Math.max(s, 0.25));
    vx += (-ux * decel - uy * curl) * dt;
    vy += (-uy * decel + ux * curl) * dt;
    x += vx * dt; y += vy * dt;
    if (i % 4 === 0) pts.push({ x, y });
    if (y > SHEET_END || Math.abs(x) > SHEET_HALF_W) break;
  }
  return pts;
}

/** Score one end: only stones in the house count; the closest team scores all its stones in the house. */
export function scoreEnd(stones) {
  const inHouse = stones
    .filter(s => !s.removed && distToTee(s.x, s.y) <= HOUSE_R + STONE_R)
    .map(s => ({ stone: s, dist: distToTee(s.x, s.y) }))
    .sort((a, b) => a.dist - b.dist);
  if (inHouse.length === 0) return { winner: null, points: 0, ranking: inHouse };
  const winner = inHouse[0].stone.team;
  let points = 0;
  for (const r of inHouse) {
    if (r.stone.team !== winner) break;
    points++;
  }
  return { winner, points, ranking: inHouse };
}

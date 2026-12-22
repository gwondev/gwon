// 재기: 사진 속 기준 물건과 견줘 크기를 구하고, 걸으며 찍은 위치로 밭 넓이를 구한다.

/** 기준 물건의 실제 크기(cm). [긴 변, 짧은 변] */
export const REFERENCES = {
  a4: { name: "A4 종이", size: [29.7, 21] },
  card: { name: "신용카드", size: [8.56, 5.398] },
  bill: { name: "만원 지폐", size: [14.8, 6.8] },
};

/** 연립방정식을 가우스 소거로 푼다. 오른쪽 변은 여러 줄이어도 된다. 풀 수 없으면 null. */
function solve(matrix, right) {
  const n = matrix.length;
  const m = matrix.map((r, i) => [...r, ...right[i]]);
  for (let c = 0; c < n; c += 1) {
    let best = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (!(Math.abs(m[best][c]) > 1e-12)) return null;
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j < m[r].length; j += 1) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((r, i) => r.slice(n).map((v) => v / r[i]));
}

// 카메라 자세. [기준 물건 가운데의 사진 위 x, y, log(거리), 돌아간 각, 위아래 기울기, 좌우 기울기]
const SLIP_PX = 1.5; // 점을 짚을 때 흔히 어긋나는 정도(사진 긴 변 1568px 기준)
const TILT = 0.35; // 정면에서 찍으라고 안내했을 때 흔히 기우는 정도, 약 20도

function camera([px, py, logZ, roll, pitch, yaw], { f, cx, cy }) {
  const [cr, sr, cp, sp, cw, sw] = [Math.cos(roll), Math.sin(roll), Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
  const z = Math.exp(logZ);
  // 평면의 두 축이 카메라 앞에서 향하는 방향 (Rz·Ry·Rx 의 앞 두 열)
  const u = [cr * cw, sr * cw, -sw];
  const v = [cr * sw * sp - sr * cp, sr * sw * sp + cr * cp, cw * sp];
  const t = [((px - cx) / f) * z, ((py - cy) / f) * z, z];
  return {
    toPhoto: ({ x, y }) => {
      const d = u[2] * x + v[2] * y + t[2];
      return { x: cx + (f * (u[0] * x + v[0] * y + t[0])) / d, y: cy + (f * (u[1] * x + v[1] * y + t[1])) / d };
    },
    toPlane: ({ x, y }) => {
      const a = (x - cx) / f;
      const b = (y - cy) / f;
      const [p, q, r, s] = [u[0] - a * u[2], v[0] - a * v[2], u[1] - b * u[2], v[1] - b * v[2]];
      const [g, h] = [a * t[2] - t[0], b * t[2] - t[1]];
      const det = p * s - q * r;
      return { x: (g * s - q * h) / det, y: (p * h - g * r) / det };
    },
  };
}

const slopes = (fn, at) =>
  at.map((v, i) => {
    const h = 1e-5 * Math.max(1, Math.abs(v));
    const up = fn(at.map((x, k) => (k === i ? x + h : x)));
    const down = fn(at.map((x, k) => (k === i ? x - h : x)));
    return up.map((y, k) => (y - down[k]) / (2 * h));
  });

/**
 * 기준 물건의 네 모서리에 가장 잘 맞는 자세를 찾는다. 기준 물건이 작게 찍히면 기울기를 알기 어려우므로,
 * 정면에서 찍었을 가능성이 크다는 조건을 함께 넣어 답이 멀리 튀지 않게 한다.
 */
function findPose(corners, [w, h], lens, slip) {
  const real = [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
  const misfit = (pose) => {
    const { toPhoto } = camera(pose, lens);
    return [...real.flatMap((r, i) => {
      const p = toPhoto(r);
      return [(p.x - corners[i].x) / slip, (p.y - corners[i].y) / slip];
    }), pose[4] / TILT, pose[5] / TILT];
  };
  const mean = (k) => corners.reduce((n, p) => n + p[k], 0) / 4;
  const side = (a, b) => Math.hypot(corners[a].x - corners[b].x, corners[a].y - corners[b].y);
  const size = Math.sqrt(((side(0, 1) + side(2, 3)) * (side(1, 2) + side(3, 0))) / 4 / (w * h));
  const roll = Math.atan2(corners[1].y - corners[0].y, corners[1].x - corners[0].x);
  let best = null;
  for (const [pitch, yaw] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
    let pose = [mean("x"), mean("y"), Math.log(lens.f / size), roll, pitch, yaw];
    let off = misfit(pose);
    let cost = off.reduce((n, v) => n + v * v, 0);
    let damp = 1e-3;
    for (let n = 0; n < 60 && damp < 1e9; n += 1) {
      const j = slopes(misfit, pose);
      const normal = j.map((a, i) => j.map((b, k) => a.reduce((sum, v, q) => sum + v * b[q], 0) * (i === k ? 1 + damp : 1)));
      const step = solve(normal, j.map((a) => [-a.reduce((sum, v, q) => sum + v * off[q], 0)]));
      const next = step && pose.map((v, i) => v + step[i][0]);
      const nextOff = next && misfit(next);
      const nextCost = nextOff ? nextOff.reduce((sum, v) => sum + v * v, 0) : Infinity;
      if (nextCost < cost) {
        const done = cost - nextCost < 1e-10;
        [pose, off, cost, damp] = [next, nextOff, nextCost, damp / 5];
        if (done) break;
      } else damp *= 6;
    }
    if (!best || cost < best.cost) best = { pose, cost, misfit };
  }
  return best;
}

export const polygonArea = (pts) =>
  Math.abs(pts.reduce((sum, p, i) => {
    const q = pts[(i + 1) % pts.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;

const pathLength = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

/** 가장 멀리 떨어진 두 점. 둘레를 따라 찍은 점에서 가장 긴 쪽을 잴 때 쓴다. 왼쪽 점이 먼저 온다. */
export function farthest(pts) {
  let best = pts.slice(0, 2);
  let far = -1;
  pts.forEach((a, i) => pts.slice(i + 1).forEach((b) => {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > far) [far, best] = [d, a.x <= b.x ? [a, b] : [b, a]];
  }));
  return best;
}

export function isConvexQuad(q) {
  const turn = q.map((p, i) => {
    const a = q[(i + 1) % 4];
    const b = q[(i + 2) % 4];
    return Math.sign((a.x - p.x) * (b.y - a.y) - (a.y - p.y) * (b.x - a.x));
  });
  return turn.every((t) => t === turn[0] && t !== 0);
}

/**
 * 사진에서 크기를 잰다. photo 는 { width, height, focal35? }, corners 는 왼쪽 위부터 시계 방향.
 * 반환: { value, error } (length 는 cm, area 는 ㎡). 참값은 대체로 value ± error 안에 있다. 잴 수 없으면 null.
 */
export function measurePhoto({ photo, corners, points, reference, shape }) {
  if (corners.length !== 4 || !isConvexQuad(corners) || points.length < (shape === "area" ? 3 : 2)) return null;
  const [long, short] = REFERENCES[reference].size;
  const lens = { f: ((photo.focal35 || 26) / 43.27) * Math.hypot(photo.width, photo.height), cx: photo.width / 2, cy: photo.height / 2 };
  const slip = (SLIP_PX * Math.max(photo.width, photo.height)) / 1568;
  // 종이를 가로로 놓았는지 세로로 놓았는지는 더 잘 맞는 쪽으로 정한다.
  const { pose, misfit } = [[long, short], [short, long]].map((size) => findPose(corners, size, lens, slip)).sort((a, b) => a.cost - b.cost)[0];
  const once = (numbers) => {
    const { toPlane: toReal } = camera(numbers.slice(0, 6), lens);
    const real = points.map((_, i) => toReal({ x: numbers[6 + i * 2], y: numbers[7 + i * 2] }));
    return [shape === "area" ? polygonArea(real) / 10_000 : pathLength(real)];
  };
  const at = [...pose, ...points.flatMap((p) => [p.x, p.y])];
  const [value] = once(at);
  if (!Number.isFinite(value) || value <= 0) return null;

  // 자세의 불확실함과 점을 잘못 짚은 정도가 값에 얼마나 번지는지 더한다.
  const j = slopes(misfit, pose);
  const spread = solve(j.map((a) => j.map((b) => a.reduce((sum, v, q) => sum + v * b[q], 0))), j.map((_, i) => j.map((__, k) => Number(i === k))));
  if (!spread) return null;
  const slope = slopes(once, at).map(([v]) => v);
  let variance = 0;
  for (let i = 0; i < 6; i += 1) for (let k = 0; k < 6; k += 1) variance += slope[i] * spread[i][k] * slope[k];
  for (let i = 6; i < slope.length; i += 1) variance += (slope[i] * slip) ** 2;
  const error = 2 * Math.sqrt(variance);
  return Number.isFinite(error) ? { value, error } : null;
}

/** 오차가 값의 1/3을 넘으면 문서에 적을 만한 숫자가 아니다. */
export const isRough = ({ value, error }) => error > value / 3;

const digits = (v, error) => {
  const place = error > 0 ? Math.floor(Math.log10(error)) : -1;
  const step = 10 ** Math.min(0, Math.max(-2, place));
  return (Math.round(v / step) * step).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
};

export function sizeText({ value, error }, shape) {
  if (shape === "area") return { main: `약 ${digits(value, error)}㎡`, range: `±${digits(error, error)}㎡` };
  if (value >= 100) return { main: `약 ${digits(value / 100, error / 100)}m`, range: `±${digits(error / 100, error / 100)}m` };
  return { main: `약 ${digits(value, error)}cm`, range: `±${digits(error, error)}cm` };
}

// ── 걸으며 재기 ─────────────────────────────────────────────────────

const EARTH = 6_371_008.8;
const rad = (d) => (d * Math.PI) / 180;

/** 위도·경도를 첫 점 기준 평면(m)으로 옮긴다. 밭 크기에서는 지구가 둥근 것을 무시해도 된다. */
export function toPlane(points) {
  if (!points.length) return [];
  const o = points[0];
  return points.map((p) => ({ x: rad(p.lon - o.lon) * EARTH * Math.cos(rad(o.lat)), y: rad(p.lat - o.lat) * EARTH }));
}

/** 같은 자리에서 여러 번 받은 위치를 정확도로 가중해 한 점으로 모은다. */
export function averageFix(fixes) {
  const best = Math.min(...fixes.map((f) => f.accuracy));
  const good = fixes.filter((f) => f.accuracy <= best * 1.5);
  const total = good.reduce((n, f) => n + 1 / f.accuracy ** 2, 0);
  const mean = (key) => good.reduce((n, f) => n + f[key] / f.accuracy ** 2, 0) / total;
  return { lat: mean("lat"), lon: mean("lon"), accuracy: best };
}

/** 모서리마다 찍은 위치로 넓이(㎡)와 오차를 구한다. */
export function measureLand(corners) {
  if (corners.length < 3) return null;
  const plane = toPlane(corners);
  const value = polygonArea(plane);
  let sum = 0;
  corners.forEach((c, i) => {
    // 이웃한 두 모서리 사이 거리의 절반 × 그 모서리의 오차
    const a = plane.at(i - 1);
    const b = plane[(i + 1) % plane.length];
    sum += ((Math.hypot(a.x - b.x, a.y - b.y) / 2) * c.accuracy) ** 2;
  });
  return { value, error: Math.sqrt(sum) };
}

const PYEONG = 400 / 121;
export const toPyeong = (m2) => Math.round(m2 / PYEONG);
export const fromPyeong = (p) => Math.round(p * PYEONG);

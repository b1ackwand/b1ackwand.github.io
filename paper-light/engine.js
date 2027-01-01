// Геометрия лампы, расчёт материалов, экспорт. Без зависимостей. Единицы: сантиметры, ось Y вверх.
const { sin, cos, PI, abs, min, max, floor, ceil, round, hypot, sqrt } = Math;
export const TAU = PI * 2;
export const clamp = (v, a, b) => min(b, max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const hash = n => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };
const noise1 = x => { const i = floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash(i), hash(i + 1), u) * 2 - 1; };
const tri = x => abs(x - floor(x) - .5) * 4 - 1;

/* ---------- Профиль ---------- */
// pts: [{r, y, c, h}] сверху вниз. c = угол (усики независимы), h = [вх.r, вх.y, вых.r, вых.y] усики Безье относительно точки.
// Без h усики считаются сами: центростремительный сплайн Катмулла-Рома между углами.
export function handles(pts) {
  const out = pts.map(() => [0, 0, 0, 0]), n = pts.length;
  const flip = (p, q) => ({ r: 2 * p.r - q.r, y: 2 * p.y - q.y }), k = (u, v) => max(1e-3, sqrt(hypot(u.r - v.r, u.y - v.y)));
  for (let i = 0; i < n - 1; i++) {
    const b = pts[i], c = pts[i + 1], a = i && !b.c ? pts[i - 1] : flip(b, c), d = i < n - 2 && !c.c ? pts[i + 2] : flip(c, b);
    const d1 = k(a, b), d2 = k(b, c), d3 = k(c, d);
    ['r', 'y'].forEach((x, j) => {
      out[i][2 + j] = ((b[x] - a[x]) / d1 - (c[x] - a[x]) / (d1 + d2) + (c[x] - b[x]) / d2) * d2 / 3;
      out[i + 1][j] = -((c[x] - b[x]) / d2 - (d[x] - b[x]) / (d2 + d3) + (d[x] - c[x]) / d3) * d2 / 3;
    });
  }
  return out.map((h, i) => pts[i].h ? [...pts[i].h] : h);
}
const ctrl = (pts, H, i) => { const p = pts[i], q = pts[i + 1]; return [[p.r, p.y], [p.r + H[i][2], p.y + H[i][3]], [q.r + H[i + 1][0], q.y + H[i + 1][1]], [q.r, q.y]]; };
const bez = (c, t) => { const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map(j => c[0][j] * k[0] + c[1][j] * k[1] + c[2][j] * k[2] + c[3][j] * k[3]); };
// делит отрезок i в точке t, форма линии не меняется
export function split(pts, i, t) {
  const H = handles(pts), c = ctrl(pts, H, i), m = (a, b) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const ab = m(c[0], c[1]), bc = m(c[1], c[2]), cd = m(c[2], c[3]), l = m(ab, bc), r = m(bc, cd), o = m(l, r), out = pts.map(p => ({ ...p }));
  out[i].h = [H[i][0], H[i][1], ab[0] - c[0][0], ab[1] - c[0][1]]; out[i + 1].h = [cd[0] - c[3][0], cd[1] - c[3][1], H[i + 1][2], H[i + 1][3]];
  out.splice(i + 1, 0, { r: o[0], y: o[1], c: false, h: [l[0] - o[0], l[1] - o[1], r[0] - o[0], r[1] - o[1]] }); return out;
}
// ближайшее к (r, y) место на линии
export function nearest(pts, r, y) {
  const H = handles(pts); let b = { d: 1e9, i: 0, t: 0 };
  for (let i = 0; i < pts.length - 1; i++) { const c = ctrl(pts, H, i); for (let j = 0; j <= 100; j++) { const p = bez(c, j / 100), d = hypot(p[0] - r, p[1] - y); if (d < b.d) b = { d, i, t: j / 100 }; } }
  return b;
}
export const reverse = pts => pts.map(p => p.h ? { ...p, h: [p.h[2], p.h[3], p.h[0], p.h[1]] } : { ...p }).reverse();
// наименьший радиус линии: самое узкое место просвета не уже S.open с учётом сечения и сплющивания
export function minR(S) {
  const rho = section(S.sec); let k = 1; for (let i = 0; i < 360; i++) k = min(k, rho(TAU * i / 360));
  return min(40, S.open / 2 / (k * min(1, S.sec.oval)));
}
// не пускает точки и усики ближе r0 к оси
export function keepOpen(pts, r0) {
  const H = handles(pts); let out = pts.map(p => ({ ...p, r: max(r0, p.r), ...(p.h ? { h: [...p.h] } : {}) }));
  const fit = (p, h) => { for (const k of [0, 2]) if (p.r + h[k] < r0) { const f = (p.r - r0) / -h[k]; if (f > .2) { h[k] *= f; h[k + 1] *= f; } else { h[k] = 0; if (!p.c) h[2 - k] = 0; } } return h; };
  out.forEach(p => p.h && fit(p, p.h));
  if (pts.length > 1 && profile(out, 400, 0).rMin < r0 - .02) out = out.map((p, i) => p.h ? p : { ...p, h: fit(p, pts[i].r < r0 ? handles(out)[i] : H[i]) });
  return out;
}
// первое самопересечение: [отрезок, t, отрезок, t]
function crossing(pts) {
  const H = handles(pts), C = [], Q = [], n = 40; for (let i = 0; i < pts.length - 1; i++) { const c = ctrl(pts, H, i); C.push(c); Q.push(Array.from({ length: n + 1 }, (_, j) => bez(c, j / n))); }
  const box = C.map(c => [0, 1].map(k => [min(...c.map(p => p[k])), max(...c.map(p => p[k]))])), far = (a, b) => [0, 1].some(k => a[k][0] > b[k][1] || b[k][0] > a[k][1]);
  for (let i = 0; i < C.length; i++) for (let a = 0; a < n; a++) {
    let hit = null; const p = Q[i][a], p2 = Q[i][a + 1], dx = p2[0] - p[0], dy = p2[1] - p[1];
    for (let j = i; j < C.length; j++) {
      if (j > i && far(box[i], box[j])) continue;
      for (let b = j === i ? a + 2 : j === i + 1 && a === n - 1 ? 1 : 0; b < n; b++) {
        const q = Q[j][b], q2 = Q[j][b + 1], ex = q2[0] - q[0], ey = q2[1] - q[1], det = dx * ey - dy * ex; if (abs(det) < 1e-9) continue;
        const u = ((q[0] - p[0]) * ey - (q[1] - p[1]) * ex) / det, v = ((q[0] - p[0]) * dy - (q[1] - p[1]) * dx) / det;
        if (u >= 0 && u < 1 && v >= 0 && v < 1 && (!hit || u <= hit[4])) hit = [i, (a + u) / n, j, (b + v) / n, u];
      }
    }
    if (hit) return hit;
  }
  return null;
}
// вырезает петли: линия доходит до пересечения и сразу идёт дальше. cut = вырезанные куски, ok = false, если в петле оказалась сама лампа
export function untangle(pts) {
  const P0 = profile(pts, 200), cut = []; let out = pts;
  for (let k = 0; k < 30; k++) {
    const x = crossing(out); if (!x) break; const [i, t0, j, u0] = x, t = clamp(t0, 1e-4, 1 - 1e-4), u = clamp(u0, 1e-4, 1 - 1e-4);
    const A = split(out, i, t).slice(0, i + 2), B = split(out, j, u).slice(j + 1), e = A[A.length - 1], f = B[0];
    const all = split(out, j, u), lost = i === j ? split(all, i, t / u).slice(i + 1, i + 3) : split(all, i, t).slice(i + 1, j + 3); cut.push(lost);
    out = [...A.slice(0, -1), { r: (e.r + f.r) / 2, y: (e.y + f.y) / 2, c: true, h: [e.h[0], e.h[1], f.h[2], f.h[3]] }, ...B.slice(1)];
  }
  const P = cut.length ? profile(out, 200) : P0; return { pts: out, cut, ok: !cut.length || (P.H >= 4 && P.H > P0.H * .4 && P.L > P0.L * .35 && !crossing(out)) };
}
// просвет и петли вместе: после среза соседние точки сглаживаются заново, поэтому проверяем повторно
export function tidy(pts, r0) {
  let cut = [], ok = true; for (let k = 0; k < 4; k++) { const X = untangle(keepOpen(pts, r0)); pts = X.pts; cut = cut.concat(X.cut); ok &&= X.ok; if (!X.cut.length || !ok) break; }
  return { pts, cut, ok };
}
// часть линии выше уровня y (от верхнего конца до первого пересечения)
function above(pts, y) {
  if (pts[0].y <= y) return null;
  const H = handles(pts);
  for (let i = 0; i < pts.length - 1; i++) {
    const c = ctrl(pts, H, i);
    for (let j = 1; j <= 60; j++) if (bez(c, j / 60)[1] <= y) {
      let a = (j - 1) / 60, b = j / 60; for (let k = 0; k < 30; k++) { const m = (a + b) / 2; bez(c, m)[1] > y ? a = m : b = m; }
      return b > .999 ? pts.slice(0, i + 2).map((p, k) => ({ ...p, h: H[k] })) : split(pts, i, b).slice(0, i + 2).map((p, k) => ({ ...p, h: p.h || H[k] }));
    }
  }
  return pts.map((p, k) => ({ ...p, h: H[k] }));
}
// круг или квадрат на оси: y0 низ, y1 верх, R полуширина. Заменяет линию на своей высоте, остальное сохраняет.
export function primitive(kind, pts, y0, y1, R, r0 = 5) {
  R = max(R, kind === 'circle' ? r0 * 1.25 : r0);
  const cy = (y0 + y1) / 2, b = (y1 - y0) / 2, hole = max(r0, R * .3), flip = q => reverse(q.map(p => ({ ...p, y: 2 * cy - p.y, h: p.h && [p.h[0], -p.h[1], p.h[2], -p.h[3]] })));
  // верхняя половина; нижняя получается той же функцией на отражённой линии
  const half = src => {
    let up = above(src, y1), r = hole; if (up && src[0].y - y1 < 1.5) up = null;
    if (kind === 'square') {
      const p = { r: R, y: y1, c: true, h: [0, 0, 0, 0] }; if (!up) return [p];
      const e = up[up.length - 1]; e.c = true; e.h[2] = e.h[3] = 0; if (abs(e.r - R) < .5 && abs(e.y - y1) < .5) return up; return [...up, p];
    }
    let y = y1, joined = false;
    if (up) { for (let k = 0; k < 12; k++) { const u = above(src, y); if (!u) break; const e = u[u.length - 1]; if (e.r > R * .95) { r = hole; y = y1; joined = false; break; } r = e.r; y = cy + b * sqrt(1 - (r / R) ** 2); joined = true; } up = above(src, y) || up; }
    const th = Math.asin(min(1, r / R)), d = PI / 2 - th, k = 4 / 3 * Math.tan(d / 4), p = { r, y: cy + b * cos(th), c: true, h: [0, 0, R * cos(th) * k, -b * sin(th) * k] };
    half.k = k; if (!up) return [p];
    const e = up[up.length - 1]; e.c = true; if (joined && hypot(e.r - p.r, e.y - p.y) < .6) { e.h = [e.h[0], e.h[1], p.h[2], p.h[3]]; return up; } e.h[2] = e.h[3] = 0; return [...up, p];
  };
  const top = half(pts), kt = half.k, bot = flip(half(flip(pts))), kb = half.k;
  return [...top, ...(kind === 'square' ? [] : [{ r: R, y: cy, c: false, h: [0, b * kt, 0, -b * kb] }]), ...bot];
}
export function profile(pts, M = 420, lo = 1) {
  const raw = [], H = handles(pts), steps = 40;
  for (let i = 0; i < pts.length - 1; i++) { const c = ctrl(pts, H, i); for (let j = 0; j < steps; j++) { const p = bez(c, j / steps); raw.push({ r: p[0], y: p[1] }); } }
  raw.push({ ...pts[pts.length - 1] });
  raw.forEach(p => p.r = max(lo, p.r));
  const S = [0];
  for (let i = 1; i < raw.length; i++) S.push(S[i - 1] + hypot(raw[i].r - raw[i - 1].r, raw[i].y - raw[i - 1].y));
  const L = S[S.length - 1], R = new Float64Array(M + 1), Y = new Float64Array(M + 1);
  for (let j = 0, i = 0; j <= M; j++) {
    const s = L * j / M;
    while (i < S.length - 2 && S[i + 1] < s) i++;
    const f = (s - S[i]) / max(1e-9, S[i + 1] - S[i]);
    R[j] = lerp(raw[i].r, raw[i + 1].r, f); Y[j] = lerp(raw[i].y, raw[i + 1].y, f);
  }
  let rMax = 0, rMin = 1e9, yMin = 1e9, yMax = -1e9;
  for (let j = 0; j <= M; j++) { rMax = max(rMax, R[j]); rMin = min(rMin, R[j]); yMin = min(yMin, Y[j]); yMax = max(yMax, Y[j]); }
  const at = s => {
    const x = clamp(s / L, 0, 1) * M, i = min(M - 1, floor(x)), f = x - i;
    const dr = R[i + 1] - R[i], dy = Y[i + 1] - Y[i], l = hypot(dr, dy) || 1;
    return { r: lerp(R[i], R[i + 1], f), y: lerp(Y[i], Y[i + 1], f), nr: -dy / l, ny: dr / l };
  };
  return { L, R, Y, M, at, rMax, rMin, yMin, yMax, H: yMax - yMin, rTop: R[0], rBot: R[M] };
}

/* ---------- Сечение, ось ---------- */
export function section(sec) {
  const { kind, n, soft } = sec;
  if (kind === 'poly') return a => { const w = TAU / n, m = ((a % w) + w) % w - w / 2; return lerp(cos(PI / n) / cos(m), 1, soft); };
  if (kind === 'lobe') return a => 1 - (1 - soft) * .32 * (1 - sqrt(abs(cos(n * a / 2))));
  return () => 1;
}
export function shape(S) {
  const P = profile(S.pts), rho = section(S.sec), tw = S.sec.twist * PI / 180, ov = S.sec.oval;
  const axis = y => { const t = clamp((y - P.yMin) / P.H, 0, 1); return S.sec.bend * sin(PI * t) + S.sec.wave * sin(TAU * t); };
  const pos = (a, s, d = 0) => {
    const p = P.at(s), t = (p.y - P.yMin) / P.H, f = a + tw * t, k = p.r * rho(a) + d * p.nr;
    return [axis(p.y) + k * cos(f), p.y - P.yMin + d * p.ny, k * sin(f) * ov];
  };
  const perim = s => { let l = 0, q = pos(0, s); for (let i = 1; i <= 72; i++) { const p = pos(TAU * i / 72, s); l += hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); q = p; } return l; };
  return { P, rho, axis, pos, perim, ov };
}

/* ---------- Рёбра ---------- */
export function ribs(S, sh) {
  const L = sh.P.L, { mode, gap } = S.ribs;
  if (mode === 'none') return { mode, count: 0, phase: () => [0, 0], curves: [] };
  const n = max(2, round(L / gap)), g = L / n;
  if (mode === 'spiral') {
    return {
      mode, count: n, gap: g, phase: (s, a) => [s / g + a / TAU, g],
      curves: [{ closed: false, f: t => [t * n * TAU % TAU, 0, t * n * TAU], len: n }]
    };
  }
  const base = [], amp = [], ph = [];
  for (let i = 0; i <= n; i++) {
    const free = mode === 'free' ? 1 : 0, edge = min(1, min(i, n - i) / 3);
    base.push(i * g + free * edge * (noise1(i * .9 + 7) * .42 * g + noise1(i * .23 + 40) * 1.6 * g));
    amp.push(free * edge * noise1(i * .21 + 90) * 3.4 * g); ph.push(noise1(i * .11 + 55) * 4);
  }
  // таблица высот по углу: соседние рёбра не сходятся ближе трети шага
  const NA = 96, tab = base.map((b, i) => Float64Array.from({ length: NA + 1 }, (_, k) => { const a = TAU * k / NA; return b + amp[i] * sin(a + ph[i]) + amp[i] * .3 * sin(2 * a + ph[i] * 2); }));
  for (let k = 0; k <= NA; k++) {
    tab[0][k] = 0; tab[n][k] = L; const m = g * .33;
    for (let i = 1; i < n; i++) tab[i][k] = max(tab[i][k], tab[i - 1][k] + m);
    for (let i = n - 1; i > 0; i--) tab[i][k] = min(tab[i][k], tab[i + 1][k] - m);
  }
  const si = (i, a) => { const x = (((a / TAU) % 1) + 1) % 1 * NA, k = min(NA - 1, floor(x)); return lerp(tab[i][k], tab[i][k + 1], x - k); };
  return {
    mode, count: n + 1, gap: g,
    phase: (s, a) => {
      let i = clamp(floor(s / g), 0, n - 1);
      while (i > 0 && si(i, a) > s) i--;
      while (i < n - 1 && si(i + 1, a) < s) i++;
      const u = si(i, a), v = si(i + 1, a);
      return [i + clamp((s - u) / max(.01, v - u), 0, 1), max(.05, v - u)];
    },
    si, n
  };
}

/* ---------- Сетки ---------- */
class Mesh {
  constructor(name, mat, smooth = true) { Object.assign(this, { name, mat, smooth, pos: [], uv: [], quads: [], weld: null, attr: {} }); }
  v(x, y, z, u = 0, w = 0) { this.pos.push(x, y, z); this.uv.push(u, w); return this.pos.length / 3 - 1; }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = hypot(...a) || 1; return a.map(v => v / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

let REC = []; // осевые линии и профили деталей для чертежей
function tube(m, pts, rad, seg = 6, closed = false) {
  if (m.name !== 'ribs') REC.push({ t: 'tube', name: m.name, pts, r: rad });
  const n = pts.length, R = typeof rad === 'function' ? rad : () => rad;
  let N = null, first = m.pos.length / 3, dist = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : max(0, i - 1)], b = pts[closed ? (i + 1) % n : min(n - 1, i + 1)], T = unit(sub(b, a));
    if (!N) N = unit(cross(T, abs(T[1]) > .9 ? [1, 0, 0] : [0, 1, 0]));
    N = unit(sub(N, T.map(v => v * dot(N, T))));
    const B = cross(T, N), r = R(i / (n - 1));
    if (i) dist += hypot(...sub(pts[i], pts[i - 1]));
    for (let k = 0; k < seg; k++) {
      const f = -TAU * k / seg, c = cos(f) * r, s = sin(f) * r;
      m.v(pts[i][0] + N[0] * c + B[0] * s, pts[i][1] + N[1] * c + B[1] * s, pts[i][2] + N[2] * c + B[2] * s, k / seg, dist / 10);
    }
  }
  const rows = closed ? n : n - 1;
  for (let i = 0; i < rows; i++) for (let k = 0; k < seg; k++) {
    const i2 = (i + 1) % n, k2 = (k + 1) % seg;
    m.quads.push([first + i * seg + k, first + i2 * seg + k, first + i2 * seg + k2, first + i * seg + k2]);
  }
  if (!closed) for (const [i, flip] of [[0, 1], [n - 1, 0]]) {
    const c = m.v(...pts[i], .5, .5);
    for (let k = 0; k < seg; k++) { const a = first + i * seg + k, b = first + i * seg + (k + 1) % seg; m.quads.push(flip ? [c, a, b] : [c, b, a]); }
  }
}
// скругляет углы ломаной радиусом до r
function bend(pts, r) {
  const o = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = sub(pts[i - 1], p), b = sub(pts[i + 1], p), la = hypot(...a), lb = hypot(...b), u = unit(a), v = unit(b);
    if (dot(u, v) < -.995) { o.push(p); continue; }
    const d = min(r, la * .45, lb * .45);
    for (let k = 0; k <= 6; k++) { const t = k / 6, e = d * (1 - t) ** 2, f = d * t * t; o.push(p.map((c, j) => c + u[j] * e + v[j] * f)); }
  }
  o.push(pts[pts.length - 1]); return o;
}
const at0 = (p, y) => [p[0], y, p[2]];
// тело вращения: prof [[r,y]...] снизу вверх, r=0 на концах закрывает форму
function lathe(m, prof, o = [0, 0, 0], seg = 40, wob = null) {
  REC.push({ t: 'lathe', name: m.name, prof, o });
  const first = m.pos.length / 3, n = prof.length;
  prof.forEach(([r, y], j) => { for (let k = 0; k < seg; k++) { const a = TAU * k / seg, w = wob ? wob(a, j / (n - 1)) : 1; m.v(o[0] + max(r, .001) * w * cos(a), o[1] + y, o[2] + max(r, .001) * w * sin(a), k / seg, j / (n - 1)); } });
  for (let j = 0; j < n - 1; j++) for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; m.quads.push([first + j * seg + k, first + (j + 1) * seg + k, first + (j + 1) * seg + k2, first + j * seg + k2]); }
}
function box(m, c, h, rot = 0) {
  REC.push({ t: 'box', name: m.name, c, h, rot });
  const f = m.pos.length / 3, C = cos(rot), S = sin(rot);
  const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let i = f;
  for (const n of faces) {
    const u = abs(n[1]) ? [1, 0, 0] : [0, 1, 0], v = cross(n, u);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 1, 2].map(k => (n[k] + a * u[k] + b * v[k]) * h[k]);
      m.v(c[0] + p[0] * C - p[2] * S, c[1] + p[1], c[2] + p[0] * S + p[2] * C, (a + 1) / 2, (b + 1) / 2);
    }
    m.quads.push([i, i + 1, i + 2, i + 3]); i += 4;
  }
}

/* ---------- Мятая бумага: сумма складок по случайным плоскостям ---------- */
const FOLDS = Array.from({ length: 13 }, (_, i) => {
  const z = hash(i * 3.1 + 1) * 2 - 1, a = hash(i * 5.7 + 2) * TAU, r = sqrt(1 - z * z);
  return [r * cos(a), z, r * sin(a), hash(i * 9.3 + 3), i < 4 ? .055 : i < 9 ? .11 : .21, i < 4 ? 1 : i < 9 ? .55 : .3];
});
// ks: размер складок относительно исходного; высота растёт вместе с размером, иначе крупные складки пропадают
export const creaseAmp = ks => ks < 1 ? ks : ks ** .6;
export function crumple(x, y, z) {
  const wx = x + 1.2 * sin(y * .13 + 1), wy = y + 1.2 * sin(z * .12 + 2), wz = z + 1.2 * sin(x * .14 + 3);
  let h = 0, g = 0;
  for (let i = 0; i < 13; i++) { const f = FOLDS[i], t = tri((wx * f[0] + wy * f[1] + wz * f[2]) * f[4] + f[3]) * f[5]; if (i % 3) h += t; else g += t; }
  return h * .3 + (abs(g) - .55) * .55;
}

/* ---------- Сборка ---------- */
export const BULBS = {
  a60: { name: 'A60 pear', cap: 'E27', r: 3, prof: [[0, 0], [1.3, 0], [1.3, 2.4], [1.7, 3.4], [2.7, 5.4], [3, 7], [2.8, 8.4], [2.1, 9.6], [1.1, 10.3], [0, 10.6]] },
  globe: { name: 'G95 globe', cap: 'E27', r: 4.75, prof: [[0, 0], [1.3, 0], [1.3, 2.4], [2.2, 3.4], [3.7, 5], [4.6, 7], [4.75, 8.7], [4.4, 10.6], [3.2, 12.4], [1.6, 13.3], [0, 13.6]] },
  candle: { name: 'C35 candle', cap: 'E14', r: 1.75, prof: [[0, 0], [.7, 0], [.7, 1.8], [1.1, 2.6], [1.7, 4.2], [1.7, 5.6], [1.2, 7.4], [.5, 9], [0, 9.8]] }
};
// ручка: верхнее отверстие до 18 см и абажур до 60 см высотой, не квадратный; иначе верхний крест
export const HANDLE_MAX = 18, SHORT_MAX = 60;
export function yBase(S) { return S.type === 'ceiling' ? 0 : S.stand.kind === 'none' ? .2 : S.stand.h; }

export function build(S, q = 1) {
  REC = [];
  const sh = shape(S), { P, pos, axis } = sh, rb = ribs(S, sh), L = P.L, out = [], cz = S.sec.oval;
  const Y0 = S.type === 'ceiling' ? -(P.H + S.drop) : yBase(S); // подвес: ноль в точке крепления к потолку
  const up = p => [p[0], p[1] + Y0, p[2]];

  // бумага
  const nu = round((q < 1 ? 96 : 216) / 12) * 12, perRib = q < 1 ? 4 : 7;
  const nv = clamp(rb.count ? rb.count * perRib : round(L / .5), q < 1 ? 90 : 190, q < 1 ? 220 : 620);
  const paper = new Mesh('paper', 'paper'), N = S.paper.strips;
  const aP = [], aG = [], aQ = [], aW = [], W = [];
  for (let j = 0; j <= nv; j++) W.push(P.at(L * j / nv).r * TAU / N);
  const ks = S.paper.crease, cr = S.paper.crumple * creaseAmp(ks), sag = S.paper.sag, big = clamp(P.rMax / 20, .5, 1.6);
  for (let j = 0; j <= nv; j++) {
    const s = L * j / nv, edge = min(1, min(s, L - s) / 2.5);
    for (let i = 0; i <= nu; i++) {
      const a = TAU * i / nu, a0 = i === nu ? 0 : a, [p, g] = rb.phase(s, a), f = p - floor(p), belly = rb.count ? sin(PI * f) : 1;
      const b = pos(a0, s);
      let d = rb.count ? -sag * min(g, 5) * .17 * belly * edge : 0;
      if (cr) d += cr * edge * crumple(b[0] / ks, b[1] / ks, b[2] / ks) * (rb.count ? min(.8, g * .22) * (.3 + .7 * belly) : 1.5 * big);
      const v = up(d ? pos(a0, s, d) : b);
      paper.v(...v, i / nu, 1 - j / nv); aP.push(p); aG.push(g); aQ.push(i / nu * N); aW.push(W[j]);
    }
  }
  const w1 = nu + 1;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) paper.quads.push([j * w1 + i, j * w1 + i + 1, (j + 1) * w1 + i + 1, (j + 1) * w1 + i]);
  paper.weld = i => i % w1 === nu ? i - nu : i; paper.cols = w1; paper.attr = { aP, aG, aQ, aW };
  out.push(paper);

  // рёбра и два обода
  const rm = new Mesh('ribs', 'bamboo'), rr = S.ribs.d / 20, off = -rr - .06 - (S.paper.sag * .06 + S.paper.crumple * creaseAmp(S.paper.crease) * .05) * min(S.ribs.gap, 5) * (S.ribs.mode === 'free' ? 2.2 : 1), K = S.sec.kind !== 'round' ? nu : q < 1 ? 48 : 96, sg = q < 1 ? 4 : 6;
  let ribLen = 0;
  const ring = (f, r = rr) => { const pts = []; for (let k = 0; k < K; k++) { const a = TAU * k / K; pts.push(up(pos(a, f(a), off))); } tube(rm, pts, r, sg, true); let l = 0; for (let k = 0; k < K; k++) l += hypot(...sub(pts[k], pts[(k + 1) % K])); return l; };
  let hoopLen = ring(() => 0, max(rr, .12)) + ring(() => L, max(rr, .12));
  if (rb.mode === 'spiral') {
    const pts = [], tot = rb.count * K;
    for (let k = 0; k <= tot; k++) pts.push(up(pos(-TAU * (k % K) / K, L * k / tot, off)));
    tube(rm, pts, rr, sg); for (let k = 1; k < pts.length; k++) ribLen += hypot(...sub(pts[k], pts[k - 1]));
  } else if (rb.si) for (let i = 1; i < rb.n; i++) ribLen += ring(a => rb.si(i, a));
  out.push(rm);

  // лампа: общие размеры
  const dn = S.type === 'ceiling', st = S.stand, B = BULBS[S.bulb.shape], bl = B.prof[B.prof.length - 1][1], nb = S.bulb.n, lights = [];
  const topY = S.pts[0].y - P.yMin, botY = S.pts[S.pts.length - 1].y - P.yMin;
  const metal = dn ? 'steel' : ['black', 'white', 'brass'].includes(st.mat) ? st.mat : 'black';
  const fr = new Mesh('frame', metal), rg = new Mesh('rings', 'steel'), soc = new Mesh('socket', 'plastic'), glass = new Mesh('bulb', 'glass');
  let frameLen = 0, frameKind = 'plain', rings = 0, handle = 0, bulbTop = 0, hub = null;
  const addWire = (m, pts, r = .16, seg = 8) => { tube(m, pts, r, seg); let l = 0; for (let k = 1; k < pts.length; k++) l += hypot(...sub(pts[k], pts[k - 1])); return l; };
  const socR = B.cap === 'E27' ? 2.1 : 1.5;
  // патрон с лампочкой: y0 верх патрона, низ на 5 см ниже
  const fitBulb = (x, y0, z = 0) => {
    const pr = [[0, -5], [socR * .8, -5], [socR, -4], [socR, .6], [socR * .9, .7], [0, .7]], fl = p => dn ? p.map(([r, y]) => [r, -y]).reverse() : p;
    lathe(soc, fl(pr), up([x, y0, z]), 24); lathe(glass, fl(B.prof), up([x, y0, z]), 28); lights.push(up([x, y0 + (dn ? -1 : 1) * bl * .62, z])); bulbTop = max(bulbTop, y0 + bl);
  };
  if (dn) {
    // подвес: две стойки и перекладины, патрон на стержне сверху
    const ri = max(.8, P.rMin * .82), top = P.H, cs = [cos(.7), sin(.7) * cz];
    for (const sd of [1, -1]) { const pts = []; for (let k = 0; k <= 24; k++) { const y = top * k / 24; pts.push(up([axis(y + P.yMin) + sd * ri * cs[0], y, sd * ri * cs[1]])); } frameLen += addWire(fr, pts); }
    for (const [y, r] of [[topY, P.rTop], [botY, P.rBot]]) { const x = axis(y + P.yMin), k = r * .97; frameLen += addWire(fr, [up([x - k * cs[0], y, -k * cs[1]]), up([x, y, 0]), up([x + k * cs[0], y, k * cs[1]])]); }
    for (let i = 0; i < nb; i++) { const cy = nb === 1 ? P.H * .5 : P.H * (i + .5) / nb; fitBulb(axis(cy + P.yMin) + (nb > 1 ? 3.2 : 0), cy + bl * .62); }
    const e = (nb === 1 ? P.H * .5 : P.H * .5 / nb) + bl * .62 + 4, pts = [];
    if (topY > e) { for (let k = 0; k <= 16; k++) { const y = lerp(topY, e, k / 16); pts.push(up([axis(y + P.yMin), y, 0])); } tube(soc, pts, .5, 10); }
  } else {
    // стоячая лампа: ножки и рама сходятся в ступице под патроном, с обручами их связывают колечки
    const wr = .2, rk = st.kind === 'wire' ? st.d / 20 : .2, tw = S.sec.twist * PI / 180, hr = max(rr, .12);
    const R0 = max(.75, rk * 2 + .35), rw = .08; // радиус колечка и его проволоки
    const nLeg = st.kind === 'wire' ? st.n : 4, a0 = S.sec.kind === 'poly' ? PI / S.sec.n : .5, angs = Array.from({ length: nLeg }, (_, i) => a0 + TAU * i / nLeg);
    const dir = a => { const m = hypot(cos(a), sin(a) * cz); return [cos(a) / m, sin(a) * cz / m, m]; };
    const at = (a, q, y) => { const d = dir(a); return up([axis(y + P.yMin) + q * d[0], y, q * d[1]]); };
    const hoop = (a, top) => (top ? P.rTop * sh.rho(a - tw * topY / P.H) : P.rBot * sh.rho(a - tw * botY / P.H)) * dir(a)[2] - hr - .1;
    // расстояние от оси до бумаги на высоте y
    const inner = (a, y) => {
      let r = 1e9; for (let j = 0; j < P.M; j++) { const u = P.Y[j] - P.yMin - y, v = P.Y[j + 1] - P.yMin - y; if (u * v <= 0) r = min(r, P.R[j], P.R[j + 1]); }
      return (r > 1e8 ? y > P.H / 2 ? P.rTop : P.rBot : r) * sh.rho(a - tw * y / P.H) * dir(a)[2] - .45;
    };
    const ring1 = (a, y, q) => { const c = at(a, q, y), pts = []; for (let k = 0; k < 20; k++) pts.push([c[0] + R0 * cos(TAU * k / 20), c[1], c[2] + R0 * sin(TAU * k / 20)]); tube(rg, pts, rw, 6, true); rings++; };
    const yL = botY + rk + .7, yF = yL + rk + wr + .05, qRing = a => hoop(a) + .25 - R0, qLeg = a => max(2, qRing(a) - R0 + rw + rk + .03);
    const hubLo = yL - rk - .3, hubHi = yF + wr + .3; hub = { angs, at, qLeg, rk, yL, hubLo };

    // высота лампочки: низко, у ступицы; поднимаем, если тесно до бумаги, и опускаем в плоских формах
    const fits = y0 => { let c = 1e9; for (let k = 0; k <= 6; k++) { const y = y0 + bl * (.25 + .75 * k / 6); if (y > 0 && y < P.H) for (const a of angs) c = min(c, inner(a, y) + .45 - B.r); } return c; };
    const low = st.kind === 'cross' ? hubHi + 5 : st.kind === 'none' ? max(5, hubLo) : hubLo + .3, mid = P.H * .5 - bl * .62, clip = nb > 1;
    let y0 = P.H > 60 ? mid : min(hubHi + 5, mid); y0 = max(low, y0);
    if (!clip && fits(y0) < 4) { let best = y0, c = fits(y0); for (let y = y0; y <= mid; y += .5) { const f = fits(y); if (f > c + .05) { c = f; best = y; } if (c >= 4) break; } y0 = best; }
    const square = S.sec.kind === 'poly' && S.sec.n <= 4;
    frameKind = st.frame === 'handle' || st.frame === 'cross' ? st.frame : !square && P.rTop * 2 <= HANDLE_MAX && P.H <= SHORT_MAX ? 'handle' : 'cross';
    const line = (a, y1, y2, q) => { const o = [], n = max(1, ceil(abs(y2 - y1) / 2)); for (let k = 0; k <= n; k++) { const y = lerp(y1, y2, k / n); o.push(at(a, q, y)); } return o; };
    let last = y0 - 5;
    if (clip) { // несколько ламп: патроны сбоку на общей стойке
      const q = B.r + .8, aB = a0 + PI / 4;
      for (let i = 0; i < nb; i++) { const y = max(hubHi + 5, P.H * (i + .5) / nb - bl * .62), c = at(aB, q, y); fitBulb(c[0], y, c[2]); tube(soc, [at(aB, 0, y - 3), at(aB, q, y - 3)], .45, 10); last = max(last, y - 2.4); }
    } else fitBulb(axis(y0 + P.yMin), y0);
    lathe(soc, [[0, hubLo], [1.9, hubLo], [2.1, hubLo + .2], [2.1, hubHi - .2], [1.9, hubHi], [0, hubHi]], up([axis(botY + P.yMin), 0, 0]), 32);
    if (last > hubHi && !(clip && frameKind === 'cross')) tube(soc, line(a0, hubHi - .1, last + .1, 0), .5, 10);

    for (const a of angs) ring1(a, botY, qRing(a));
    // крючок: плечо от ступицы к колечку и вниз сквозь него
    const arm = (a, y, yr, q) => frameLen += addWire(fr, bend([at(a, 1, y), at(a, q, y), at(a, q, yr - .6)], .5), wr);
    const legged = st.kind === 'wire', two = [a0, a0 + PI], near = a => angs.some(b => abs(cos((a - b) / 2)) > .9999);
    if (frameKind === 'handle') {
      for (const a of two) { if (!near(a)) ring1(a, botY, qRing(a)); arm(a, yF, botY, qRing(a)); }
      if (!legged) for (const a of angs) if (!two.some(b => abs(cos((a - b) / 2)) > .9999)) arm(a, yF, botY, qRing(a));
      handle = clamp(P.rTop * .32, 1.5, 2.8); const qT = a => hoop(a, true) - hr - wr - .05;
      const side = a => { // от ступицы вверх вдоль бумаги, плечо под верхним обручем, затем ручка
        const q0 = min(qLeg(a) - rk - wr - .25, inner(a, yF)), ys = topY - 1.1, q1 = max(qT(a), min(qT(a) + 1.2, inner(a, ys))), N = 40, d = dir(a), f = y => lerp(q0, q1, (y - yF) / (ys - yF)); let hull = [], straight = S.sec.bend || S.sec.wave;
        // у изогнутой лампы рама остаётся прямой, пока помещается между лампочкой и бумагой
        for (let k = 1; straight && k < N; k++) { const y = lerp(yF, ys, k / N), x = axis(y + P.yMin), u = f(y) - x * d[0], r = inner(a, y), v = x * d[1]; if (v * v > r * r || u > sqrt(r * r - v * v) || u < min(f(y), B.r + 1)) straight = false; }
        if (straight) { const w = y => up([f(y) * d[0], y, f(y) * d[1]]); return [at(a, 1, yF), w(yF), w(ys), at(a, qT(a), topY), up([qT(a) * .8 * d[0], topY + handle, qT(a) * .8 * d[1]])]; }
        for (let k = 0; k <= N; k++) { // прямая проволока, огибающая узкие места
          const y = lerp(yF, ys, k / N), p = [k === 0 ? q0 : k === N ? q1 : inner(a, y), y];
          while (hull.length > 1) { const [u, v] = hull.slice(-2); if ((v[0] - u[0]) * (p[1] - u[1]) < (p[0] - u[0]) * (v[1] - u[1])) break; hull.pop(); }
          hull.push(p);
        }
        const up1 = []; hull.forEach(([q, y], i) => { if (i) { const [u, v] = hull[i - 1], n = S.sec.bend || S.sec.wave ? max(1, ceil((y - v) / 2)) : 1; for (let k = 1; k < n; k++) up1.push(at(a, lerp(u, q, k / n), lerp(v, y, k / n))); } up1.push(at(a, q, y)); });
        return [at(a, 1, yF), ...up1, at(a, qT(a), topY), up([axis(topY + P.yMin) + qT(a) * .8 * d[0], topY + handle, qT(a) * .8 * d[1]])];
      };
      frameLen += addWire(fr, bend([...side(two[0]), ...side(two[1]).reverse()], .6), wr, 10);
    } else {
      if (!legged) for (const a of angs) arm(a, yF, botY, qRing(a));
      // стойка идёт рядом с лампочкой, над ней возвращается на ось; сверху крест с четырьмя колечками
      const aR = a0 + PI / 4, off = clip ? 0 : B.r + .9, yT = topY + .45, free = bulbTop + 3 < topY - 1, qC = clip || free ? 0 : off, pts = [];
      if (off) pts.push(at(aR, 1, yF), ...line(aR, yF, free ? bulbTop + .8 : yT + 3, off)); else pts.push(...line(aR, hubHi - .1, yT + 3, 0));
      if (off && free) pts.push(...line(aR, bulbTop + 3, yT + 3, 0));
      handle = yT + 3 - topY; frameLen += addWire(fr, bend(pts, .7), .26, 10);
      const C = at(aR, qC, yT); lathe(soc, [[0, -.9], [.6, -.9], [.6, -.25], [1.7, -.25], [1.7, .25], [.6, .25], [0, .25]], C, 28);
      for (let i = 0; i < 4; i++) { const a = (square ? a0 + tw * topY / P.H : a0) + TAU * i / 4, q = hoop(a, true) + .25 - R0; ring1(a, topY, q); const e = at(a, q, yT); frameLen += addWire(fr, bend([C, e, [e[0], e[1] - 1.1, e[2]]], .4), wr); }
    }
    hub.low = min(hubLo, clip ? hubLo : y0 - 5);
  }
  out.push(fr); if (rg.pos.length) out.push(rg);
  out.push(soc, glass);

  // опора
  const sm = new Mesh('stand', st.mat, true), cord = new Mesh('cord', 'cord'), hw = new Mesh('cord_parts', 'cordparts');
  const xb = axis(P.yMin), rB = P.rBot, info = { legLen: 0, foot: rB, legs: 0 }, h = Y0;
  let start = null;
  if (S.type !== 'ceiling') {
    const kind = st.kind, rk = st.d / 20;
    if (kind === 'wire') {
      const ball = max(.45, rk * 2); // шарик на конце ножки
      for (const a of hub.angs) {
        const q = hub.qLeg(a), f = at0(hub.at(a, max(2, q + st.splay), 0), ball);
        info.legLen += addWire(sm, bend([f, hub.at(a, q, hub.yL), hub.at(a, 1, hub.yL)], max(.8, rk * 2.5)), rk, 12);
        lathe(sm, Array.from({ length: 13 }, (_, k) => [ball * sin(PI * k / 12), -ball * cos(PI * k / 12)]), f, 20);
      }
      info.ball = ball;
      info.foot = rB + st.splay; info.legs = st.n;
    } else if (kind === 'wood') {
      const R = rB + .8, t = clamp(rk * 2.2, 1, 3);
      lathe(sm, [[R - 2, h - t], [R, h - t], [R, h], [R - 2, h], [R - 2, h - t]], [xb, 0, 0], 56);
      for (let i = 0; i < st.n; i++) { const a = TAU * i / st.n + .5, r1 = R - 1.2, r2 = r1 + st.splay, pts = [0, 1].map(k => [xb + lerp(r1, r2, k) * cos(a), lerp(h - t * .3, 0, k), lerp(r1, r2, k) * sin(a)]); info.legLen += hypot(...sub(pts[0], pts[1])); tube(sm, pts, u => lerp(rk * 1.5, rk * .9, u), 18); }
      info.foot = R + st.splay; info.legs = st.n;
    } else if (kind === 'post') {
      const br = st.base / 2, bh = { disc: 1.2, dome: br * .62, drum: br * .8, stone: br * .72 }[st.shape];
      const pr = { disc: [[0, 0], [br - .2, 0], [br, .2], [br, 1], [br - .2, 1.2], [0, 1.2]], dome: [[0, 0], ...Array.from({ length: 12 }, (_, i) => { const a = i / 11 * PI / 2; return [br * cos(a) ** .7, bh * sin(a)]; })], drum: [[0, 0], [br - .3, 0], [br, .3], [br, bh - .5], [br - .5, bh], [0, bh]], stone: [[0, 0], [br * .72, 0], [br * .93, bh * .16], [br, bh * .42], [br * .93, bh * .68], [br * .7, bh * .9], [br * .35, bh], [0, bh * 1.01]] }[st.shape];
      const bm = new Mesh('base', st.shape === 'stone' ? 'stone' : st.shape === 'drum' ? 'wood' : st.mat);
      lathe(bm, pr, [xb, 0, 0], 64, st.shape === 'stone' ? (a, t) => 1 + .07 * sin(a * 2 + 1 + t) + .04 * sin(a * 3 + t * 4) : null); out.push(bm);
      info.legLen = addWire(sm, [[xb, bh * .9, 0], [xb, h * .5 + bh * .5, 0], [xb, h + hub.low + .2, 0]], rk, 18);
      info.foot = br; info.legs = 1; start = [xb, .25, -br * .97];
    } else if (kind === 'cross') {
      const R = rB + st.splay, t = max(.8, rk * 1.4);
      for (const a of [PI / 4, 3 * PI / 4]) box(sm, [xb, h / 2, 0], [R, h / 2, t], a);
      sm.smooth = false; info.legLen = R * 4; info.foot = R; info.legs = 2;
    }
    if (sm.pos.length) out.push(sm);
  }

  // провод
  const cd = S.cord, rc = .3; let cordLen = 0;
  if (cd.on) {
    if (dn) {
      cordLen = addWire(cord, [up([axis(S.pts[0].y), topY, 0]), up([axis(S.pts[0].y) * .5, (topY + P.H + S.drop) / 2, 0]), [0, -.5, 0]].map((p, i) => i === 1 ? [axis(S.pts[0].y) * .5, p[1], 0] : p), rc, 10);
      lathe(hw, [[0, -3], [.6, -3], [4.6, -2.4], [5, -2], [5, 0], [0, 0]], [0, 0, 0], 40);
    } else {
      const pts = [];
      if (start) pts.push([xb, start[1], start[2] + 1.5], start);
      else if (st.kind === 'none') pts.push([xb, .3, -rB * cz * .6], [xb, .3, -rB * cz * 1.02]);
      else for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push([xb - 1.2 * sin(PI * t / 2), lerp(h + (st.kind === 'wire' ? hub.low : 0), rc, 1 - (1 - t) ** 1.6), -t * t * 5]); }
      // по полу: плавная дуга до розетки, лишняя длина лежит бухтой
      const p0 = pts[pts.length - 1], tx = xb + max(P.rMax, info.foot) + 21, tz = min(p0[2] - 4, -P.rMax * cz * .55 - 6);
      let fit = 1; const arc = f => { const X = lerp(p0[0], tx, f), Z = lerp(p0[2], tz, f), d = hypot(X - p0[0], Z - p0[2]), o = []; for (let i = 0; i <= 80; i++) { const t = i / 80, a = 2 * t ** 3 - 3 * t * t + 1, b = t ** 3 - 2 * t * t + t, e = 1 - a, g = t ** 3 - t * t; o.push([a * p0[0] + e * X + g * d * .9, 0, a * p0[2] + e * Z - b * d * .7]); } return o; };
      const plen = o => { let l = 0; for (let i = 1; i < o.length; i++) l += hypot(o[i][0] - o[i - 1][0], o[i][2] - o[i - 1][2]); return l; };
      while (fit > .2 && plen(arc(fit)) > cd.len) fit -= .04;
      const way = arc(fit), extra = cd.len - plen(way), turns = extra < 24 ? 0 : clamp(round(extra / 52), 1, 6), cr2 = turns ? extra / turns / TAU : 0, km = 46;
      let line = way.slice(0, km + 1).map(p => [p[0], rc, p[2]]);
      if (turns) {
        const c = way[km], n = way[km + 1], h = unit([n[0] - c[0], 0, n[2] - c[2]]), side = [h[2], 0, -h[0]], M = turns * 40;
        for (let i = 1; i <= M; i++) { const u = i / 40, a = u * TAU, R = cr2 * (1 + .07 * sin(u * 2.1)), sh2 = .75 * sin(u * 1.7); line.push([c[0] + h[0] * (R * sin(a) + sh2) + side[0] * R * (1 - cos(a)), rc + min(1, u) * .1 + u * .5, c[2] + h[2] * (R * sin(a) + sh2) + side[2] * R * (1 - cos(a))]); }
      }
      const y0 = line[line.length - 1][1], last = way[80], tail = way.slice(km + 1); let run = 0, prev = way[km];
      for (const p of tail) { run += hypot(p[0] - prev[0], p[2] - prev[2]); prev = p; const rest = hypot(last[0] - p[0], last[2] - p[2]), lift = clamp(1 - (rest - 2) / 9, 0, 1), d = clamp(run / 9, 0, 1); line.push([p[0], lerp(y0, rc, d * d * (3 - 2 * d)) + 1.6 * lift * lift * (3 - 2 * lift), p[2]]); }
      while (line.length > 4 && hypot(line[line.length - 1][0] - last[0], line[line.length - 1][2] - last[2]) < 1.7) line.pop();
      // равный шаг, чтобы сетка трубки была ровной
      const even = [line[0]]; let acc = 0; for (let i = 1; i < line.length; i++) { const l = hypot(...sub(line[i], line[i - 1])); acc += l; if (acc >= .9 || i === line.length - 1) { even.push(line[i]); acc = 0; } }
      const g0 = pts.length; pts.push(...even.slice(1)); cordLen = addWire(cord, pts, rc, 10); info.outlet = [last[0], last[2]];
      const ot = new Mesh('outlet', 'brass'), O = [last[0], 0, last[2]];
      lathe(ot, [[0, 0], [5, 0], [5, .22], [4.75, .42], [0, .42]], O, 48); out.push(ot);
      lathe(hw, [[0, .42], [2.35, .42], [2.35, .7], [1.95, .8], [1.9, 2.7], [1.6, 3.1], [0, 3.15]], O, 32);
      const e = pts[pts.length - 1], q = unit([last[0] - e[0], 0, last[2] - e[2]]);
      tube(hw, [[e[0] - q[0] * 1.6, e[1] - .1, e[2] - q[2] * 1.6], [e[0], e[1], e[2]], [last[0] - q[0] * 1.2, 1.9, last[2] - q[2] * 1.2]], u => [.42, .6, .85][round(u * 2)], 14);
      let k = g0 + 1, w = 0; const want = min(20, plen(way.slice(0, km)) * .55); while (k < pts.length - 4 && w < want) { w += hypot(...sub(pts[k + 1], pts[k])); k++; }
      const c = pts[k], d = unit(sub(pts[k + 1], c));
      tube(hw, [[c[0] - d[0] * 3, .75, c[2] - d[2] * 3], [c[0] - d[0] * 2.4, .75, c[2] - d[2] * 2.4], [c[0] + d[0] * 2.4, .75, c[2] + d[2] * 2.4], [c[0] + d[0] * 3, .75, c[2] + d[2] * 3]], u => u > .1 && u < .9 ? 1.05 : .6, 16);
    }
    out.push(cord, hw);
  }
  const mm = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (let i = 0; i < paper.pos.length; i++) { const k = i % 3; mm[k] = min(mm[k], paper.pos[i]); mm[k + 3] = max(mm[k + 3], paper.pos[i]); }
  if (!dn) mm[4] = max(mm[4], Y0 + topY + handle + .2);
  return { meshes: out, frameKind, rings, hoopTop: Y0 + topY, hoopBot: Y0 + botY, bulbOut: !dn && bulbTop > topY + handle,  rec: REC, sh, rb, lights, Y0, shadeBox: mm, ribLen, hoopLen, frameLen, cordLen, ...info };
}

/* ---------- Материалы и проверки ---------- */
export function bom(S, G) {
  const { sh, rb } = G, { P } = sh, L = P.L, pp = S.paper, N = pp.strips, n = 120, W = [];
  let area = 0, wMax = 0;
  for (let j = 0; j <= n; j++) { const w = sh.perim(L * j / n) / N; W.push(w); wMax = max(wMax, w); area += w * N * L / n * (j && j < n ? 1 : .5); }
  const lap = pp.lap / 10, hem = 1.5, ex = 1 + pp.crumple * (rb.count ? .08 : .28);
  const net = area * ex, cut = net + N * L * ex * lap + hem * (W[0] + W[n]) * N;
  const sl = L * ex + 2 * hem, sw = wMax * ex + lap, across = floor(pp.sheetW / sw);
  let sheets = NaN;
  if (across >= 1) { const along = floor(pp.sheetL / sl); if (along) sheets = ceil(N / (across * along)); else { const pcs = ceil((sl - lap) / (pp.sheetL - lap)); sheets = ceil(N * pcs / across); } }
  // зазор от колбы до бумаги
  const B = BULBS[S.bulb.shape], bl = B.prof[B.prof.length - 1][1]; let clear = 1e9;
  for (const l of G.lights) { const c = [l[0], l[1] - G.Y0, l[2]]; for (let j = 0; j <= 60; j++) for (let i = 0; i < 24; i++) { const p = sh.pos(TAU * i / 24, L * j / 60), dy = max(0, abs(p[1] - c[1]) - bl * .5); clear = min(clear, hypot(p[0] - c[0], dy, p[2] - c[2]) - B.r); } }
  const open = 2 * max(P.rTop, P.rBot), tot = S.type === 'ceiling' ? P.H : G.shadeBox[4], lm = round(clamp(area / 1e4 * 900 + 250, 250, 2600) / 50) * 50, W1 = lm / S.bulb.n / 100;
  const T = [];
  T.push(clear < 1 ? [2, 'The bulb touches the paper or sticks out of the form. Use a smaller bulb or widen the neck'] : clear < 4 ? [1, `${clear.toFixed(1)} cm between bulb and paper. Aim for at least 4 cm and use LED only`] : [0, `${clear.toFixed(1)} cm between bulb and paper`]);
  T.push(open < B.r * 2 + 1 ? [2, `The bulb will not fit through the ${open.toFixed(0)} cm opening`] : [0, `The bulb fits through the ${open.toFixed(0)} cm opening`]);
  const pass = 2 * P.rMin * S.open / 2 / minR(S);
  T.push(pass < S.open - .2 ? [2, `The narrowest passage is ${pass.toFixed(0)} cm, less than the ${S.open} cm minimum. The mould may not come out and warm air may not escape`] : [0, `The narrowest passage is ${pass.toFixed(0)} cm, enough for the mould and warm air`]);
  if (G.bulbOut) T.push([2, 'The bulb sticks out of the top opening. Use a smaller bulb or a taller form']);
  T.push(across < 1 ? [2, `A ${sw.toFixed(0)} cm strip is wider than the sheet. Add more strips`] : sw > 16 && S.sec.kind !== 'poly' ? [1, `${sw.toFixed(0)} cm strips are wide for a curved form, the paper will pucker`] : [0, `${sw.toFixed(1)} cm strips will follow the form`]);
  if (rb.count) T.push(S.ribs.gap > 6 ? [1, `A ${S.ribs.gap} cm rib spacing is wide, the paper will sag`] : [0, `A ${rb.gap.toFixed(1)} cm rib spacing holds the paper`]);
  else T.push([1, 'Without ribs only the hoops and stretcher hold the form. Use paper above 60 g/m²']);
  if (S.type !== 'ceiling') { const k = G.foot / tot; T.push(k < .1 ? [2, `A ${(G.foot * 2).toFixed(0)} cm footprint is too small for ${tot.toFixed(0)} cm of height, the lamp will tip over`] : k < .16 ? [1, 'The footprint is narrow, add weight at the bottom'] : [0, 'The footprint is wide enough']); }
  return { area, net, cut, W, wMax, sw, sl, sheets, across, N, lap, hem, ex, clear, lm, watt: W1, H: tot, D: G.shadeBox[3] - G.shadeBox[0], rib: G.ribLen * 1.1, ribNet: G.ribLen, hoop: G.hoopLen, wire: G.frameLen, grams: cut / 1e4 * pp.gsm, checks: T };
}

/* ---------- Выкройка 1:1, SVG в миллиметрах ---------- */
export function pattern(S, G, b, forFile = true) {
  const { sh, rb } = G, P = sh.P, L = P.L, n = b.W.length - 1, k = 10, hw = j => (b.W[j] * b.ex + b.lap) / 2 * k, X = b.sw / 2 * k, le = L * b.ex * k, hem = b.hem * k;
  const y = j => hem + le * j / n; let l = '', r = '';
  for (let j = 0; j <= n; j++) { l += `${(X - hw(j)).toFixed(1)},${y(j).toFixed(1)} `; r = `${(X + hw(j)).toFixed(1)},${y(j).toFixed(1)} ` + r; }
  const strip = `M${(X - hw(0)).toFixed(1)},0 L${l}L${(X - hw(n)).toFixed(1)},${(le + 2 * hem).toFixed(1)} L${(X + hw(n)).toFixed(1)},${(le + 2 * hem).toFixed(1)} L${r}L${(X + hw(0)).toFixed(1)},0Z`;
  let lines = ''; const marks = [];
  if (rb.si) for (let i = 1; i < rb.n; i++) marks.push(rb.si(i, 0)); else if (rb.count) for (let i = 1; i < rb.count; i++) marks.push(i * rb.gap);
  for (const s of marks) { const j = clamp(round(s / L * n), 0, n); lines += `M${(X - hw(j)).toFixed(1)},${(hem + s * b.ex * k).toFixed(1)}H${(X + hw(j)).toFixed(1)}`; }
  // пластина формы с пазами под рёбра
  const nt = max(1.5, S.ribs.d), Rm = P.rMax * k, x0 = max(4, P.rMin * k * .5); let o = [];
  for (let j = 0; j <= 200; j++) { const p = P.at(L * j / 200), yy = (P.yMax - p.y) * k; o.push([p.r * k, yy]); }
  const plate = 'M' + o.concat([[x0, o[200][1]], [x0, o[0][1]]]).map(p => p.map(v => v.toFixed(1)).join(',')).join('L') + 'Z';
  let notch = ''; for (const s of marks) { const p = P.at(s), x = p.r * k, yy = (P.yMax - p.y) * k, tx = -p.ny * nt / 2, ty = -p.nr * nt / 2; const q = (u, v) => `${(x + tx * u - p.nr * v).toFixed(1)},${(yy + ty * u + p.ny * v).toFixed(1)}`; notch += `M${q(-1, 0)}L${q(-1, nt)}L${q(1, nt)}L${q(1, 0)}`; }
  const x2 = b.sw * k + 40, TW = x2 + Rm + 10, TH = max(le + 2 * hem, P.H * k) + 24;
  const css = forFile ? 'fill="none" stroke="#111" stroke-width=".4"' : 'class="cutline"', thin = forFile ? 'fill="none" stroke="#a33" stroke-width=".25"' : 'class="ribline"';
  return { w: TW, h: TH, svg: `<svg xmlns="http://www.w3.org/2000/svg" ${forFile ? `width="${TW.toFixed(1)}mm" height="${TH.toFixed(1)}mm"` : 'role="img" aria-label="Paper strip and mould plate pattern"'} viewBox="-5 -5 ${(TW + 10).toFixed(1)} ${(TH + 5).toFixed(1)}"><path d="${strip}" ${css}/><path d="${lines}" ${thin}/><g transform="translate(${x2},0)"><path d="${plate}" ${css}/><path d="${notch}" ${thin}/></g>${forFile ? `<g font-family="Arial" font-size="7" fill="#111"><text x="0" y="${(TH - 8).toFixed(1)}">Paper strip, cut ${b.N}</text><text x="${x2}" y="${(TH - 8).toFixed(1)}">Mould plate</text></g>` : ''}</svg>` };
}

/* ---------- OBJ с четырёхугольниками ---------- */
export function toOBJ(G, scale, up = 'y') {
  let v = '# Paper Light\nmtllib lamp.mtl\n', off = 1, toff = 1; const parts = [v];
  for (const m of G.meshes) {
    const n = m.pos.length / 3, L = [], map = new Int32Array(n); let c = 0;
    for (let i = 0; i < n; i++) { const w = m.weld ? m.weld(i) : i; if (w !== i) { map[i] = map[w]; continue; } map[i] = c++; const [x, y, z] = [m.pos[i * 3] * scale, m.pos[i * 3 + 1] * scale, m.pos[i * 3 + 2] * scale]; L.push(up === 'z' ? `v ${x.toFixed(4)} ${(-z).toFixed(4)} ${y.toFixed(4)}` : `v ${x.toFixed(4)} ${y.toFixed(4)} ${z.toFixed(4)}`); }
    for (let i = 0; i < n; i++) L.push(`vt ${m.uv[i * 2].toFixed(5)} ${m.uv[i * 2 + 1].toFixed(5)}`);
    L.push(`o ${m.name}`, `g ${m.name}`, `usemtl ${m.mat}`, m.smooth ? 's 1' : 's off');
    for (const q of m.quads) L.push('f ' + q.map(i => `${map[i] + off}/${i + toff}`).join(' '));
    off += c; toff += n; parts.push(L.join('\n') + '\n');
  }
  return parts.join('');
}

/* ---------- ZIP без сжатия ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function zip(files) {
  const enc = new TextEncoder(), out = [], dir = []; let pos = 0;
  for (const [name, data] of files) {
    const d = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data), nm = enc.encode(name); let c = ~0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); c = ~c >>> 0;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
    const e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true); e.setUint16(14, 33, true); e.setUint32(16, c, true); e.setUint32(20, d.length, true); e.setUint32(24, d.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, pos, true);
    out.push(h.buffer, nm, d); dir.push(e.buffer, nm); pos += 30 + nm.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.byteLength, 0), z = new DataView(new ArrayBuffer(22)); z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, size, true); z.setUint32(16, pos, true);
  return new Blob([...out, ...dir, z.buffer], { type: 'application/zip' });
}

/* ---------- Библиотека форм ---------- */
const pt = a => a.map(([r, y, c]) => ({ r, y, c: !!c }));
const ball = (R, k, open) => { const a0 = Math.asin(open / R); return Array.from({ length: 9 }, (_, i) => { const a = a0 + (PI - 2 * a0) * i / 8; return [+(R * sin(a)).toFixed(1), +(R * k * (1 + cos(a))).toFixed(1)]; }); };
export const DEF = { open: 10,
  name: 'Lamp', type: 'table', drop: 60, pts: [],
  sec: { kind: 'round', n: 6, soft: .3, oval: 1, twist: 0, bend: 0, wave: 0 },
  ribs: { mode: 'spiral', gap: 1.6, d: 1.6, dark: .6 },
  paper: { color: '#f6efe0', crumple: .25, crease: 1, sag: .5, strips: 12, lap: 5, gsm: 40, sheetW: 63, sheetL: 93, fiber: .5, print: 'none', ink: '#b8402a', size: .4 },
  stand: { kind: 'wire', h: 8, n: 4, splay: 2, d: 4, mat: 'black', base: 18, shape: 'disc', frame: 'auto' },
  cord: { on: true, len: 180, color: '#1c1b1a' }, bulb: { shape: 'a60', n: 1, K: 2700 }
};
const mk = (name, type, pts, o = {}) => { const s = structuredClone(DEF); Object.assign(s, { name, type, pts: pt(pts) }); for (const k in o) typeof o[k] === 'object' ? Object.assign(s[k], o[k]) : s[k] = o[k]; return s; };
export const PRESETS = [
  mk('Pebble', 'table', [[6.1, 34], [17, 31], [25, 20], [22, 7], [9, 0]], { sec: { oval: .82, bend: 0, wave: -2 }, ribs: { mode: 'free', gap: 1.7 }, paper: { crumple: .4, strips: 14 }, stand: { kind: 'wire', h: 9, n: 4, splay: 2 } }),
  mk('Full Moon', 'ceiling', ball(27, .97, 6), { ribs: { gap: 1.4 }, paper: { strips: 16, crumple: .15 }, drop: 50 }),
  mk('Drum', 'table', [[8, 30], [19, 28.5, 1], [20.5, 15], [19, 1.5, 1], [8, 0]], { ribs: { mode: 'rings', gap: 2 }, stand: { kind: 'wood', h: 13, n: 3, splay: 3, d: 14, mat: 'wood' }, paper: { strips: 14 } }),
  mk('Pumpkin', 'table', [[6.6, 27], [15, 26], [25, 15], [19, 3], [9, 0]], { sec: { kind: 'lobe', n: 9, soft: .25 }, ribs: { mode: 'rings', gap: 1.5 }, paper: { strips: 18, crumple: .3, color: '#f3dfba' }, stand: { kind: 'none' } }),
  mk('Flat Stone', 'ceiling', [[7, 22], [26, 18], [40, 10], [27, 3], [9, 0]], { ribs: { mode: 'free', gap: 1.9 }, sec: { oval: .86 }, paper: { strips: 22, crumple: .35 }, drop: 45 }),
  mk('Crumple', 'table', [[6, 33], [18, 31], [24, 18], [19, 4], [9, 0]], { ribs: { mode: 'none' }, sec: { kind: 'poly', n: 5, soft: .7, wave: 2 }, paper: { crumple: .95, strips: 10, gsm: 70 }, stand: { kind: 'post', h: 15, base: 17, shape: 'stone', d: 10 } }),
  mk('Spindle', 'floor', [[5, 118], [13, 92], [20, 52], [15, 18], [7, 0]], { sec: { bend: 4, wave: 5 }, ribs: { mode: 'free', gap: 2.3, d: 2 }, paper: { strips: 12, crumple: .35 }, stand: { kind: 'wire', h: 16, n: 4, splay: 8, d: 6 }, bulb: { n: 2 } }),
  mk('Crystal', 'table', [[6, 46], [19, 33, 1], [14, 9, 1], [7, 0]], { sec: { kind: 'poly', n: 6, soft: .05 }, ribs: { mode: 'rings', gap: 2.4 }, paper: { strips: 6, crumple: .15, sheetW: 63 }, stand: { kind: 'cross', h: 6, splay: 4, d: 12, mat: 'wood' } }),
  mk('Twisted Tower', 'floor', [[13, 126], [15, 122, 1], [14, 62], [16, 4, 1], [13, 0]], { sec: { kind: 'poly', n: 4, soft: .22, twist: 110 }, ribs: { mode: 'rings', gap: 2.6, d: 2 }, paper: { strips: 8, crumple: .2 }, stand: { kind: 'cross', h: 7, splay: 3, d: 14, mat: 'wood' }, bulb: { n: 3 } }),
  mk('Three Beads', 'ceiling', [[5, 84], [15, 74], [15, 66], [7, 57, 1], [19, 45], [19, 35], [7, 25, 1], [13, 16], [12, 7], [5, 0]], { ribs: { gap: 1.7 }, paper: { strips: 12, crumple: .2 }, drop: 40, bulb: { shape: 'candle', n: 3 } }),
  mk('Mushroom', 'table', [[5, 21], [17, 18], [26, 9], [25, 3], [18, 0, 1], [9, 1]], { ribs: { gap: 1.3 }, paper: { strips: 18, crumple: .2 }, stand: { kind: 'post', h: 30, base: 18, shape: 'dome', d: 14 } }),
  mk('Sail', 'floor', [[10, 74], [22, 62], [25, 36], [14, 12], [10, 0]], { sec: { oval: .5, bend: -7 }, ribs: { mode: 'free', gap: 2.4, d: 2 }, paper: { strips: 14, crumple: .4 }, stand: { kind: 'post', h: 62, base: 28, shape: 'disc', d: 14 } })
];

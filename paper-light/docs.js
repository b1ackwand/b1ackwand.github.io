// Документация лампы: листы A4 в две краски. Один набор примитивов уходит и в SVG (просмотр), и в векторный PDF.
import * as E from './engine.js';
const { PI, sin, cos, min, max, abs, hypot, round, ceil } = Math, TAU = PI * 2, W = 210, H = 297;
export const INKS = { Persimmon: '#d5472a', Indigo: '#2c4a78', Moss: '#54683c', Soot: '#2b2825' };
const PAPER = '#faf5ea', FONT = { serif: 'Tinos,"Times New Roman",Times,serif', sans: 'Arial,Helvetica,sans-serif', bold: 'Arial,Helvetica,sans-serif' };
const mc = document.createElement('canvas').getContext('2d');
const width = (s, size, f) => { mc.font = `${f === 'bold' ? 'bold ' : ''}100px ${FONT[f]}`; return mc.measureText(s).width / 100 * size; };
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', LAT = 'a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch  y  e yu ya'.split(' ');
// стандартные шрифты PDF знают только латиницу
export const latin = s => [...String(s)].map(c => { const i = RU.indexOf(c.toLowerCase()); if (i < 0) return c; const l = LAT[i]; return c === c.toLowerCase() ? l : l.charAt(0).toUpperCase() + l.slice(1); }).join('').replace(/⌀\s?/g, 'Diam. ').replace(/’/g, "'").replace(/[^\x20-\x7e\xa0-\xff]/g, '');

const wrap = (s, w, size, f = 'serif') => { const o = []; let l = ''; for (const k of latin(s).split(' ')) { if (l && width(l + ' ' + k, size, f) > w) { o.push(l); l = k; } else l = l ? l + ' ' + k : k; } return [...o, l]; };
class Sheet {
  constructor() { this.ops = []; }
  rect(x, y, w, h, fill = 'ink') { this.ops.push({ t: 'p', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, close: 1 }); }
  poly(pts, o = {}) { if (pts.length > 1) this.ops.push({ t: 'p', pts, stroke: 'ink', w: .25, ...o }); }
  line(x1, y1, x2, y2, o) { this.poly([[x1, y1], [x2, y2]], o); }
  circle(x, y, r, o) { this.poly(Array.from({ length: 48 }, (_, i) => [x + r * cos(TAU * i / 48), y + r * sin(TAU * i / 48)]), { close: 1, ...o }); }
  text(x, y, s, o = {}) { const q = { size: 3.4, font: 'serif', col: 'ink', anchor: 0, rot: 0, ...o }; s = latin(s); const w = width(s, q.size, q.font) * q.anchor, a = q.rot * PI / 180; this.ops.push({ t: 't', s, x: x - w * cos(a), y: y - w * sin(a), ...q }); }
  para(x, y, s, w, o = {}) { const size = o.size || 3.4, f = o.font || 'serif', lh = size * 1.36; let l = ''; for (const k of latin(s).split(' ')) { if (l && width(l + ' ' + k, size, f) > w) { this.text(x, y, l, o); y += lh; l = k; } else l = l ? l + ' ' + k : k; } this.text(x, y, l, o); return y + lh; }
}
export function svg(sh, ink, dims = true) {
  const C = { ink, paper: PAPER }, n = v => +v.toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ${dims ? `width="${W}mm" height="${H}mm"` : 'role="img" aria-label="Documentation sheet"'}><rect width="${W}" height="${H}" fill="${PAPER}"/>` + sh.ops.map(o => o.t === 'p' ? `<path d="M${o.pts.map(p => n(p[0]) + ' ' + n(p[1])).join('L')}${o.close ? 'Z' : ''}" fill="${o.fill ? C[o.fill] : 'none'}"${o.stroke && !(o.fill && !o.w) ? ` stroke="${C[o.stroke]}" stroke-width="${o.w}" stroke-linejoin="round" stroke-linecap="round"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}` : ''}/>` : `<text x="${n(o.x)}" y="${n(o.y)}" font-size="${o.size}" font-family="${esc(FONT[o.font])}"${o.font === 'bold' ? ' font-weight="700"' : ''} fill="${C[o.col]}"${o.rot ? ` transform="rotate(${o.rot} ${n(o.x)} ${n(o.y)})"` : ''}>${esc(o.s)}</text>`).join('') + '</svg>';
}
export function pdf(sheets, ink, title) {
  const rgb = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '), C = { ink: rgb(ink), paper: rgb(PAPER) }, K = 72 / 25.4, n = v => +v.toFixed(3), str = s => '(' + s.replace(/[\\()]/g, '\\$&') + ')';
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', '', ...['Times-Roman', 'Helvetica', 'Helvetica-Bold'].map(f => `<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`), `<</Title${str(latin(title))}/Creator(Paper Light)>>`], F = { serif: 'F1', sans: 'F2', bold: 'F3' }, kids = [];
  for (const sh of sheets) {
    let c = `${n(K)} 0 0 ${n(-K)} 0 ${n(H * K)} cm 1 J 1 j ${C.paper} rg 0 0 ${W} ${H} re f\n`;
    for (const o of sh.ops) {
      if (o.t === 'p') { const st = o.stroke && o.w, fl = o.fill; c += (fl ? C[o.fill] + ' rg ' : '') + (st ? `${C[o.stroke]} RG ${o.w} w [${o.dash || ''}] 0 d ` : '') + o.pts.map((p, i) => `${n(p[0])} ${n(p[1])} ${i ? 'l' : 'm'}`).join(' ') + (o.close ? ' h' : '') + (fl && st ? ' B' : fl ? ' f' : ' S') + '\n'; }
      else { const a = o.rot * PI / 180; c += `BT /${F[o.font]} ${o.size} Tf ${C[o.col]} rg ${n(cos(a))} ${n(sin(a))} ${n(sin(a))} ${n(-cos(a))} ${n(o.x)} ${n(o.y)} Tm ${str(o.s)} Tj ET\n`; }
    }
    const id = obj.length + 1; kids.push(`${id} 0 R`);
    obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n(W * K)} ${n(H * K)}]/Resources<</Font<</F1 3 0 R/F2 4 0 R/F3 5 0 R>>>>/Contents ${id + 1} 0 R>>`, `<</Length ${c.length}>>stream\n${c}\nendstream`);
  }
  obj[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`;
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const at = [];
  obj.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${obj.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}

/* ---------- Чертёж лампы линиями, сантиметры ---------- */
// view: 'front' | 'side' | 'plan'
// часть линии выше (sg = 1) или ниже (sg = -1) уровня y, с точкой на самом уровне
function cutY(pts, y, sg) {
  const o = []; pts.forEach((p, i) => {
    const q = pts[i - 1]; if (q && (q[1] - y) * (p[1] - y) < 0) { const t = (y - q[1]) / (p[1] - q[1]); o.push(q.map((v, j) => v + (p[j] - v) * t)); }
    if ((p[1] - y) * sg > 0) o.push(p);
  }); return o;
}
export function draw(S, G, view, { shade = 'full', parts = true, inner = false } = {}) {
  const { sh, rb } = G, L = sh.P.L, out = [], Y0 = G.Y0, N = S.paper.strips, axisOf = p => sh.axis(p[1] + sh.P.yMin);
  const pr = view === 'front' ? p => [p[0], p[1]] : view === 'side' ? p => [-p[2], p[1]] : p => [p[0], -p[2]];
  const front = view === 'front' ? p => p[2] : view === 'side' ? p => p[0] - axisOf(p) : null;
  const wide = sh.P.R.indexOf(sh.P.rMax) / sh.P.M * L;
  const runs = (pts, w) => { let r = []; const fl = () => { if (r.length > 1) out.push({ pts: r, w }); r = []; }; for (const [p, ok] of pts) ok ? r.push(pr([p[0], p[1] + Y0, p[2]])) : fl(); fl(); };
  if (shade === 'full') {
    const vis = (p, s) => front ? front(p) > -.05 : s <= wide + .01;
    const curve = (f, w, K = 96, e = 1) => runs(Array.from({ length: K + 1 }, (_, k) => { const a = TAU * k / K * e, s = f(a), p = sh.pos(a, s); return [p, vis(p, s)]; }), w);
    curve(() => 0, .3); if (front) curve(() => L, .3);
    if (rb.si) for (let i = 1; i < rb.n; i++) curve(a => rb.si(i, a), .1);
    else if (rb.mode === 'spiral') { const n = rb.count; for (let i = 0; i < n; i++) curve(a => L * (i + a / TAU) / n, .1); }
    const st = N > 16 ? 2 : 1; for (let k = 0; k < N; k += st) { const a = TAU * k / N + .001; runs(Array.from({ length: 81 }, (_, j) => { const s = L * j / 80, p = sh.pos(a, s); return [p, vis(p, s)]; }), .2); }
  }
  if (front) { // силуэт
    const l = [], r = []; for (let j = 0; j <= 160; j++) { let a0 = [1e9], a1 = [-1e9]; for (let i = 0; i < 72; i++) { const p = sh.pos(TAU * i / 72, L * j / 160), q = pr([p[0], p[1] + Y0, p[2]]); if (q[0] < a0[0]) a0 = q; if (q[0] > a1[0]) a1 = q; } l.push(a0); r.unshift(a1); }
    out.push({ pts: [...l, ...r], w: .35, close: 1, dash: shade === 'dash' });
  } else out.push({ pts: Array.from({ length: 96 }, (_, i) => { const p = sh.pos(TAU * i / 96, wide); return pr(p); }), w: .35, close: 1 });
  if (parts && front) for (const q of [...G.rec].sort((a, b) => (b.name === 'cord') - (a.name === 'cord'))) {
    const isIn = ['frame', 'socket', 'bulb', 'rings'].includes(q.name), out1 = !inner && S.type !== 'ceiling' && q.t === 'tube'; if (isIn && !inner && !(out1 && q.name === 'frame')) continue; if (q.name === 'ribs' || q.name === 'outlet' || (q.name === 'cord_parts' && S.type !== 'ceiling')) continue;
    if (q.t === 'tube') {
      let src = q.pts; if (out1 && q.name === 'frame') src = cutY(src, G.hoopTop, 1); if (out1 && q.name === 'stand' && S.stand.kind === 'wire') src = cutY(src, G.hoopBot, -1); // снаружи видно только то, что выступает из абажура
      if (src.length < 2) continue; let pts = src.map(pr); if (q.name === 'cord_parts') continue;
      if (q.name === 'cord' && S.type !== 'ceiling') { const lim = max(sh.P.rMax, G.foot) * 1.12, k = pts.findIndex(p => abs(p[0]) > lim); if (k > 1) pts = pts.slice(0, k); }
      const r = typeof q.r === 'function' ? q.r(.5) : q.r;
      if (r > .55 && !isIn) { const a = pts[0], b = pts[pts.length - 1], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, x = -(b[1] - a[1]) / d, y = (b[0] - a[0]) / d, r0 = typeof q.r === 'function' ? q.r(0) : r, r1 = typeof q.r === 'function' ? q.r(1) : r; out.push({ pts: [[a[0] + x * r0, a[1] + y * r0], [b[0] + x * r1, b[1] + y * r1], [b[0] - x * r1, b[1] - y * r1], [a[0] - x * r0, a[1] - y * r0]], w: .3, close: 1, bg: 1 }); }
      else out.push({ pts, w: q.name === 'cord' ? .3 : .5 });
    } else if (q.t === 'lathe') { const c = pr(q.o), a = q.prof.map(([r, y]) => [c[0] + r, c[1] + y]), b = q.prof.map(([r, y]) => [c[0] - r, c[1] + y]).reverse(); out.push({ pts: [...a, ...b], w: .35, close: 1, solid: q.name === 'base' || q.name === 'socket' || q.name === 'cord_parts', bg: q.name === 'stand' }); }
    else if (q.t === 'box') { const c = pr(q.c), w = q.h[0] * abs(cos(q.rot)) + q.h[2] * abs(sin(q.rot)); out.push({ pts: [[c[0] - w, c[1] - q.h[1]], [c[0] + w, c[1] - q.h[1]], [c[0] + w, c[1] + q.h[1]], [c[0] - w, c[1] + q.h[1]]], w: .35, close: 1, bg: 1 }); }
  }
  const b = [1e9, 1e9, -1e9, -1e9]; for (const o of out) for (const p of o.pts) { b[0] = min(b[0], p[0]); b[1] = min(b[1], p[1]); b[2] = max(b[2], p[0]); b[3] = max(b[3], p[1]); }
  return { out, b };
}
// ставит чертёж: cx, y0 (точка чертежа base попадает на y0), k мм на см
function place(P, D, cx, y0, k, col = 'ink', ground = 'paper', oy = 0, topLimit = -1e9) { for (const o of D.out) { const pts = o.pts.map(p => [cx + p[0] * k, max(topLimit, y0 - (p[1] - oy) * k)]); P.poly(pts, { stroke: col, w: o.w, close: o.close, dash: o.dash ? '1.2 1' : 0, fill: o.solid ? col : o.bg ? ground : undefined }); } }
function dim(P, x1, y1, x2, y2, s, col = 'ink', ground = 'paper') {
  const v = abs(x1 - x2) < .01, o = { stroke: col, w: .2 }, m = [(x1 + x2) / 2, (y1 + y2) / 2], tw = width(s, 3.2, 'sans') / 2 + 1.5;
  if (v) { const g = 3; if (abs(y2 - y1) > 9) { P.line(x1, y1, x1, m[1] - g, o); P.line(x1, m[1] + g, x1, y2, o); } for (const y of [y1, y2]) P.line(x1 - 1.4, y, x1 + 1.4, y, o); P.text(m[0], m[1] + 1.1, s, { size: 3.2, font: 'sans', col, anchor: .5 }); }
  else { if (abs(x2 - x1) > tw * 2 + 4) { P.line(x1, y1, m[0] - tw, y1, o); P.line(m[0] + tw, y1, x2, y1, o); P.text(m[0], y1 + 1.1, s, { size: 3.2, font: 'sans', col, anchor: .5 }); } else { P.line(x1, y1, x2, y1, o); P.text(m[0], y1 + 4.4, s, { size: 3.2, font: 'sans', col, anchor: .5 }); } for (const x of [x1, x2]) P.line(x, y1 - 1.4, x, y1 + 1.4, o); }
}
const cm = v => `${+v.toFixed(v < 10 ? 1 : 0)} cm`, TYPE = { table: 'Table lamp', floor: 'Floor lamp', ceiling: 'Ceiling lamp' };

/* ---------- Лист 1: виды ---------- */
function views(S, G, B) {
  const P = new Sheet(), ceil_ = S.type === 'ceiling', w = 'paper', A = draw(S, G, 'front'), Z = draw(S, G, 'side'), bx = G.shadeBox, FA = 176;
  P.rect(0, 0, W, FA);
  const bot = ceil_ ? bx[1] : 0, hgt = bx[4] - bot, wf = max(bx[3] - bx[0], G.foot * 2 * +!ceil_), ws = max(bx[5] - bx[2], G.foot * 2 * +!ceil_), room = ceil_ ? 100 : 138, k = min(room / hgt, (W - 74) / (wf + ws)), gap = (W - 32 - (wf + ws) * k) / 3;
  const y = ceil_ ? 40 + (room + hgt * k) / 2 + 6 : min(156, 86 + hgt * k / 2), x1 = 18 + gap + wf * k / 2, x2 = x1 + wf * k / 2 + gap + ws * k / 2;
  place(P, A, x1, y, k, w, 'ink', bot, 0); place(P, Z, x2, y, k, w, 'ink', bot, 0);
  if (!ceil_) for (const [x, ww] of [[x1, wf], [x2, ws]]) P.line(x - ww * k / 2 - 5, y + .3, x + ww * k / 2 + 5, y + .3, { stroke: w, w: .2 });
  dim(P, x1 - wf * k / 2 - 9, y - hgt * k, x1 - wf * k / 2 - 9, y, cm(hgt), w); if (!ceil_ && G.Y0 > 3) dim(P, x2 + ws * k / 2 + 7, y - G.Y0 * k, x2 + ws * k / 2 + 7, y, cm(G.Y0), w);
  dim(P, x1 + bx[0] * k, y + 9, x1 + bx[3] * k, y + 9, cm(bx[3] - bx[0]), w); dim(P, x2 - bx[5] * k, y + 9, x2 - bx[2] * k, y + 9, cm(bx[5] - bx[2]), w);
  P.text(x1, FA + 8, 'Front', { size: 4, anchor: .5 }); P.text(x2, FA + 8, 'Side', { size: 4, anchor: .5 });
  // план и разрез
  const y2 = FA + 13, h2 = 62; P.rect(0, y2, W, h2);
  const Q = draw(S, G, 'plan', { parts: false }), qk = min(50 / (Q.b[3] - Q.b[1]), 78 / (Q.b[2] - Q.b[0]));
  place(P, Q, 55 - (Q.b[0] + Q.b[2]) / 2 * qk, y2 + h2 / 2, qk, w, 'ink', (Q.b[1] + Q.b[3]) / 2);
  const X = draw(S, G, 'front', { shade: 'dash', inner: true }), xk = min(54 / (hgt), 78 / wf); place(P, X, 155, y2 + 4 + (54 + hgt * xk) / 2, xk, w, 'ink', bot, y2);
  P.text(55, y2 + h2 + 7, 'Plan', { size: 4, anchor: .5 }); P.text(155, y2 + h2 + 7, 'Section', { size: 4, anchor: .5 });
  P.line(14, 262, W - 14, 262, { w: .5 });
  P.text(14, 276, S.name, { size: 11 }); P.text(14, 284, `${TYPE[S.type]} in paper on ${S.ribs.mode === 'none' ? 'two hoops, no ribs' : S.ribs.mode === 'spiral' ? 'a spiral bamboo rib' : 'bamboo rings'}`, { size: 3.8 });
  const col = [['Overall', `${cm(B.D)} wide, ${cm(hgt)} high`], ['Shade', `${cm(G.sh.P.H)} high, openings ${cm(G.sh.P.rTop * 2)} and ${cm(G.sh.P.rBot * 2)}`], ['Light', `${B.lm} lm, ${S.bulb.K} K, ${E.BULBS[S.bulb.shape].cap}`]];
  col.forEach(([a, b], i) => { P.text(118, 270 + i * 6.5, a, { size: 3.4, font: 'bold' }); P.text(136, 270 + i * 6.5, b, { size: 3.6 }); });
  return P;
}

/* ---------- Лист 2: детали и сборка ---------- */
function head(P, S, t) { P.rect(0, 0, W, 30); P.text(14, 19.5, S.name, { size: 12, col: 'paper' }); P.text(W - 14, 19, t, { size: 5, col: 'paper', anchor: 1 }); }
function assembly(S, G, B) {
  const P = new Sheet(), p = G.sh.P, st = S.stand, dn = S.type === 'ceiling', bl = E.BULBS[S.bulb.shape], cells = [], F = { fill: 'ink', w: .2 };
  head(P, S, 'Parts and assembly');
  cells.push(['Shade, folded', 1, (x, y) => { const n = 11, R = 24; for (let i = 0; i < n; i++) { const r = R * (p.rTop / p.rMax + (1 - p.rTop / p.rMax) * i / (n - 1)); P.poly(Array.from({ length: 60 }, (_, k) => [x + r * cos(TAU * k / 60), y + r * .4 * sin(TAU * k / 60)]), { close: 1, w: i && i < n - 1 ? .12 : .5 }); } for (let k = 0; k < S.paper.strips; k++) { const a = TAU * k / S.paper.strips, r0 = R * p.rTop / p.rMax; P.line(x + r0 * cos(a), y + r0 * .4 * sin(a), x + R * cos(a), y + R * .4 * sin(a), { w: .15 }); } }]);
  cells.push([dn ? `Stretcher, ${cm(p.H)}` : G.frameKind === 'handle' ? 'Central frame with handle' : 'Central rod and top cross', 1, (x, y) => {
    if (!dn) { // рама как есть, вид спереди
      const T = G.rec.filter(r => r.t === 'tube' && r.name === 'frame').map(r => r.pts.map(([a, b]) => [a, b])), A = T.flat(), m = (f, j) => f(...A.map(a => a[j])), x0 = m(min, 0), x1 = m(max, 0), y0 = m(min, 1), y1 = m(max, 1), k = min(30 / (y1 - y0), 44 / (x1 - x0));
      for (const t of T) P.poly(t.map(([a, b]) => [x + (a - (x0 + x1) / 2) * k, y - (b - (y0 + y1) / 2) * k]), { w: .5 }); return;
    } const k = min(28 / p.H, 40 / (2 * max(p.rTop, p.rBot))), h = p.H * k / 2, r = max(1.6, p.rMin * .82 * k); P.poly([[x - r, y - h], [x + r, y - h], [x + r, y + h], [x - r, y + h]], { close: 1, w: .5 }); for (const [q, Y] of [[p.rTop, -h], [p.rBot, h]]) { P.line(x - q * k, y + Y, x + q * k, y + Y, { w: .5 }); P.circle(x - q * k, y + Y, .8, { w: .3, fill: 'paper' }); P.circle(x + q * k, y + Y, .8, { w: .3, fill: 'paper' }); } }]);
  cells.push([`${bl.name.split(' ')[0]} bulb and ${bl.cap} socket`, S.bulb.n, (x, y) => { const k = 1.55; const q = bl.prof.map(([r, Y]) => [r * k, -Y * k]); P.poly([...q.map(([r, Y]) => [x + r, y + 5 + Y]), ...q.map(([r, Y]) => [x - r, y + 5 + Y]).reverse()], { close: 1, w: .4 }); P.poly([[x - 3, y + 3.6], [x + 3, y + 3.6], [x + 3, y + 10], [x + 1.6, y + 12.5], [x - 1.6, y + 12.5], [x - 3, y + 10]], { close: 1, ...F }); }]);
  if (!dn) {
    const len = G.legLen / max(1, G.legs);
    if (st.kind === 'wire' || st.kind === 'wood') cells.push([`Legs, ${cm(len)}`, G.legs, (x, y) => { const wd = st.kind === 'wood'; for (let i = 0; i < G.legs; i++) { const X = x + (i - (G.legs - 1) / 2) * 8; if (wd) P.poly([[X - 1.4, y - 13], [X + 1.4, y - 13], [X + .8, y + 13], [X - .8, y + 13]], { close: 1, w: .35 }); else { P.poly([[X - 4, y - 13], [X, y - 13], [X, y + 12]], { w: .6 }); P.circle(X, y + 13, 1.1, F); } } }]);
    if (st.kind === 'post') cells.push([`Pole, ${cm(len)}, and foot, ${cm(st.base)}`, 1, (x, y) => { const q = G.rec.find(r => r.name === 'base').prof, m = max(...q.map(a => a[0])), t = max(...q.map(a => a[1])), k = min(34 / (2 * m), 12 / t); P.line(x, y - 15, x, y + 15 - t * k, { w: .9 }); P.poly([...q.map(([r, Y]) => [x + r * k, y + 15 - Y * k]), ...q.map(([r, Y]) => [x - r * k, y + 15 - Y * k]).reverse()], { close: 1, ...F }); }]);
    if (st.kind === 'cross') cells.push([`Planks, ${cm(len)}`, 2, (x, y) => { for (const [Y, d] of [[-6, 1], [6, -1]]) P.poly([[x - 22, y + Y - 4], ...(d < 0 ? [[x - 1.2, y + Y - 4], [x - 1.2, y + Y], [x + 1.2, y + Y], [x + 1.2, y + Y - 4]] : []), [x + 22, y + Y - 4], [x + 22, y + Y + 4], ...(d > 0 ? [[x + 1.2, y + Y + 4], [x + 1.2, y + Y], [x - 1.2, y + Y], [x - 1.2, y + Y + 4]] : []), [x - 22, y + Y + 4]], { close: 1, w: .35 }); }]);
  }
  if (S.cord.on) cells.push([dn ? `Cord, ${cm(S.drop)} drop, and canopy` : `Cord, ${cm(S.cord.len)}, switch, plug`, 1, (x, y) => {
    const pts = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * TAU * 4; pts.push([x - 6 + (9 + sin(a * 1.25) * .9) * cos(a), y + (8 + sin(a * 1.25) * .9) * sin(a)]); } pts.push([x + 10, y + 2], [x + 16, y + 6]); P.poly(pts, { w: .35 });
    if (dn) P.poly([[x + 12, y + 6], [x + 20, y + 6], [x + 22, y + 9], [x + 10, y + 9]], { close: 1, ...F }); else { P.poly([[x + 15, y + 4], [x + 21, y + 4], [x + 21, y + 8.4], [x + 15, y + 8.4]], { close: 1, ...F }); P.line(x + 21, y + 5.2, x + 24, y + 5.2, { w: .5 }); P.line(x + 21, y + 7.2, x + 24, y + 7.2, { w: .5 }); }
  }]);
  const cw = (W - 28) / 3; cells.forEach(([t, n, f], i) => { const x = 14 + cw * (i % 3), y = 38 + 52 * (i / 3 | 0); f(x + cw / 2, y + 18); P.text(x + cw / 2, y + 42, `${n} ×  ${t}`, { size: 3.5, anchor: .5 }); if (i % 3) P.line(x, y, x, y + 46, { w: .25 }); });
  const y0 = 38 + 52 * ceil(cells.length / 3) + 2; P.line(14, y0, W - 14, y0, { w: .8 });
  // собранная лампа в разрезе с выносками
  const X = draw(S, G, 'front', { shade: 'dash', inner: true }), bot = dn ? G.shadeBox[1] : 0, hg = G.shadeBox[4] - bot, bw = X.b[2] - X.b[0], ah = H - y0 - 40, k = min((ah - (dn ? 24 : 0)) / hg, 66 / bw), xc = 52 - (X.b[0] + X.b[2]) / 2 * k; place(P, X, xc, H - 26, k, 'ink', 'paper', bot, y0 + 3);
  const steps = [['Open the shade', 'Hold the two hoops and draw them apart slowly until the creases relax. Work with clean, dry hands.'],
    [dn ? 'Set the stretcher' : 'Set the central frame', `Pass it through the ${cm(max(p.rTop, p.rBot) * 2)} opening and turn it upright. It should hold the hoops ${cm(p.H)} apart with the paper just taut.${dn ? '' : G.frameKind === 'handle' ? ' The handle comes out through the top opening.' : ' Hook the four arms of the top cross into the rings of the upper hoop.'}`]];
  if (!dn && st.kind !== 'none') steps.push({ wire: ['Fit the legs', `Pass ${G.legs} legs through the rings of the lower hoop and push them into the hub under the socket. Check that the lamp stands level at ${cm(B.H)}.`], wood: ['Fit the legs', `Glue or screw ${G.legs} legs into the support ring, then rest the lower hoop on it.`], post: ['Raise the pole', 'Lead the cord through the pole and out of the foot. Fix the pole in the foot, then set the hub of the central frame on its upper end.'], cross: ['Join the cross', 'Slide the two planks together at their slots and rest the lower hoop on top.'] }[st.kind]);
  steps.push(['Mount the socket', `${dn ? 'Clamp the socket to the upper crossbar so that the bulb sits on the axis.' : S.bulb.n > 1 ? 'Clamp the sockets to the central rod.' : 'Fix the socket to the hub where the wires meet.'} Mains wiring should be checked by an electrician.`], ['Add the bulb', `${S.bulb.n > 1 ? S.bulb.n + ' LED bulbs' : 'One LED bulb'}, ${bl.cap}, ${S.bulb.K} K, about ${round(B.lm / S.bulb.n)} lm${S.bulb.n > 1 ? ' each' : ''}. ${B.clear >= 1 ? `The gap to the paper is ${cm(B.clear)}.` : 'Warning: this bulb is too large for the form.'}`]);
  if (dn) steps.push(['Hang the lamp', `Fix the canopy to the ceiling and set the drop to ${cm(S.drop)}. The cord carries the shade, so use a strain relief.`]);
  let y = y0 + 11; steps.forEach(([a, b], i) => { P.circle(107, y - 1.2, 3.1, { fill: 'ink', w: 0, stroke: 0 }); P.text(107, y + .1, String(i + 1), { size: 3.6, font: 'bold', col: 'paper', anchor: .5 }); P.text(114, y, a, { size: 3.6, font: 'bold' }); y = P.para(114, y + 5, b, 82, { size: 3.7 }) + 3.4; });
  P.rect(0, H - 12, W, 12); return P;
}

/* ---------- Лист 3: раскрой и материалы ---------- */
function cutting(S, G, B, bill) {
  const P = new Sheet(); head(P, S, 'Pattern and materials');
  const n = B.W.length - 1, L = G.sh.P.L * B.ex, p = G.sh.P, len = B.sl, k = min(118 / max(len, p.H), 60 / B.sw, 62 / p.rMax), y0 = 42, X = 46, hw = j => (B.W[j] * B.ex + B.lap) / 2 * k, Y = j => y0 + (B.hem + L * j / n) * k, l = [[X - hw(0), y0]], r = [[X + hw(0), y0]];
  for (let j = 0; j <= n; j++) { l.push([X - hw(j), Y(j)]); r.push([X + hw(j), Y(j)]); } l.push([X - hw(n), y0 + len * k]); r.push([X + hw(n), y0 + len * k]); P.poly([...l, ...r.reverse()], { close: 1, w: .4 });
  const marks = []; if (G.rb.si) for (let i = 1; i < G.rb.n; i++) marks.push(G.rb.si(i, 0)); else for (let i = 1; i < G.rb.count; i++) marks.push(i * G.rb.gap);
  for (const s of marks) { const j = round(s / p.L * n); P.line(X - hw(j), y0 + (B.hem + s * B.ex) * k, X + hw(j), y0 + (B.hem + s * B.ex) * k, { w: .12, dash: '1 .8' }); }
  dim(P, 18, y0, 18, y0 + len * k, cm(len)); dim(P, X - B.sw * k / 2, y0 + len * k + 6, X + B.sw * k / 2, y0 + len * k + 6, cm(B.sw));
  const x0 = 104, ri = max(.4, p.rMin * .5) * k, o = []; for (let j = 0; j <= 120; j++) { const q = p.at(p.L * j / 120); o.push([x0 + q.r * k, y0 + (p.yMax - q.y) * k]); }
  P.poly([...o, [x0 + ri, o[120][1]], [x0 + ri, o[0][1]]], { close: 1, w: .4 }); P.line(x0, y0 - 3, x0, y0 + p.H * k + 3, { w: .15, dash: '3 1 .6 1' });
  for (const s of marks) { const q = p.at(s), x = x0 + q.r * k, y = y0 + (p.yMax - q.y) * k; P.line(x, y, x - q.nr * 1.6, y + q.ny * 1.6, { w: .25 }); }
  dim(P, x0 + p.rMax * k + 9, y0, x0 + p.rMax * k + 9, y0 + p.H * k, cm(p.H)); dim(P, x0, y0 + p.H * k + 7, x0 + p.rMax * k, y0 + p.H * k + 7, cm(p.rMax));
  const yb = y0 + max(len * k + 6, p.H * k + 7) + 12; P.text(X, yb, `Paper strip, cut ${B.N}`, { size: 4, anchor: .5 }); P.text(x0 + p.rMax * k / 2 + 6, yb, 'Mould plate, cut 8', { size: 4, anchor: .5 });
  P.text(W - 14, yb, `Scale 1:${+(10 / k).toFixed(1)}`, { size: 4, anchor: 1 });
  let y = yb + 6; P.line(14, y, W - 14, y, { w: .8 }); const sz = 3.3, lh = 4.1;
  // описание переносится на новую строку, если не помещается до колонки с количеством
  const rows = bill.map(([a, b, c]) => { const x = max(70, 14 + width(latin(a), 3.5, 'bold') + 4); return { a, c, x, ls: wrap(b.charAt(0).toUpperCase() + b.slice(1), W - 14 - width(latin(c), 3.6, 'serif') - 5 - x, sz) }; });
  const more = rows.reduce((n, r) => n + r.ls.length - 1, 0) * lh, rh = min(8.4, (H - 20 - y - more) / rows.length);
  for (const { a, c, x, ls } of rows) { const t = y + rh * .72; ls.forEach((l, i) => P.text(x, t + i * lh, l, { size: sz })); P.text(14, t, a, { size: 3.5, font: 'bold' }); P.text(W - 14, t, c, { size: 3.6, anchor: 1 }); y += rh + (ls.length - 1) * lh; P.line(14, y, W - 14, y, { w: .15 }); }
  P.rect(0, H - 12, W, 12); return P;
}
export const lampSheets = (S, G, B, bill) => [views(S, G, B), assembly(S, G, B), cutting(S, G, B, bill)];

/* ---------- Сводный лист коллекции ---------- */
export function familySheets(list) {
  const D = list.map(S => { const G = E.build(S, .5), dn = S.type === 'ceiling', A = draw(S, G, 'front', {}), b = G.shadeBox, bot = dn ? b[1] : 0; return { S, G, A, dn, bot, h: b[4] - bot, w: max(b[3] - b[0], G.foot * 2 * +!dn) + 4, sw: b[3] - b[0] }; });
  const rank = { table: 0, floor: 1, ceiling: 2 }; D.sort((a, b) => rank[a.S.type] - rank[b.S.type] || a.h - b.h);
  const rows = []; for (const t of ['table', 'floor', 'ceiling']) { const g = D.filter(d => d.S.type === t), per = g.length > 4 && g.length < 9 ? ceil(g.length / 2) : 5; for (let i = 0; i < g.length; i += per) rows.push(g.slice(i, i + per)); }
  const pages = [];
  while (rows.length) {
    const R = rows.splice(0, 4), P = new Sheet(), bh = (H - 26) / R.length; P.text(14, 17, 'Paper lamps', { size: 9 }); P.text(W - 14, 17, 'Each row is drawn to its own scale', { size: 3.6, anchor: 1 });
    R.forEach((g, i) => {
      const y0 = 26 + bh * i, fh = bh - 17, dn = g[0].dn; P.rect(0, y0, W, fh); const tw = g.reduce((a, d) => a + d.w, 0), hm = max(...g.map(d => d.h)), k = min((fh - (dn ? 30 : 16)) / hm, (W - 14 - g.length * 17) / tw), gap = (W - tw * k) / (g.length + 1); let x = gap;
      for (const d of g) { const cx = x + d.w * k / 2, y = dn ? y0 + 18 + (fh - 30) / 2 + d.h * k / 2 : y0 + fh - 8; place(P, d.A, cx, y, k, 'paper', 'ink', d.bot, y0); if (dn) dim(P, cx - d.sw * k / 2, y + 5, cx + d.sw * k / 2, y + 5, cm(d.sw), 'paper'); else dim(P, x - 6.5, y - d.h * k, x - 6.5, y, cm(d.h), 'paper'); P.text(cx, y0 + fh + 7, d.S.name, { size: 4, anchor: .5 }); P.text(cx, y0 + fh + 12, `${round(d.sw)} × ${round(d.h)} cm`, { size: 3.2, anchor: .5 }); x += d.w * k + gap; }
    }); pages.push(P);
  }
  return pages;
}

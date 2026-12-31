// Поверхности окружения (рисуются кодом) и загрузка своего скана бумаги.
import * as THREE from 'three';
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tile = (c, srgb, r) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = r ? r.capabilities.getMaxAnisotropy() : 8; return t; };
function noise(n, cells, amps) { // бесшовный шум −1..1
  const o = new Float32Array(n * n);
  cells.forEach(([cx, cy], k) => { const T = Float32Array.from({ length: cx * cy }, () => rnd() * 2 - 1); for (let y = 0; y < n; y++) { const fy = y / n * cy, Y = Math.floor(fy); let v = fy - Y; v = v * v * (3 - 2 * v); const r0 = Y * cx, r1 = (Y + 1) % cy * cx; for (let x = 0; x < n; x++) { const fx = x / n * cx, X = Math.floor(fx); let u = fx - X; u = u * u * (3 - 2 * u); const X1 = (X + 1) % cx; o[y * n + x] += amps[k] * ((T[r0 + X] * (1 - u) + T[r0 + X1] * u) * (1 - v) + (T[r1 + X] * (1 - u) + T[r1 + X1] * u) * v); } } });
  return o;
}
function normalFrom(h, n, k) { const c = canvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n), d = im.data; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = (h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n]) * k, b = (h[(y + n - 1) % n * n + x] - h[(y + 1) % n * n + x]) * k, l = 1 / Math.hypot(a, b, 1), i = (y * n + x) * 4; d[i] = 127.5 - a * l * 127.5; d[i + 1] = 127.5 - b * l * 127.5; d[i + 2] = 127.5 + l * 127.5; d[i + 3] = 255; } g.putImageData(im, 0, 0); return c; }

// дубовая доска: 12 рядов по 18 см, стыки вразбежку, у каждой доски свой тон и рисунок волокна
export function floorMaps(r) {
  const n = 2048, size = 2.16, R = 12, rh = n / R, c = canvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n), d = im.data, H = new Float32Array(n * n); seed = 77;
  const fibre = noise(n, [[10, 700], [26, 1024], [4, 90]], [.45, .4, .5]), wave = noise(n, [[5, 24], [11, 48]], [1, .4]); const sum = [0, 0, 0];
  const planks = Array.from({ length: R }, () => { const a = rnd() * n; return [a, a + n * (.42 + rnd() * .16)].map(x => ({ x: x % n, tone: rnd(), sh: Math.floor(rnd() * n), arch: rnd() > .45 ? .3 + rnd() * .4 : -9 })); });
  for (let y = 0; y < n; y++) { const row = Math.floor(y / rh), P = planks[row], fy = (y - row * rh) / rh; for (let x = 0; x < n; x++) {
    const d0 = (x - P[0].x + n) % n, d1 = (x - P[1].x + n) % n, k = d0 < d1 ? P[0] : P[1], e = Math.min(d0, d1, n - Math.max(d0, d1)), q = y * n + (x + k.sh) % n, w = wave[q], f = fibre[q];
    const v = (fy - k.arch) * 7 + w * .8, rings = k.arch > -1 ? Math.sin((Math.sqrt(v * v + .15) * 5 + w * 2.2 + ((x + k.sh) % n) / n * 6.283 * 2)) : Math.sin(fy * 38 + w * 4);
    const ring = Math.pow(.5 + .5 * rings, 3), gap = Math.min(1, Math.min(fy, 1 - fy) * rh / 1.6) * Math.min(1, e / 1.6), t = (.82 + .3 * k.tone + f * .11 - ring * .13) * (.35 + .65 * gap), warm = k.tone * .06, i = (y * n + x) * 4;
    const C = [168 * t, (122 - warm * 60) * t, (80 - warm * 90) * t]; for (let j = 0; j < 3; j++) { d[i + j] = C[j]; sum[j] += (Math.min(255, C[j]) / 255) ** 2.2; } d[i + 3] = 255; H[y * n + x] = gap * 1.2 + f * .16 - ring * .1;
  } }
  g.putImageData(im, 0, 0); return { map: tile(c, true, r), normal: tile(normalFrom(H, n, 1.3), false, r), size, mean: new THREE.Color(...sum.map(v => v / n / n)) };
}
// известковая штукатурка: широкие мазки шпателя и мелкое зерно, цвет задаёт материал
export function wallMaps() {
  const n = 1024, size = 1.9, c = canvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n), d = im.data; seed = 31;
  const a = noise(n, [[4, 3], [9, 7], [22, 18], [60, 55]], [.5, .35, .2, .1]), fine = noise(n, [[190, 170], [420, 390]], [.5, .5]), H = new Float32Array(n * n);
  const s = canvas(n, n), k = s.getContext('2d'); k.fillStyle = '#808080'; k.fillRect(0, 0, n, n); for (let i = 0; i < 520; i++) { const x = rnd() * n, y = rnd() * n, R = 60 + rnd() * 190, b = rnd() * 6.28, w = .5 + rnd() * .9; k.strokeStyle = rnd() > .5 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.055)'; k.lineWidth = 8 + rnd() * 34; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { k.beginPath(); k.arc(x + ox, y + oy, R, b, b + w); k.stroke(); } }
  const S = k.getImageData(0, 0, n, n).data; let sum = 0;
  for (let i = 0; i < n * n; i++) { const st = S[i * 4] / 255 - .5, t = 235 + a[i] * 20 + st * 34 + fine[i] * 5; d[i * 4] = t; d[i * 4 + 1] = t * .997; d[i * 4 + 2] = t * .99; d[i * 4 + 3] = 255; sum += (Math.min(255, t) / 255) ** 2.2; H[i] = a[i] * 1.6 + st * 5 + fine[i] * .22; }
  g.putImageData(im, 0, 0); return { map: tile(c, true), normal: tile(normalFrom(H, n, .55)), size, mean: sum / n / n };
}

/* ---- скан бумаги ---- */
const db = () => new Promise((ok, no) => { const q = indexedDB.open('paperlight', 1); q.onupgradeneeded = () => q.result.createObjectStore('scan'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('scan', mode), q = f(t.objectStore('scan')); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = () => no(t.error); }); };
async function shrink(f, n = 2048) { const b = await createImageBitmap(f, { colorSpaceConversion: 'none' }), k = Math.min(1, n / Math.max(b.width, b.height)), c = canvas(Math.round(b.width * k), Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return c; }
async function build(set, r) {
  const out = {}; if (set.normal) out.normal = tile(await shrink(set.normal), false, r);
  if (set.albedo) { const c = await shrink(set.albedo), s = canvas(32, 32), g = s.getContext('2d'); g.drawImage(c, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data; let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i] * .3 + d[i + 1] * .6 + d[i + 2] * .1; out.mean = Math.max(.05, m / 1024 / 255); out.albedo = tile(c, false, r); }
  return out;
}
export async function scanLoad(files, r) {
  const find = re => files.find(f => re.test(f.name)), set = { normal: find(/normal|_nrm|_nor(_|\.)|_n\./i), albedo: find(/albedo|base_?colou?r|diffuse|_colou?r|_diff|_d\./i) };
  if (!set.normal && !set.albedo && files.length === 1) set.albedo = files[0]; if (!set.normal && !set.albedo) throw new Error('names');
  const out = await build(set, r); tx('readwrite', s => s.put(set, 'files')).catch(() => {}); return out;
}
export const scanStored = async r => { const set = await tx('readonly', s => s.get('files')); return set && build(set, r); };
export const scanClear = () => tx('readwrite', s => s.delete('files')).catch(() => {});

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as E from './engine.js';
import * as D from './docs.js';

const $ = id => document.getElementById(id), clone = o => structuredClone(o), CM = .01;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('paperlight.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('paperlight.' + k, JSON.stringify(v)); return true; } catch { return false; } } };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/* ================= Состояние ================= */
// Чужой или старый файл проекта дополняем значениями по умолчанию и проверяем типы.
const MAXP = 40; // больше точек в профиле не храним
function sane(o) {
  const s = clone(E.DEF); if (!o || !Array.isArray(o.pts)) return null;
  const pts = o.pts.filter(p => p && isFinite(p.r) && isFinite(p.y)).slice(0, MAXP).map(p => ({ r: E.clamp(+p.r, 1, 90), y: E.clamp(+p.y, -50, 300), c: !!p.c, ...(Array.isArray(p.h) && p.h.length === 4 && p.h.every(Number.isFinite) ? { h: p.h.map(v => E.clamp(v, -300, 300)) } : {}) }));
  if (pts.length < 2 || E.profile(pts, 200).H < 2) return null;
  const merge = (d, v) => { for (const k in d) { if (k === 'pts' || v?.[k] === undefined) continue; if (typeof d[k] === 'object') merge(d[k], v[k]); else if (typeof v[k] === typeof d[k] && (typeof v[k] !== 'number' || isFinite(v[k]))) d[k] = v[k]; } };
  merge(s, o); if (s.stand.kind === 'wire' && s.stand.n === 3 && o.stand?.frame === undefined) s.stand.n = 4; // раньше по умолчанию было три ножки
  s.pts = pts; s.name = s.name.slice(0, 40); return s;
}
let ends0 = null; // линия до начала движения ползунка
let S = sane(store.get('current')) || clone(E.PRESETS[0]);
const V = Object.assign({ on: true, mode: 'lamp', dims: false, room: .35, bg: '#5d3f2d', power: 1, tab: 'form' }, store.get('view', {}));
let undo = [], redo = [], last = JSON.stringify(S);
function commit() { ends0 = null; const j = JSON.stringify(S); if (j === last) return; undo.push(last); if (undo.length > 80) undo.shift(); redo = []; last = j; store.set('current', S); bars(); }
function travel(a, b) { if (pen.length) { if (a === undo) penBack(); return; } if (!a.length) return; manual = false; b.push(last); last = a.pop(); S = JSON.parse(last); store.set('current', S); sel = -1; panel(); refresh(); bars(); }

/* ================= Сцена ================= */
const canvas = $('gl'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.localClippingEnabled = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, .05, 60);
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
const orbit = new OrbitControls(cam, canvas); orbit.enableDamping = true; orbit.dampingFactor = .08; orbit.minDistance = .4; orbit.maxDistance = 7.5; orbit.maxPolarAngle = Math.PI * .52; orbit.addEventListener('change', () => dirty = true);
const key = new THREE.DirectionalLight('#fff4e6', 1); key.position.set(-2.2, 3.6, 2.6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 7; key.shadow.bias = -.0006; key.shadow.normalBias = .01;
Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 2.2, bottom: -1.2, near: .5, far: 9 }); scene.add(key, key.target);
const wallMat = new THREE.MeshStandardMaterial({ roughness: .96, side: THREE.DoubleSide, envMapIntensity: .5 });
{ const p = []; for (let i = 0; i <= 14; i++) p.push(new THREE.Vector2(i * .43, 0)); for (let i = 1; i <= 24; i++) { const a = i / 24 * Math.PI / 2; p.push(new THREE.Vector2(6 + 3 * Math.sin(a), 3 - 3 * Math.cos(a))); } p.push(new THREE.Vector2(9, 12)); const w = new THREE.Mesh(new THREE.LatheGeometry(p, 72), wallMat); w.receiveShadow = true; scene.add(w); }
const lampLights = Array.from({ length: 3 }, (_, i) => { const l = new THREE.PointLight('#fff', 0, 0, 2); if (!i) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.radius = 5; l.shadow.bias = -.002; l.shadow.camera.near = .02; l.shadow.camera.far = 16; } scene.add(l); return l; });
const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), composer = new EffectComposer(renderer, target);
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .22, .75, .82); composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());

/* ---- материалы ---- */
const std = (color, roughness, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
const MAT = { bamboo: std('#b98f55', .7), steel: std('#77736c', .4, .9), black: std('#171614', .55, .3), white: std('#e9e4da', .5), brass: std('#b08a45', .32, 1), wood: std('#a87848', .62), dark: std('#3d2819', .55), stone: std('#8d877d', .92), plastic: std('#1d1b19', .5), cordparts: std('#1d1b19', .5), cord: std('#1c1b1a', .7), glass: std('#fff6e6', .25, 0, { emissive: '#fff', emissiveIntensity: 0 }) };
const NAMES = { black: 'Black steel', white: 'White steel', brass: 'Brass', wood: 'Light wood', dark: 'Dark wood' };
for (const k in MAT) MAT[k].name = k;
function grain(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
{ // дерево
  const c = grain(256, 1024, (g, w, h) => { seed = 7; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { const x = rnd() * w; g.strokeStyle = `rgba(70,35,10,${.03 + rnd() * .12})`; g.lineWidth = .6 + rnd() * 2.4; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd() * 14 - 7, h * .3, x + rnd() * 14 - 7, h * .7, x, h); g.stroke(); } });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1, .4); MAT.wood.map = MAT.dark.map = t;
}
// мелкий рельеф бумаги: бесшовная плитка из складок и волокон
const BUMP = grain(1024, 1024, (g, n) => {
  seed = 3; const im = g.createImageData(n, n), f = Array.from({ length: 22 }, (_, i) => { const m = i < 7 ? 3 : i < 15 ? 7 : 14; const an = i * 2.4 + rnd() * .5, l = m * (.6 + rnd() * .6); return [Math.round(Math.cos(an) * l) || 1, Math.round(Math.sin(an) * l) || 1, rnd(), i < 7 ? 1 : i < 15 ? .5 : .24]; });
  const tri = x => Math.abs(x - Math.floor(x) - .5) * 4 - 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n + .012 * Math.sin(y / n * 12.566), v = y / n + .012 * Math.sin(x / n * 18.85); let h = 0, a = 0, b = 0; f.forEach((q, i) => { const t = tri(u * q[0] + v * q[1] + q[2]) * q[3]; i % 3 === 0 ? a += t : i % 3 === 1 ? b += t : h += t; }); const z = E.clamp(128 + 26 * h + 30 * (Math.abs(a) - Math.abs(b)), 0, 255), k = (y * n + x) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = z; im.data[k + 3] = 255; }
  g.putImageData(im, 0, 0);
  for (let i = 0; i < 900; i++) fibre(g, n, n, 12, `rgba(${rnd() > .5 ? '255,255,255' : '0,0,0'},.13)`, 1.1);
});
function fibre(g, w, h, len, st, lw) { let x = rnd() * w, y = rnd() * h, a = rnd() * 6.28; g.strokeStyle = st; g.lineWidth = lw; const dx = [0], dy = [0]; for (let i = 0; i < 5; i++) { a += (rnd() - .5) * 1.1; dx.push(dx[i] + Math.cos(a) * len / 3); dy.push(dy[i] + Math.sin(a) * len / 3); } for (const ox of [0, -w, w]) { if (ox && x > 90 && x < w - 90) continue; g.beginPath(); g.moveTo(x + ox, y); for (let i = 1; i < 5; i += 2) g.quadraticCurveTo(x + ox + dx[i], y + dy[i], x + ox + dx[i + 1], y + dy[i + 1]); g.stroke(); } }
// цвет бумаги запекается в развёртку 0..1, его же получает экспорт
function bakeColor(cv, S, G, size) {
  cv.width = cv.height = size; const g = cv.getContext('2d'), L = G.sh.P.L, per = G.sh.P.rMax * Math.PI * 2, kx = size / per, ky = size / L, p = S.paper;
  g.fillStyle = p.color; g.fillRect(0, 0, size, size);
  g.fillStyle = p.ink; seed = 21; const wob = Array.from({ length: 65 }, () => rnd() - .5); wob[64] = wob[0];
  const edge = (y0, amp) => { g.lineTo(0, y0 + wob[0] * amp); for (let i = 0; i <= 64; i++) g.lineTo(i / 64 * size, y0 + wob[i] * amp); };
  g.globalAlpha = .9;
  if (p.print === 'dip') { g.beginPath(); g.moveTo(0, size); edge(size * (1 - p.size), 10); g.lineTo(size, size); g.fill(); }
  if (p.print === 'band') { const h = size * p.size * .5; g.fillRect(0, size / 2 - h / 2, size, h); }
  if (p.print === 'sun') { const r = p.size * Math.min(L, per / 2) * .5; g.beginPath(); g.ellipse(size * .25, size * .5, r * kx, r * ky, 0, 0, 7); g.fill(); }
  if (p.print === 'brush') { const n = 5; for (let i = 0; i < n; i++) { const x = (i + .5) / n * size, w = size / n * p.size * .8; g.beginPath(); g.moveTo(x - w * .5, size * .08); g.bezierCurveTo(x + w, size * .3, x - w * 1.4, size * .65, x + w * .1, size * .93); g.bezierCurveTo(x + w * .2, size * .7, x + w * 1.9, size * .3, x + w * .5, size * .06); g.fill(); } }
  g.globalAlpha = 1; seed = 5; const n = Math.round(p.fiber * per * L * .5 + 40), q = Math.min(1, 9000 / n);
  g.save(); for (let i = 0; i < n * q; i++) { const lt = rnd() > .45; fibre(g, size, size, (.5 + rnd() ** 3 * 1.2) * (kx + ky) / 2, lt ? `rgba(255,252,240,${.12 + rnd() * .25})` : `rgba(120,80,36,${.08 + rnd() * .24})`, (.02 + rnd() * .04) * (kx + ky) / 2 + .3); } g.restore();
}
function paperMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .93, side: THREE.DoubleSide, envMapIntensity: .55 }); m.name = 'paper';
  m.userData.u = { uLit: { value: new THREE.Color() }, uRib: { value: new THREE.Vector2() }, uLap: { value: .5 }, uCr: { value: 0 } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, m.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aP,aG,aQ,aW,aGlow;varying vec4 vS;varying float vGl;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=vec4(aP,aG,aQ,aW);vGl=aGlow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLit;uniform vec2 uRib;uniform float uLap,uCr;varying vec4 vS;varying float vGl;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rd=abs(fract(vS.x+.5)-.5)*vS.y, rf=max(fwidth(vS.x)*vS.y,.012), rw=uRib.x*.5;
        float rib=(1.-smoothstep(max(0.,rw-rf),rw+rf,rd))*min(1.,uRib.x/rf)*uRib.y;
        float sd=abs(fract(vS.z+.5)-.5)*vS.w, sf=max(fwidth(vS.z)*vS.w,.012);
        float lap=1.-smoothstep(uLap*.5-sf,uLap*.5+sf,sd);
        vec3 paperCol=diffuseColor.rgb;
        diffuseColor.rgb*=1.-.3*rib; diffuseColor.rgb*=1.-.035*lap;`)
      .replace('#include <emissivemap_fragment>', `float ndv=abs(dot(normal,normalize(vViewPosition)));float bh=texture2D(bumpMap,vBumpMapUv).r;float vein=mix(1.,clamp(.35+1.3*bh,.45,1.35),uCr);
        totalEmissiveRadiance=uLit*vGl*vein*mix(.55,1.,ndv)*pow(paperCol,vec3(1.9))*(1.-.95*rib)*(1.-.3*lap);`);
  };
  return m;
}
const noPoint = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(2.,2.,2.,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.);}' });
const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);

function toGeo(m) {
  const g = new THREE.BufferGeometry(), idx = []; for (const q of m.quads) { idx.push(q[0], q[1], q[2]); if (q.length > 3) idx.push(q[0], q[2], q[3]); }
  const pos = new Float32Array(m.pos.length); for (let i = 0; i < pos.length; i++) pos[i] = m.pos[i] * CM;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uv), 2)); g.setIndex(idx); g.computeVertexNormals();
  if (m.cols) { const n = g.attributes.normal, c = m.cols; for (let j = 0; j < n.count / c; j++) { const a = j * c, b = a + c - 1, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; for (const i of [a, b]) n.setXYZ(i, x / l, y / l, z / l); } }
  return g;
}
function glow(geo, lights) {
  const p = geo.attributes.position, n = geo.attributes.normal, a = new Float32Array(p.count); let sum = 0;
  for (let i = 0; i < p.count; i++) { let e = 0; for (const l of lights) { const x = p.getX(i) - l[0] * CM, y = p.getY(i) - l[1] * CM, z = p.getZ(i) - l[2] * CM, d2 = x * x + y * y + z * z + .0016, d = Math.sqrt(d2), c = (x * n.getX(i) + y * n.getY(i) + z * n.getZ(i)) / d; e += (.3 + .7 * Math.max(0, c)) / d2; } a[i] = e; sum += e; }
  const m = sum / p.count; for (let i = 0; i < a.length; i++) a[i] = .16 + .84 * Math.min(2.8, (a[i] / m) ** 1.05);
  geo.setAttribute('aGlow', new THREE.BufferAttribute(a, 1));
}
class Lamp {
  constructor() { this.group = new THREE.Group(); this.paper = paperMaterial(); this.cv = document.createElement('canvas'); this.bump = new THREE.CanvasTexture(BUMP); this.bump.wrapS = this.bump.wrapT = THREE.RepeatWrapping; this.bump.anisotropy = 8; this.paper.bumpMap = this.bump; this.key = ''; }
  set(S, q, tex = 2048) {
    const G = this.G = E.build(S, q); this.S = S;
    for (const c of this.group.children) c.geometry.dispose(); this.group.clear();
    for (const m of G.meshes) {
      if (!m.pos.length) continue; const geo = toGeo(m); let mat = MAT[m.mat];
      if (m.name === 'paper') { mat = this.paper; for (const k in m.attr) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(m.attr[k]), 1)); glow(geo, G.lights); }
      else if (!m.smooth) mat = mat.clone(), mat.flatShading = true;
      const o = new THREE.Mesh(geo, mat); o.name = m.name; o.receiveShadow = !['bulb', 'paper'].includes(m.name); o.castShadow = !['bulb', 'ribs', 'socket', 'frame', 'rings'].includes(m.name); if (['paper', 'cord', 'cord_parts', 'stand'].includes(m.name)) o.customDistanceMaterial = noPoint; this.group.add(o);
    }
    const P = G.sh.P, per = P.rMax * 6.283, u = this.paper.userData.u, k = JSON.stringify([S.paper.color, S.paper.fiber, S.paper.print, S.paper.ink, S.paper.size, per | 0, P.L | 0]);
    if (k !== this.key && q === 1) { this.key = k; bakeColor(this.cv, S, G, tex); this.map?.dispose(); this.map = new THREE.CanvasTexture(this.cv); this.map.colorSpace = THREE.SRGBColorSpace; this.map.wrapS = THREE.RepeatWrapping; this.map.anisotropy = 8; const had = !!this.paper.map; this.paper.map = this.map; if (!had) this.paper.needsUpdate = true; }
    this.bump.repeat.set(Math.max(1, Math.round(per / 34 / S.paper.crease)), Math.max(.1, P.L / 34 / S.paper.crease)); this.paper.bumpScale = .8 + S.paper.crumple * 11 * E.creaseAmp(S.paper.crease);
    u.uRib.value.set(G.rb.count ? S.ribs.d / 10 : 0, S.ribs.dark); u.uLap.value = S.paper.lap / 10; u.uCr.value = Math.min(1, .12 + S.paper.crumple * .75);
    MAT.cord.color.set(S.cord.color); MAT.cordparts.color.set(S.cord.color);
    this.group.position.y = S.type === 'ceiling' ? (P.H + S.drop) * CM + .62 : 0;
    return G;
  }
}
const TH = new Lamp(), lamp = new Lamp(); scene.add(lamp.group);
const dimMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: .8 }), dimLine = new THREE.LineSegments(new THREE.BufferGeometry(), dimMat); scene.add(dimLine);

const KT = [[2200, '#ffa94d'], [2700, '#ffc375'], [3500, '#ffdba6'], [4200, '#ffeccf'], [5000, '#fff7ec']].map(([k, c]) => [k, new THREE.Color(c)]);
function kelvin(K) { let i = 0; while (i < KT.length - 2 && KT[i + 1][0] < K) i++; return KT[i][1].clone().lerp(KT[i + 1][1], E.clamp((K - KT[i][0]) / (KT[i + 1][0] - KT[i][0]), 0, 1)); }
let glowT = V.on ? 1 : 0, glowRaf = 0;
function setLight(on) {
  V.on = on; store.set('view', V); $('sw').setAttribute('aria-checked', on); $('swt').textContent = on ? 'On' : 'Off'; cancelAnimationFrame(glowRaf);
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) { glowT = +on; lights(); dirty = true; return; }
  const from = glowT, t0 = performance.now(), D = on ? 700 : 450;
  const tick = t => { const k = E.clamp((t - t0) / D, 0, 1), e = 1 - (1 - k) ** 3; glowT = from + (on - from) * e; lights(); dirty = true; if (k < 1) glowRaf = requestAnimationFrame(tick); };
  glowRaf = requestAnimationFrame(tick);
}
function lights(L = lamp, S1 = S, v = V) {
  const c = kelvin(S1.bulb.K), f = v === V ? glowT : v.on ? 1 : 0, on = f * v.power, room = v.room * (1.55 - .75 * f), G = L.G, y = L.group.position.y, n = G.lights.length;
  L.paper.userData.u.uLit.value.copy(c).multiplyScalar(on * (V.mode === 'cut' && L === lamp ? .42 : .8));
  lampLights.forEach((l, i) => { const p = G.lights[i]; l.visible = !!p; if (p) { l.position.set(p[0] * CM, p[1] * CM + y, p[2] * CM); l.color.copy(c); l.intensity = on * .62 / n * E.clamp(G.sh.P.H / 45, .6, 2.4); } });
  MAT.glass.emissive.copy(c); MAT.glass.emissiveIntensity = on * 5;
  key.intensity = .12 + room * 3; scene.environmentIntensity = .06 + room * .85; wallMat.color.set(v.bg); MAT.bamboo.emissiveIntensity = 0;
  key.target.position.set(0, y + G.sh.P.H * CM * (S1.type === 'ceiling' ? -.9 : .5), 0); key.position.copy(key.target.position).add(new THREE.Vector3(-2.2, 3.4, 2.6));
}
function look() {
  const p = lamp.paper, cut = V.mode === 'cut'; const o = lamp.group.getObjectByName('paper'); if (o) o.visible = V.mode !== 'frame';
  if (!!p.clippingPlanes?.length !== cut) { p.clippingPlanes = cut ? [cutPlane] : []; p.needsUpdate = true; }
}
function bounds(L = lamp, S1 = S) {
  const b = L.G.shadeBox, y = L.group.position.y; let lo = b[1] * CM + y, hi = b[4] * CM + y, w = Math.max(b[3] - b[0], b[5] - b[2]) * CM;
  if (S1.type === 'ceiling') hi += Math.min(S1.drop * .55, 30) * CM; else { lo = 0; w = Math.max(w, L.G.foot * 2 * CM); }
  const o = L.G.outlet; return { lo, hi, w, ex: o ? Math.max(0, (o[0] + 7) * CM - w / 2) : 0 };
}
function frame(L = lamp, S1 = S, asp = cam.aspect, pad = 1.3) {
  const { lo, hi, w: w0, ex: ex0 } = bounds(L, S1), ex = L === TH ? 0 : ex0 * E.clamp(asp, .55, 1), w = w0 + ex, h = hi - lo, t = Math.tan(cam.fov * Math.PI / 360), d = Math.max(h * pad / 2 / t, w * pad / 2 / t / asp) + w * .4;
  const c = new THREE.Vector3(ex * .46, lo + h * .47, 0); cam.position.set(.34, S1.type === 'ceiling' ? -.02 : .2, 1).normalize().multiplyScalar(Math.min(d, 7.4)).add(c); orbit.target.copy(c); cam.lookAt(c);
}
function dims() {
  dimLine.visible = V.dims; $('dh').hidden = $('dw').hidden = !V.dims; if (!V.dims) return;
  const b = lamp.G.shadeBox, y = lamp.group.position.y, lo = S.type === 'ceiling' ? b[1] * CM + y : .004, hi = b[4] * CM + y, x0 = b[0] * CM, x1 = b[3] * CM, x = x1 + .07, yt = hi + .05, k = .018;
  dimLine.geometry.dispose(); dimLine.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x, lo, 0, x, hi, 0, x - k, lo, 0, x + k, lo, 0, x - k, hi, 0, x + k, hi, 0, x0, yt, 0, x1, yt, 0, x0, yt - k, 0, x0, yt + k, 0, x1, yt - k, 0, x1, yt + k, 0], 3));
  dimLine.userData = { h: [x, (lo + hi) / 2, 0], w: [(x0 + x1) / 2, yt, 0] }; $('dh').textContent = `${Math.round((hi - lo) * 100)} cm`; $('dw').textContent = `${Math.round((x1 - x0) * 100)} cm`;
}
let dirty = true, W = 0, H = 0;
function resize() { const r = stage.getBoundingClientRect(); if (!r.width || (r.width === W && r.height === H)) return; const first = !W; W = r.width; H = r.height; const pr = Math.min(devicePixelRatio || 1, 2); renderer.setPixelRatio(pr); renderer.setSize(W, H, false); composer.setPixelRatio(pr); composer.setSize(W, H); cam.aspect = W / H; cam.updateProjectionMatrix(); if (first && lamp.G) frame(); dirty = true; }
const ro = new ResizeObserver(resize); ro.observe(stage);
function draw() {
  bloom.strength = .2 * V.power * glowT; composer.render();
  if (V.dims && dimLine.userData.h) for (const [id, p] of [['dh', dimLine.userData.h], ['dw', dimLine.userData.w]]) { const v = new THREE.Vector3(...p).project(cam); $(id).style.transform = `translate(${(v.x + 1) / 2 * W}px,${(1 - v.y) / 2 * H}px) translate(${id === 'dh' ? '6px,-50%' : '-50%,-120%'})`; }
}
function loop() { requestAnimationFrame(loop); if ($('work').hidden) return; orbit.update(); if (dirty && W) { dirty = false; draw(); } }

let hiT = 0, raf = 0, B = null;
function refresh(fast = false) {
  if (fast) { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; rebuild(.5); }); clearTimeout(hiT); hiT = setTimeout(() => rebuild(1), 220); }
  else { clearTimeout(hiT); rebuild(1); }
}
function rebuild(q) { const G = lamp.set(drag ? { ...S, pts: E.untangle(S.pts).pts } : S, q); lights(); look(); dims(); dirty = true; editor(); if (q === 1) { B = E.bom(S, G); spec(); } else summary(E.bom(S, G)); }

/* ================= Панель ================= */
const TABS = { form: 'Form', ribs: 'Ribs', paper: 'Paper', stand: 'Base', light: 'Light' };
const path = (o, p) => p.split('.').reduce((a, k) => a[k], o), put = (o, p, v) => { const k = p.split('.'), l = k.pop(); k.reduce((a, x) => a[x], o)[l] = v; };
const sl = (p, label, a, b, step, un = '', show, o = {}) => ({ t: 'sl', p, label, a, b, step, un, show, ...o }), sg = (p, label, opts, show, o = {}) => ({ t: 'sg', p, label, opts, show, ...o }), sw = (p, label, opts, show, o = {}) => ({ t: 'sw', p, label, opts, show, ...o });
const pct = { view: v => Math.round(v * 100), read: v => v / 100 }, lampOnly = s => s.type !== 'ceiling', st = (...k) => s => s.type !== 'ceiling' && k.includes(s.stand.kind);
const extent = s => { const P = E.profile(s.pts, 200); return P; };
const CT = {
  form: [{ t: 'ed' }, sl('@H', 'Shade height', 10, 180, 1, 'cm'), sl('@D', 'Diameter', 10, 120, 1, 'cm'), sl('open', 'Minimum opening', 6, 30, 1, 'cm'), { t: 'hr' },
    sg('sec.kind', 'Cross section', { round: 'Round', poly: 'Faceted', lobe: 'Lobed' }), sl('sec.n', 'Sides', 3, 16, 1, '', s => s.sec.kind !== 'round'), sl('sec.soft', 'Softness', 0, 1, .01, '%', s => s.sec.kind !== 'round', pct), sl('sec.oval', 'Depth to width', .3, 1, .01, '%', null, pct), { t: 'hr' },
    sl('sec.twist', 'Twist', -270, 270, 5, '°', s => s.sec.kind !== 'round' || s.sec.oval < 1), sl('sec.bend', 'Bend', -30, 30, .5, 'cm'), sl('sec.wave', 'Wave', -20, 20, .5, 'cm')],
  ribs: [sg('ribs.mode', 'Ribbing', { spiral: 'Spiral', rings: 'Rings', free: 'Irregular', none: 'No ribs' }), sl('ribs.gap', 'Spacing', .8, 8, .1, 'cm', s => s.ribs.mode !== 'none'), sl('ribs.d', 'Rod thickness', .8, 5, .1, 'mm', s => s.ribs.mode !== 'none'), sl('ribs.dark', 'Visibility through paper', 0, 1, .01, '%', s => s.ribs.mode !== 'none', pct),
    { t: 'hint', x: 'A spiral uses one long rod and is the easiest to build. Irregular ribbing looks livelier, but every ring is cut separately.' }],
  paper: [sl('paper.crumple', 'Crumple strength', 0, 2, .01, '%', null, pct), sl('paper.crease', 'Crease size', .5, 4, .01, '%', s => s.paper.crumple > 0, pct), sl('paper.sag', 'Tension between ribs', 0, 1, .01, '%', s => s.ribs.mode !== 'none', pct), sl('paper.fiber', 'Fibres', 0, 1, .01, '%', null, pct), sw('paper.color', 'Colour', ['#f6efe0', '#fbf8f1', '#f3dfba', '#efc48f', '#e9b7a0', '#cfd3bd']),
    sg('paper.print', 'Print', { none: 'None', dip: 'Dipped', band: 'Band', sun: 'Circle', brush: 'Brush' }), sl('paper.size', 'Print size', .1, 1, .01, '%', s => s.paper.print !== 'none', pct), sw('paper.ink', 'Ink', ['#b8402a', '#2a2724', '#3c5470', '#c98a2b', '#5d6b4a'], s => s.paper.print !== 'none'), { t: 'hr' },
    sl('paper.strips', 'Vertical strips', 4, 32, 1), sl('paper.lap', 'Overlap', 3, 12, 1, 'mm'), sl('paper.gsm', 'Paper weight', 20, 120, 5, 'g/m²'), sl('paper.sheetW', 'Sheet width', 20, 150, 1, 'cm'), sl('paper.sheetL', 'Sheet length', 30, 1000, 1, 'cm')],
  stand: [sg('type', 'Type', { table: 'Table', floor: 'Floor', ceiling: 'Ceiling' }), sl('drop', 'Drop length', 10, 200, 1, 'cm', s => s.type === 'ceiling'),
    sg('stand.kind', 'Base', { wire: 'Wire legs', wood: 'Wooden legs', post: 'Pole', cross: 'Cross', none: 'No base' }, lampOnly), sl('stand.h', 'Base height', 2, 140, 1, 'cm', s => lampOnly(s) && s.stand.kind !== 'none'), sl('stand.n', 'Legs', 3, 6, 1, '', st('wire', 'wood')), sl('stand.splay', 'Splay', -4, 30, .5, 'cm', st('wire', 'wood', 'cross')), sl('stand.d', 'Thickness', 2, 30, 1, 'mm', s => lampOnly(s) && s.stand.kind !== 'none'),
    sg('stand.mat', 'Material', { black: 'Black', white: 'White', brass: 'Brass', wood: 'Light wood', dark: 'Dark wood' }, s => lampOnly(s) && s.stand.kind !== 'none'), sg('stand.shape', 'Foot', { disc: 'Disc', dome: 'Dome', drum: 'Block', stone: 'Stone' }, st('post')), sl('stand.base', 'Foot diameter', 8, 50, 1, 'cm', st('post')), sg('stand.frame', 'Central frame', { auto: 'Auto', handle: 'Handle', cross: 'Top cross' }, lampOnly), { t: 'hr' },
    sg('cord.on', 'Cord', { true: 'Yes', false: 'No' }), sl('cord.len', 'Length along the floor', 60, 400, 10, 'cm', s => lampOnly(s) && s.cord.on), sw('cord.color', 'Cord colour', ['#1c1b1a', '#efe9dc', '#a87f45', '#a83a22'], s => s.cord.on)],
  light: [sg('bulb.shape', 'Bulb', { a60: 'Pear', globe: 'Globe', candle: 'Candle' }), sl('bulb.n', 'Quantity', 1, 3, 1), sl('bulb.K', 'Colour temperature', 2200, 5000, 100, 'K'), sl('v.power', 'Brightness on screen', .15, 1.4, .01, '%', null, pct), { t: 'hr' }, sl('v.room', 'Room light', 0, 1, .01, '%', null, pct), sw('v.bg', 'Backdrop', ['#5d3f2d', '#cbc3b4', '#383531', '#6d6a55', '#7d3f2e'])]
};
const get = p => p === '@H' ? extent(S).H : p === '@D' ? extent(S).rMax * 2 : p.startsWith('v.') ? V[p.slice(2)] : path(S, p);
function setv(p, v, fast) {
  if (p.startsWith('v.')) { V[p.slice(2)] = v; store.set('view', V); lights(); dirty = true; return; }
  const form = p === '@D' || p === 'open' || p.startsWith('sec.'); if (form) { ends0 ??= clone(S.pts); S.pts = clone(ends0); }
  if (p === '@H') { const e = extent(S), k = v / e.H; S.pts.forEach(q => { q.y = (q.y - e.yMin) * k; if (q.h) { q.h[1] *= k; q.h[3] *= k; } }); } else if (p === '@D') { const k = v / (extent(S).rMax * 2); S.pts.forEach(q => { q.r = Math.max(1, q.r * k); if (q.h) { q.h[0] *= k; q.h[2] *= k; } }); } else put(S, p, v);
  if (form) S.pts = E.keepOpen(S.pts, E.minR(S));
  refresh(fast);
}
const cid = p => 'c-' + p.replace(/[^\w]/g, '-').replace('cord-on', 'cable');
function panel() {
  $('tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button role="tab" id="tab-${k}" aria-controls="ctl" aria-selected="${V.tab === k}" data-tab="${k}">${v}</button>`).join('');
  const top = $('ctl').scrollTop;
  $('ctl').innerHTML = CT[V.tab].map((c, i) => {
    if (c.show && !c.show(S)) return '';
    if (c.t === 'hr') return '<hr>'; if (c.t === 'hint') return `<p class="hint">${c.x}</p>`;
    if (c.t === 'ed') return `<div id="tools" role="toolbar" aria-label="Drawing tools">${Object.entries(TOOLS).map(([k, [l, key, d]]) => `<button data-tool="${k}" aria-label="${l}" title="${l} (${key})"><svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg></button>`).join('')}<button id="e-wide" aria-label="Large editor" title="Large editor"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 3h5v5M17 3l-6 6M8 17H3v-5M3 17l6-6"/></svg></button></div><svg id="ed" aria-label="Lamp profile"></svg>
      <div id="e-row"><div class="acts" id="e-pt"><button id="e-corner">Corner</button><button id="e-smooth">Smooth</button><button id="e-del">Delete point</button></div><div class="acts" id="e-pen" hidden><button id="e-done">Finish</button><button id="e-back">Undo point</button><button id="e-cancel">Cancel</button></div><div class="acts" id="e-zoom"><button data-z="1.25" aria-label="Zoom out">−</button><button data-z=".8" aria-label="Zoom in">+</button><button data-z="0">Fit</button></div></div><p class="hint" id="e-hint" role="status"></p>`;
    const v = get(c.p), id = cid(c.p);
    if (c.t === 'sl') { const x = c.view ? c.view(v) : v, f = c.view || (z => z); return `<div class="row"><label for="${id}">${c.label}</label><span class="num"><input id="${id}-n" data-i="${i}" type="number" aria-label="${c.label}, value" min="${f(c.a)}" max="${f(c.b)}" step="${c.view ? 1 : c.step}" value="${+(+x).toFixed(1)}">${c.un}</span><input type="range" id="${id}" data-i="${i}" min="${c.a}" max="${c.b}" step="${c.step}" value="${v}"></div>`; }
    if (c.t === 'sg') return `<div class="seg" role="group" aria-label="${c.label}"><span>${c.label}</span><div>${Object.entries(c.opts).map(([k, l]) => `<button data-p="${c.p}" data-v="${k}" aria-pressed="${String(v) === k}">${l}</button>`).join('')}</div></div>`;
    return `<div class="seg sw" role="group" aria-label="${c.label}"><span>${c.label}</span><div>${c.opts.map(k => `<button data-p="${c.p}" data-v="${k}" style="background:${k}" aria-label="Colour ${k}" aria-pressed="${v === k}"></button>`).join('')}<input type="color" id="${id}" data-color="${c.p}" aria-label="Custom colour" value="${esc(v)}"></div></div>`;
  }).join('');
  $('ctl').scrollTop = top; $('lname').value = S.name; editor();
}
function names() { document.querySelectorAll('.lampname').forEach(e => e.textContent = S.name); }
$('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b) return; V.tab = b.dataset.tab; store.set('view', V); $('ctl').scrollTop = 0; panel(); $('tab-' + V.tab).focus({ preventScroll: true }); };
$('ctl').addEventListener('input', e => {
  const t = e.target; if (t.dataset.color) { setv(t.dataset.color, t.value, true); return; }
  const c = CT[V.tab][t.dataset.i]; if (!c) return;
  if (t.type === 'range') { const v = +t.value; $(t.id + '-n').value = +(c.view ? c.view(v) : v).toFixed(1); setv(c.p, v, true); }
});
$('ctl').addEventListener('change', e => { const t = e.target, c = CT[V.tab][t.dataset.i]; if (t.type === 'number' && c && t.value !== '' && isFinite(t.value)) { const v = E.clamp(c.read ? c.read(+t.value) : +t.value, c.a, c.b); setv(c.p, c.step === 1 ? Math.round(v) : v); panel(); } else if (t.dataset.color) panel(); else if (t.type === 'range' && c.p === 'sec.oval') panel(); commit(); });
$('ctl').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return; let v = b.dataset.v; const p = b.dataset.p; if (p === 'cord.on') v = v === 'true';
  const was = S.type; if (p === 'stand.kind') { if (v === 'wood') S.stand.d = Math.max(12, S.stand.d); if (v === 'wire') S.stand.d = Math.min(6, S.stand.d); if (v === 'post' || v === 'cross') S.stand.d = Math.max(10, S.stand.d); }
  setv(p, v); if (p === 'type' && was !== v) frame(); panel(); commit();
  document.querySelector(`#ctl [data-p="${p}"][data-v="${b.dataset.v}"]`)?.focus({ preventScroll: true });
});
$('lname').oninput = e => { S.name = e.target.value; }; $('lname').onchange = () => { S.name = S.name.trim() || 'Lamp'; $('lname').value = S.name; commit(); names(); docs(); };

/* ---- редактор профиля ---- */
// tool: выбранный инструмент; pen: точки пути, который рисует перо; shp: фигура под рукой; manual: масштаб выставлен вручную
const TOOLS = { select: ['Select and edit', 'V', '<path d="M5 2l11 8-5 1 3 6-2 1-3-6-4 4z"/>'], pen: ['Pen', 'P', '<path d="M3 17l2-8 6-3 3 3-3 6zM3 17l6-6M11 6l3-3 3 3-3 3"/>'], circle: ['Circle', 'L', '<circle cx="10" cy="10" r="7"/>'], square: ['Square', 'M', '<rect x="3.5" y="3.5" width="13" height="13"/>'], free: ['Freehand', 'N', '<path d="M3 14c2-9 5-10 6-6s-3 8 0 8 3-6 8-8"/>'] };
const HINT = { select: 'Drag points or handles. Click the line to add a point. Grid is 10 cm.', pen: 'Click for straight lines, drag for curves. The new line replaces the profile.', circle: 'Drag to place a circle: it replaces the profile at its height. Click to turn the whole lamp into a circle.', square: 'Drag to place a square: it replaces the profile at its height. Click to turn the whole lamp into a square.', free: 'Draw one line to the right of the axis, top to bottom.' };
let sel = -1, box = null, drag = null, ink = [], tool = 'select', pen = [], hover = null, shp = null, manual = false, note = '';
const CUT = 'The line crossed itself, so the extra loop was cut off.', LOST = 'The line crosses itself so that most of the lamp would be cut off. Move the points apart.';
const r1 = v => Math.round(v * 10) / 10, unit = () => box[2] / ($('ed').getBoundingClientRect().width || 360);
// Shift держит направление кратным 45 градусам
const ortho = (x, y) => { const l = Math.hypot(x, y), a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * Math.PI / 4; return [Math.cos(a) * l, Math.sin(a) * l]; };
function editor() {
  const ed = $('ed'); if (!ed) return; const P = E.profile(S.pts, 160), r = ed.getBoundingClientRect(), asp = (r.width || 360) / (r.height || 270), draft = tool !== 'select';
  if (!box || !(drag || pen.length || manual)) { let h = P.H * 1.22 + 2, w = Math.max(P.rMax * 2.3, h * asp); h = Math.max(h, w / asp); box = [-w / 2, -(P.yMin + P.H / 2) - h / 2, w, h]; }
  else if (Math.abs(box[2] / box[3] - asp) > .01) { const [x, y, w, h] = box, w2 = Math.max(w, h * asp), h2 = w2 / asp; box = [x - (w2 - w) / 2, y - (h2 - h) / 2, w2, h2]; }
  const u = box[2] / (r.width || 360), line = (Q, k = 1) => Array.from(Q.R, (v, i) => `${(v * k).toFixed(2)},${(-Q.Y[i]).toFixed(2)}`), rp = line(P), lp = line(P, -1).reverse();
  const step = box[3] > 400 ? 50 : 10; let g = ''; for (let x = Math.ceil(box[0] / step) * step; x < box[0] + box[2]; x += step) g += `M${x},${box[1]}v${box[3]}`; for (let y = Math.ceil(box[1] / step) * step; y < box[1] + box[3]; y += step) g += `M${box[0]},${y}h${box[2]}`;
  const r0 = E.minR(S), red = q => E.untangle(q).cut.map(c => path(`M${line(E.profile(c, 80)).join('L')}`, '#ff6a4a', 2.6, `stroke-dasharray="${u * 5} ${u * 3}"`)).join('');
  const path = (d, col, w, x = '') => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${u * w}" pointer-events="none" ${x}/>`;
  const dot = (p, on) => { const s = u * (on ? 7 : 5.5), a = `fill="${on ? '#ffb867' : '#1b1714'}" stroke="${on ? '#ffb867' : '#f3ede2'}" stroke-width="${u * 1.6}" pointer-events="none"`; return p.c ? `<rect x="${p.r - s}" y="${-p.y - s}" width="${s * 2}" height="${s * 2}" ${a}/>` : `<circle cx="${p.r}" cy="${-p.y}" r="${s}" ${a}/>`; };
  const whisk = (p, h, k, hit) => Math.hypot(h[k], h[k + 1]) < u * 2 ? '' : path(`M${p.r},${-p.y}l${h[k]},${-h[k + 1]}`, '#ffb867', 1.2) + `<circle cx="${p.r + h[k]}" cy="${-p.y - h[k + 1]}" r="${u * 4}" fill="#ffb867" pointer-events="none"/>` + (hit ? `<circle class="hit" data-h="${k}" cx="${p.r + h[k]}" cy="${-p.y - h[k + 1]}" r="${u * 12}"/>` : '');
  let top = '';
  if (!draft) {
    const H = E.handles(S.pts), n = S.pts.length - 1; if (sel > n) sel = -1;
    top = `<path class="hot" d="M${rp.join('L')}" stroke-width="${u * 20}"/>` + path(`M${rp.join('L')}`, '#f3ede2', 2) + S.pts.map((p, i) => dot(p, i === sel) + `<circle class="hit" data-k="${i}" tabindex="0" role="button" aria-label="Point ${i + 1}: radius ${p.r.toFixed(0)}, height ${p.y.toFixed(0)} cm" cx="${p.r}" cy="${-p.y}" r="${u * 12}"/>`).join('');
    if (drag) top += red(S.pts);
    if (sel >= 0) top += (sel ? whisk(S.pts[sel], H[sel], 0, 1) : '') + (sel < n ? whisk(S.pts[sel], H[sel], 2, 1) : '');
  } else if (pen.length) {
    const d = q => `M${line(E.profile(q, 160)).join('L')}`, l = pen[pen.length - 1];
    if (pen.length > 1) top += path(d(pen), '#ffb867', 2.4) + red(pen);
    if (hover && !drag) top += path(d([l, { ...hover, c: true, h: [0, 0, 0, 0] }]), '#ffb867', 1.2, `stroke-dasharray="${u * 4} ${u * 4}"`);
    top += pen.map((p, i) => dot(p, i === pen.length - 1)).join('') + (l.h[0] || l.h[1] ? whisk(l, l.h, 0) : '') + whisk(l, l.h, 2);
  } else if (shp) { const Q = E.profile(shp, 160); top = path(`M${line(Q).join('L')}`, '#ffb867', 2.4) + path(`M${line(Q, -1).join('L')}`, '#ffb867', 1.4); }
  else if (ink.length) top = path(`M${ink.map(p => p.join(',')).join('L')}`, '#ffb867', 2.4);
  ed.setAttribute('viewBox', box.join(' ')); ed.setAttribute('class', tool);
  ed.innerHTML = `<rect x="${-r0}" y="${box[1]}" width="${r0 * 2}" height="${box[3]}" fill="#ff6a4a" fill-opacity=".07"/>` + path(g, '#3a332c', 1) + `<path d="M${rp.join('L')}L${lp.join('L')}Z" fill="#ffd9a0" fill-opacity="${draft ? .07 : .16}"/>` + path(`M${lp.join('L')}`, '#7d7264', 1.4) + (draft ? path(`M${rp.join('L')}`, '#7d7264', 1.4) : '') + path(`M0,${box[1]}v${box[3]}`, '#7d7264', 1, `stroke-dasharray="${u * 5} ${u * 5}"`) + top;
  document.querySelectorAll('#tools [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool)); $('work').classList.toggle('wide', !!V.wide); $('e-wide').setAttribute('aria-pressed', !!V.wide);
  const p = draft ? null : S.pts[sel]; $('e-pt').hidden = draft; $('e-pen').hidden = tool !== 'pen'; $('e-done').disabled = pen.length < 2; $('e-back').disabled = $('e-cancel').disabled = !pen.length;
  $('e-corner').disabled = $('e-smooth').disabled = !p; $('e-corner').setAttribute('aria-pressed', !!p?.c); $('e-smooth').setAttribute('aria-pressed', !!p && !p.c); $('e-del').disabled = !p || S.pts.length < 3;
  $('e-hint').textContent = note || (pen.length ? 'Click the last point or press Enter to finish. Shift keeps 45° angles, Alt breaks the handles.' : p ? `Radius ${p.r.toFixed(1)} cm. Arrow keys move the point by 0.5 cm. Alt with a drag pulls out or breaks the handles.` : HINT[tool]);
}
const epos = e => { const m = $('ed').getScreenCTM(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [p.x, -p.y]; };
// новая форма целиком: сверху вниз, низ на нуле
function adopt(pts) {
  if (pts[0].y < pts[pts.length - 1].y) pts = E.reverse(pts);
  const X = E.tidy(pts, E.minR(S)); if (!X.ok) { note = LOST; editor(); return false; } pts = X.pts;
  const P = E.profile(pts, 200); if (P.H < 4 || pts.length > MAXP) { note = P.H < 4 ? 'The shape is too flat. Make it at least 4 cm high.' : `Too many points, the limit is ${MAXP}.`; editor(); return false; }
  S.pts = pts.map(p => ({ r: r1(E.clamp(p.r, 1, 90)), y: r1(p.y - P.yMin), c: !!p.c, ...(p.h ? { h: p.h.map(v => Math.round(v * 100) / 100) } : {}) }));
  pen = []; hover = null; sel = -1; tool = 'select'; manual = false; box = null; note = X.cut.length ? CUT : ''; rebuild(1); panel(); commit(); return true;
}
// после правки точек: держим просвет, срезаем петли; если петля съела лампу, возвращаем прежнюю линию
function settle() {
  const X = E.tidy(S.pts, E.minR(S)), at = S.pts[sel];
  if (!X.ok || X.pts.length > MAXP) { S.pts = JSON.parse(last).pts; note = LOST; if (sel >= S.pts.length) sel = -1; }
  else { S.pts = X.pts; if (X.cut.length) { note = CUT; sel = S.pts.findIndex(p => p.r === at?.r && p.y === at?.y); } }
  rebuild(1); commit();
}
function penBack() { pen.pop(); hover = null; editor(); }
function setTool(t) { if (pen.length > 1 && t !== 'pen' && !adopt(pen)) return; if (t !== 'pen') pen = []; tool = t; sel = -1; note = ''; hover = null; editor(); }
function zoom(f, x = box[0] + box[2] / 2, y = box[1] + box[3] / 2) { if (!f) { manual = false; if (!pen.length) box = null; else { const P = E.profile([...S.pts, ...pen], 300), h = P.H * 1.3, w = P.rMax * 2.4; box = [-w / 2, -(P.yMin + P.H / 2) - h / 2, w, h]; } } else { f = E.clamp(box[3] * f, 8, 500) / box[3]; box = [x - (x - box[0]) * f, y - (y - box[1]) * f, box[2] * f, box[3] * f]; manual = true; } editor(); }
$('ctl').addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey) || !$('ed')?.contains(e.target)) return; e.preventDefault(); const [x, y] = epos(e); zoom(Math.exp(E.clamp(e.deltaY, -60, 60) * .006), x, -y); }, { passive: false });
$('ctl').addEventListener('pointerdown', e => {
  const ed = $('ed'); if (!ed || !ed.contains(e.target) || e.button || drag) return; const [x, y] = epos(e), d = e.target.dataset; note = '';
  if (tool === 'free') { ink = [[Math.max(E.minR(S), x), -y]]; drag = { ink: 1 }; }
  else if (tool === 'pen') {
    const side = x < 0 ? -1 : 1, l = pen[pen.length - 1]; let px = Math.abs(x), py = y;
    if (l && Math.hypot(l.r - px, l.y - y) < unit() * 10) { if (pen.length > 1) adopt(pen); e.preventDefault(); return; }
    if (pen.length >= MAXP) { note = `The limit is ${MAXP} points.`; editor(); return; }
    if (l && e.shiftKey) { const o = ortho(px - l.r, py - l.y); px = l.r + o[0]; py = l.y + o[1]; }
    pen.push({ r: r1(E.clamp(px, E.minR(S), 90)), y: r1(py), c: true, h: [0, 0, 0, 0] }); drag = { pen: side };
  }
  else if (tool !== 'select') { drag = { shape: 1, y, x: e.clientX, cy: e.clientY }; }
  else if (d.h) drag = { k: sel, h: +d.h };
  else if (d.k) { sel = +d.k; drag = { k: sel, pull: e.altKey, r: S.pts[sel].r, y: S.pts[sel].y }; }
  else if (e.target.classList.contains('hot')) { const n = E.nearest(S.pts, x, y); if (S.pts.length < MAXP && n.t > 0 && n.t < 1) { S.pts = E.split(S.pts, n.i, n.t); sel = n.i + 1; const p = S.pts[sel]; drag = { k: sel, r: p.r, y: p.y }; } }
  else { sel = -1; editor(); return; }
  e.preventDefault(); editor();
});
addEventListener('pointermove', e => {
  if (!$('ed') || (!drag && !pen.length)) return; let [x, y] = epos(e); const u = unit();
  if (!drag) { if (e.pointerType === 'touch') return; const l = pen[pen.length - 1]; x = Math.abs(x); if (e.shiftKey) { const o = ortho(x - l.r, y - l.y); x = l.r + o[0]; y = l.y + o[1]; } hover = $('ed').contains(e.target) ? { r: E.clamp(x, E.minR(S), 90), y } : null; editor(); return; }
  if (drag.ink) { const l = ink[ink.length - 1]; if (Math.hypot(l[0] - x, l[1] + y) > box[2] / 150) ink.push([Math.max(E.minR(S), x), -y]); editor(); return; }
  if (drag.shape) { // почти равные стороны прилипают к правильной фигуре, Shift делает её всегда
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.cy) < 5) return; let R = E.clamp(Math.abs(x), 2, 90), h = y - drag.y; if (e.shiftKey || Math.abs(Math.abs(h) / (R * 2) - 1) < .07) h = (h < 0 ? -1 : 1) * R * 2;
    const a = Math.min(drag.y, drag.y + h), b = Math.max(drag.y, drag.y + h); note = `${Math.round(R * 2)} × ${Math.round(b - a)} cm`; shp = b - a < 2 ? null : E.primitive(tool, S.pts, a, b, R, E.minR(S)); editor(); return; }
  const aim = p => { let d = [x - p.r, y - p.y]; if (e.shiftKey) d = ortho(...d); return Math.hypot(...d) < u * 5 ? null : d; };
  if (drag.pen) { x *= drag.pen; const p = pen[pen.length - 1], d = aim(p); if (!d) p.h = [0, 0, 0, 0], p.c = true; else if (e.altKey) { p.h[2] = d[0]; p.h[3] = d[1]; p.c = true; } else { p.h = [-d[0], -d[1], ...d]; p.c = false; } pen = E.keepOpen(pen, E.minR(S)); editor(); return; }
  const p = S.pts[drag.k]; if (!p) return;
  if (drag.h !== undefined) { const h = p.h = p.h || E.handles(S.pts)[drag.k], k = drag.h, o = 2 - k, d = aim(p) || [0, 0], l = Math.hypot(...d), m = Math.hypot(h[o], h[o + 1]); if (e.altKey) p.c = true; h[k] = d[0]; h[k + 1] = d[1]; if (!p.c && l) { h[o] = -d[0] / l * m; h[o + 1] = -d[1] / l * m; } }
  else if (drag.pull) { const d = aim(p); if (!d) return; p.h = [-d[0], -d[1], ...d]; p.c = false; const a = S.pts[drag.k - 1] || p, b = S.pts[drag.k + 1] || p; if (d[0] * (b.r - a.r) + d[1] * (b.y - a.y) < 0) p.h = [...d, -d[0], -d[1]]; }
  else {
    if (!drag.go && Math.hypot(x - drag.r, y - drag.y) < u * 4) return; drag.go = 1;
    if (e.shiftKey) Math.abs(x - drag.r) > Math.abs(y - drag.y) ? y = drag.y : x = drag.r;
    const was = [p.r, p.y]; p.r = r1(E.clamp(x, 1, 90)); p.y = r1(E.clamp(y, -box[1] - box[3], -box[1])); if (E.profile(S.pts, 200).H < 4) [p.r, p.y] = was;
  }
  S.pts = E.keepOpen(S.pts, E.minR(S)); refresh(true); editor();
});
function drop(e) {
  if (!drag) return; const d = drag; drag = null;
  if (d.pen) { if (e.type === 'pointercancel') pen.pop(); editor(); return; }
  if (d.shape) {
    const q = shp, t = note; shp = null; note = ''; if (e.type === 'pointercancel') { editor(); return; }
    if (q) adopt(q); else if (!t) { const P = E.profile(S.pts, 200), R = Math.min(90, Math.max(E.minR(S) * 1.25, P.H / 2)), m = P.yMin + P.H / 2; adopt(E.primitive(tool, [{ r: 1, y: m }, { r: 1, y: m }], m - R, m + R, R, E.minR(S))); } else editor(); return;
  }
  if (d.ink) { let q = ink.map(([x, y]) => [x, -y]); ink = [];
    if (q.length > 5) { if (q[0][1] < q[q.length - 1][1]) q.reverse(); const eps = box[3] * .012, out = []; // Дуглас-Пекер
      const rdp = (a, b) => { let m = 0, k = -1; const [ax, ay] = q[a], [bx, by] = q[b], l = Math.hypot(bx - ax, by - ay) || 1; for (let i = a + 1; i < b; i++) { const v = Math.abs((bx - ax) * (ay - q[i][1]) - (ax - q[i][0]) * (by - ay)) / l; if (v > m) { m = v; k = i; } } if (m > eps) { rdp(a, k); rdp(k, b); } else out.push(q[b]); };
      out.push(q[0]); rdp(0, q.length - 1); adopt(out.slice(0, MAXP).map(([r, y]) => ({ r, y, c: false }))); } else editor();
    return;
  }
  settle(); panel();
}
addEventListener('pointerup', drop); addEventListener('pointercancel', drop); addEventListener('resize', () => editor());
$('ctl').addEventListener('click', e => {
  const b = e.target.closest('button'), p = S.pts[sel]; if (!b) return; const t = b.dataset.tool, id = b.id;
  if (t) setTool(t); else if (b.dataset.z) zoom(+b.dataset.z);
  else if (id === 'e-wide') { V.wide = !V.wide; store.set('view', V); $('work').classList.toggle('wide', V.wide); editor(); resize(); }
  else if (id === 'e-corner' && p) { p.c = true; p.h = [0, 0, 0, 0]; settle(); } else if (id === 'e-smooth' && p) { p.c = false; delete p.h; settle(); }
  else if (id === 'e-del') delPt(); else if (id === 'e-done' && pen.length > 1) adopt(pen); else if (id === 'e-back') penBack(); else if (id === 'e-cancel') { pen = []; note = ''; editor(); }
});
function delPt() { if (sel < 0 || S.pts.length < 3) return; const c = S.pts.filter((_, i) => i !== sel); if (E.profile(c, 200).H < 4) return; S.pts = c; sel = -1; settle(); }
$('ctl').addEventListener('focusin', e => { if (e.target.dataset?.k && !drag && sel !== +e.target.dataset.k) { sel = +e.target.dataset.k; editor(); $('ed').querySelector(`[data-k="${sel}"]`).focus(); } });
addEventListener('keydown', e => {
  if (!$('ed') || view !== 'constructor' || drag || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (pen.length) { const k = e.key; if (k === 'Enter') { if (pen.length > 1) adopt(pen); } else if (k === 'Escape') { pen = []; note = ''; editor(); } else if (k === 'Backspace' || k === 'Delete') penBack(); else return; e.preventDefault(); return; }
  const t = Object.keys(TOOLS).find(k => 'Key' + TOOLS[k][1] === e.code); if (t) { e.preventDefault(); setTool(t); return; }
  if (e.key === 'Escape') { setTool('select'); return; }
  const p = S.pts[sel], d = { ArrowLeft: [-.5, 0], ArrowRight: [.5, 0], ArrowUp: [0, .5], ArrowDown: [0, -.5] }[e.key]; if (!p || tool !== 'select') return;
  if (d && !e.target.closest('#modes,#tabs,header')) { e.preventDefault(); const foc = e.target.dataset?.k, was = [p.r, p.y]; p.r = E.clamp(p.r + d[0], 1, 90); p.y += d[1]; if (E.profile(S.pts, 200).H < 4) [p.r, p.y] = was; settle(); if (foc) $('ed').querySelector(`[data-k="${sel}"]`)?.focus(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delPt(); }
});
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !/^(text|number)$/.test(e.target.type)) { e.preventDefault(); e.shiftKey ? travel(redo, undo) : travel(undo, redo); } });

/* ---- кнопки над сценой ---- */
function bars() {
  const m = [['lamp', 'Lamp'], ['cut', 'Section'], ['frame', 'Frame']];
  $('modes').innerHTML = m.map(([k, l]) => `<button data-m="${k}" aria-pressed="${V.mode === k}"><span>${l}</span></button>`).join('') + `<button data-a="dims" aria-pressed="${V.dims}" style="margin-left:auto"><span>Dimensions</span></button><button id="fit" data-a="fit"><span>Fit view</span></button><button data-a="undo" ${undo.length ? '' : 'disabled'}><span>Undo</span></button><button data-a="redo" ${redo.length ? '' : 'disabled'}><span>Redo</span></button>`;
}
$('modes').onclick = e => { const b = e.target.closest('button'); if (!b) return; const { m, a } = b.dataset; if (m) V.mode = m; if (a === 'dims') V.dims = !V.dims; if (a === 'fit') frame(); if (a === 'undo') travel(undo, redo); if (a === 'redo') travel(redo, undo); store.set('view', V); look(); lights(); dims(); bars(); dirty = true; $('modes').querySelector(m ? `[data-m="${m}"]` : `[data-a="${a}"]`)?.focus(); };
$('sw').onclick = () => setLight(!V.on); $('sw').setAttribute('aria-checked', V.on); $('swt').textContent = V.on ? 'On' : 'Off';

// клик по самой лампе тоже щёлкает выключателем, если это не поворот камеры
let tap = null; const ray = new THREE.Raycaster(), hits = e => { const q = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - q.left) / q.width * 2 - 1, 1 - (e.clientY - q.top) / q.height * 2), cam); const b = lamp.G.shadeBox, y = lamp.group.position.y; return ray.ray.intersectsBox(new THREE.Box3(new THREE.Vector3(b[0] * CM, b[1] * CM + y, b[2] * CM), new THREE.Vector3(b[3] * CM, b[4] * CM + y, b[5] * CM))); };
canvas.addEventListener('pointerdown', e => tap = [e.clientX, e.clientY, performance.now()]);
canvas.addEventListener('pointerup', e => { if (tap && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 5 && performance.now() - tap[2] < 350 && hits(e)) setLight(!V.on); tap = null; });
canvas.addEventListener('pointermove', e => { if (!e.buttons) canvas.style.cursor = hits(e) ? 'pointer' : ''; });

/* ================= Материалы ================= */
const num = (v, d = 1) => v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d }), mtr = cm => num(Math.ceil(cm / 10) / 10);
const sheetsWord = n => n === 1 ? 'sheet' : 'sheets';
function summary(b) { $('sum').innerHTML = `<span>${num(b.D, 0)} × ${num(b.H, 0)} cm</span><span>paper ${num(b.cut / 1e4, 2)} m²</span>${b.rib ? `<span>bamboo ${num(b.rib / 100, 0)} m</span>` : ''}`; }
function bill() {
  const b = B, G = lamp.G, s = S, st = s.stand, P = G.sh.P;
  const r = [];
  r.push(['Washi or mulberry paper', `${s.paper.sheetW} × ${s.paper.sheetL} cm sheet, ${s.paper.gsm} g/m². Net surface ${num(b.net / 1e4, 2)} m², weight ${num(b.grams, 0)} g`, isNaN(b.sheets) ? 'strip exceeds sheet' : `${b.sheets} ${sheetsWord(b.sheets)}`]);
  r.push(['Paper strips', `Up to ${num(b.sw)} cm wide, ${num(b.sl, 0)} cm long`, `${b.N} pcs`]);
  if (b.rib) r.push([{ spiral: 'Rod for the spiral', rings: 'Rod rings', free: 'Irregular rod rings' }[s.ribs.mode], `Bamboo or rattan, ${num(s.ribs.d)} mm diameter, ${num(G.rb.gap)} cm spacing, ${s.ribs.mode === 'spiral' ? G.rb.count + ' turns' : G.rb.count - 2 + ' rings'}`, `${mtr(b.rib)} m`]);
  r.push(['Two hoops', `Top ${num(P.rTop * 2)} cm, bottom ${num(P.rBot * 2)} cm in diameter`, `${mtr(b.hoop * 1.1)} m`]);
  r.push(s.type === 'ceiling' ? ['Stretcher', '3 mm steel wire: two uprights and two crossbars', `${mtr(b.wire * 1.05)} m`] : G.frameKind === 'handle' ? ['Central frame with handle', '4 mm steel wire, bent into a handle above the top opening', `${mtr(b.wire * 1.05)} m`] : ['Central rod and top cross', '5 mm rod, four 4 mm arms hooked to the top hoop', `${mtr(b.wire * 1.05)} m`]);
  if (G.rings) r.push(['Steel rings', `Tied to the hoops: ${G.frameKind === 'cross' ? G.rings - 4 + ' at the bottom, 4 at the top' : 'all at the bottom'}`, `${G.rings} pcs`]);
  if (s.type !== 'ceiling' && st.kind !== 'none') {
    const m = NAMES[st.mat], l = G.legLen, one = num(l / Math.max(1, G.legs), 0);
    r.push(st.kind === 'wire' ? ['Wire legs', `${m}, ${st.d} mm diameter, ${num(G.ball * 20, 0)} mm ball feet, pass through the rings into the socket hub`, `${G.legs} × ${one} cm`] : st.kind === 'wood' ? ['Legs and support ring', `${m}, tapered from ${num(st.d * 1.5, 0)} to ${num(st.d * .9, 0)} mm`, `${G.legs} × ${one} cm`] : st.kind === 'post' ? ['Pole', `${m} tube, ${st.d} mm diameter, cord runs inside`, `${one} cm`] : ['Cross base', `${m}, two slotted planks, ${st.h} cm high, ${num(Math.max(1.6, st.d * .14), 1)} cm thick`, `2 × ${num(l / 2, 0)} cm`]);
    if (st.kind === 'post') r.push(['Foot', { disc: '12 mm steel disc', dome: 'Cast dome', drum: 'Wooden cylinder', stone: 'Drilled stone' }[st.shape], `⌀ ${st.base} cm`]);
  }
  const bl = E.BULBS[s.bulb.shape]; r.push([`LED bulb, ${bl.name}`, `${bl.cap}, ${s.bulb.K} K, about ${num(b.lm / s.bulb.n, 0)} lm or ${num(Math.ceil(b.watt), 0)} W each`, `${s.bulb.n} ${s.bulb.n > 1 ? 'pcs' : 'pc'}`], ['Socket', bl.cap, `${s.bulb.n} ${s.bulb.n > 1 ? 'pcs' : 'pc'}`]);
  if (s.cord.on) r.push(s.type === 'ceiling' ? ['Cord and ceiling canopy', '2 × 0.75 mm² cable', `${mtr(G.cordLen + P.H / 2 + 15)} m`] : ['Cord, switch, plug', '2 × 0.75 mm² cable', `${mtr(G.cordLen + P.H / 2 + 10)} m`]);
  r.push(['Glue', 'Wheat starch paste or thinned PVA', 'as needed']);
  return r;
}
function spec() {
  const b = B, G = lamp.G, s = S, P = G.sh.P; summary(b); docs(); names();
  $('figs').innerHTML = [[`${num(b.cut / 1e4, 2)} m²`, 'of paper, overlap included'], [`${mtr(b.rib + b.hoop * 1.1)} m`, 'of rod with 10% spare'], [String(b.N), 'strips to cut'], [`${b.lm} lm`, 'of light is enough']].map(([x, y]) => `<div><b>${x}</b><span>${y}</span></div>`).join('');
  $('bill').tBodies[0].innerHTML = bill().map(([a, c, d]) => `<tr><td>${a}<small>${c}</small></td><td>${d}</td></tr>`).join('');
  $('chk').innerHTML = b.checks.map(([l, t]) => `<li class="l${l}">${t}</li>`).join('');
  $('pat').innerHTML = E.pattern(s, G, b, false).svg;
  const big = Math.min(P.rMax, P.H) > 2 * Math.max(P.rTop, P.rBot) ? ' The plate will not pass through the opening in one piece, so cut it into parts and assemble them inside.' : '';
  const flat = s.sec.kind === 'round' && s.sec.oval > .97 && !s.sec.bend && !s.sec.wave;
  $('pnote').textContent = flat ? `Cut ${b.N} strips. Eight plates fanned around the axis are a sensible start for a removable mould.${big}` : `Cut ${b.N} strips. The section is not round or the axis is bent, so this pattern is an average: trim strips in place and shape each plate for its own angle.${big}`;
  steps();
}

/* ---- документация ---- */
let docMode = 'lamp', docInk = store.get('ink', 'Persimmon'), docSeen = false, docT = 0; if (!D.INKS[docInk]) docInk = 'Persimmon';
const docSheets = () => docMode === 'lamp' ? D.lampSheets(S, lamp.G, B, bill()) : D.familySheets(saved.length > 1 ? saved.map(x => sane(x.s)) : E.PRESETS);
function docs(now) {
  if (!docSeen) return; clearTimeout(docT); docT = setTimeout(() => {
    $('sheets').innerHTML = docSheets().map(p => `<div>${D.svg(p, D.INKS[docInk], false)}</div>`).join('');
    $('dmode').innerHTML = [['lamp', 'This lamp'], ['family', saved.length > 1 ? 'My saved lamps' : 'Whole library']].map(([k, l]) => `<button data-d="${k}" aria-pressed="${docMode === k}">${l}</button>`).join('');
    $('dink').innerHTML = Object.entries(D.INKS).map(([k, c]) => `<button data-ink="${k}" style="background:${c}" aria-label="${k} ink" aria-pressed="${docInk === k}"></button>`).join('');
  }, now ? 0 : 350);
}
$('sheets').onclick = () => $('sheets').classList.toggle('zoom');
$('docs').onclick = e => { const b = e.target.closest('[data-d],[data-ink]'); if (!b) return; if (b.dataset.d) docMode = b.dataset.d; else { docInk = b.dataset.ink; store.set('ink', docInk); } docs(true); };

/* ---- пять шагов изготовления, нарисованы по текущей форме ---- */
function steps() {
  const P = E.profile(S.pts, 60), k = 62 / Math.max(P.H, P.rMax * 2), X = r => (50 + r * k).toFixed(1), Y = y => (50 - (y - P.yMin - P.H / 2) * k).toFixed(1), mer = c => Array.from({ length: 61 }, (_, i) => `${X(P.R[i] * c)},${Y(P.Y[i])}`);
  const out = `M${mer(1).join('L')}L${mer(-1).reverse().join('L')}Z`, m = (c, w = .7, col = '#12110f') => `<path d="M${mer(c).join('L')}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
  const rib = (n, a = 1, col = '#8a6230') => Array.from({ length: n }, (_, i) => { const j = Math.round((i + .5) / n * 60), r = P.R[j]; return `<path d="M${X(-r)},${Y(P.Y[j])}Q50,${(+Y(P.Y[j]) + r * k * .22).toFixed(1)} ${X(r)},${Y(P.Y[j])}" fill="none" stroke="${col}" stroke-width=".8" opacity="${a}"/>`; }).join('');
  const plate = c => `<path d="M${mer(c).join('L')}L${mer(c * .55).reverse().join('L')}Z" fill="#c69d68" stroke="#5a3b1c" stroke-width=".5"/>`, strip = (a, b) => `<path d="M${mer(a).join('L')}L${mer(b).reverse().join('L')}Z" fill="#fffaf0" stroke="#cdbfa5" stroke-width=".4"/>`;
  const n = 13, disc = P.rMax * k, T = [
    ['Mould', 'Wooden plates are fanned around an axis. Notches run along their edges.', plate(-1) + plate(1) + plate(-.62) + plate(.62) + plate(.12)],
    ['Bamboo', 'A thin rod is wound through the notches and tied to the hoops.', `<g opacity=".45">${plate(-1) + plate(1) + plate(-.62) + plate(.62) + plate(.12)}</g>` + rib(n)],
    ['Paper', 'Strips are glued onto the ribs edge to edge with a small overlap.', rib(n) + strip(-1, -.8) + strip(-.8, -.45) + strip(-.45, 0) + strip(0, .45) + `<g opacity=".5">${rib(n, .6)}</g>` + m(1) + m(.8, .4)],
    ['Drying', 'The glue sets and the paper tightens. The plates come out through the opening.', `<path d="${out}" fill="#fffaf0" stroke="#12110f" stroke-width=".7"/>` + rib(n, .5) + [-.8, -.45, 0, .45, .8].map(c => m(c, .4, '#cdbfa5')).join('')],
    ['Folding', 'The empty shell collapses into a disc. A stretcher gives it volume again.', Array.from({ length: 7 }, (_, i) => `<ellipse cx="50" cy="${64 - i * 3.2}" rx="${(disc * (1 - Math.abs(i - 3) * .07)).toFixed(1)}" ry="${(disc * .2).toFixed(1)}" fill="#fffaf0" stroke="#8a6230" stroke-width=".7"/>`).join('') + `<ellipse cx="50" cy="44.5" rx="${(P.rTop * k).toFixed(1)}" ry="${(P.rTop * k * .22).toFixed(1)}" fill="#c9b793" stroke="#12110f" stroke-width=".6"/>`]
  ];
  $('steps').innerHTML = T.map(([h, p, s]) => `<li><svg viewBox="0 0 100 100" aria-hidden="true">${s}</svg><h3>${h}</h3><p>${p}</p></li>`).join('');
}

/* ================= Библиотека ================= */
let LT = 'all', thumbs = {}, saved = store.get('saved', []).filter(x => x && sane(x.s) && Array.isArray(x.img));
const TN = { table: 'Table', ceiling: 'Ceiling', floor: 'Floor' };
function library() {
  $('ltabs').innerHTML = [['all', 'All'], ...Object.entries(TN), ...(saved.length ? [['mine', 'Saved']] : [])].map(([k, v]) => `<button data-l="${k}" aria-pressed="${LT === k}">${v}</button>`).join('');
  const L = LT === 'mine' ? saved.map((x, i) => [x.s, x.img, 'm' + i]) : E.PRESETS.map((p, i) => [p, thumbs[i], 'p' + i]).filter(([p]) => LT === 'all' || p.type === LT);
  $('grid').innerHTML = L.map(([p, img, id]) => { const P = E.profile(p.pts, 80); return `<div class="cell"><button class="card" data-c="${id}">${imgs(img)}<span><b>${esc(p.name)}</b>${num(P.rMax * 2, 0)} × ${num(P.H + E.yBase(p), 0)} cm</span></button>${id[0] === 'm' ? `<button class="del" data-del="${id.slice(1)}">Delete</button>` : ''}</div>`; }).join('');
}
$('ltabs').onclick = e => { const b = e.target.closest('[data-l]'); if (b) { LT = b.dataset.l; library(); $('ltabs').querySelector(`[data-l="${LT}"]`).focus(); } };
$('grid').onclick = e => {
  const d = e.target.closest('[data-del]'); if (d) { saved.splice(+d.dataset.del, 1); store.set('saved', saved); if (!saved.length) LT = 'all'; library(); docs(); return; }
  const c = e.target.closest('[data-c]'); if (!c) return; const i = +c.dataset.c.slice(1); load(clone(c.dataset.c[0] === 'm' ? saved[i].s : E.PRESETS[i])); show('constructor');
};
function load(s) { const n = sane(s); if (!n) return false; S = n; sel = -1; box = null; manual = false; pen = []; tool = 'select'; V.mode = 'lamp'; if (!V.on) setLight(true); rebuild(1); frame(); panel(); commit(); bars(); return true; }
function snap(s, w = 480, h = 600, on = true) { // рендер миниатюры тем же рендерером, потом возврат к основной сцене
  const keep = [cam.position.clone(), orbit.target.clone(), cam.aspect, cam.fov], pr = renderer.getPixelRatio(), cc = S.cord.color;
  scene.remove(lamp.group); dimLine.visible = false; TH.set(s, 1, 1024); scene.add(TH.group); lights(TH, s, { on, power: 1, room: .35, bg: '#5d3f2d' });
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); cam.aspect = w / h; frame(TH, s, w / h, 1.55); cam.updateProjectionMatrix(); renderer.render(scene, cam); const url = canvas.toDataURL('image/jpeg', .82);
  scene.remove(TH.group); scene.add(lamp.group); MAT.cord.color.set(cc); MAT.cordparts.color.set(cc); cam.position.copy(keep[0]); orbit.target.copy(keep[1]); cam.aspect = keep[2]; cam.lookAt(orbit.target); cam.updateProjectionMatrix(); renderer.setPixelRatio(pr); if (W) renderer.setSize(W, H, false); lights(); dims(); if (W) draw(); return url;
}
const imgs = t => (t || []).filter(u => /^data:image\//.test(u)).map((u, i) => `<img alt="" class="${i ? 'lit' : ''}" src="${esc(u)}">`).join('');
function shoot(i = 0) { if (i >= E.PRESETS.length) return; if (drag) return setTimeout(shoot, 400, i); thumbs[i] = [snap(E.PRESETS[i], 480, 600, false), snap(E.PRESETS[i])]; const im = document.querySelector(`[data-c="p${i}"]`); if (im && !im.querySelector('img')) im.insertAdjacentHTML('afterbegin', imgs(thumbs[i])); setTimeout(shoot, 60, i + 1); }
$('save').onclick = () => { const x = { s: clone(S), img: [snap(S, 320, 400, false), snap(S, 320, 400)] }, i = saved.findIndex(y => y.s.name === S.name); if (i >= 0) saved[i] = x; else saved.unshift(x); const ok = store.set('saved', saved); $('save').textContent = ok ? 'Saved' : 'Browser storage is full'; setTimeout(() => $('save').textContent = 'Save', 1800); LT = 'mine'; library(); docs(); };
$('toexp').onclick = () => show('export');

/* ================= Экспорт ================= */
const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', LAT = 'a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch  y  e yu ya'.split(' ');
const fname = () => [...S.name.toLowerCase()].map(c => { const i = RU.indexOf(c); return i >= 0 ? LAT[i] : /[a-z0-9]/.test(c) ? c : '-'; }).join('').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'lamp';
const say = t => $('msg').textContent = t;
const dl = self.claude?.use ? claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function give(filename, data) {
  try { const d = await dl; if (d) await d.save({ filename, data }); else if (!self.claude) { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; a.click(); } else return say('Downloads are not available here. Open this page in a browser by its link.'); say(`${filename} is ready.`); }
  catch (e) { say(e?.code === 'declined' ? 'Download cancelled.' : 'The file was not saved. Please try again.'); }
}
const png = cv => new Promise(r => cv.toBlob(b => b.arrayBuffer().then(r), 'image/png'));
function parts() { const no = new Set(); if (!$('xc').checked) ['cord', 'cord_parts'].forEach(x => no.add(x)); if (!$('xo').checked) no.add('outlet'); if (!$('xs').checked) ['stand', 'base'].forEach(x => no.add(x)); if (!$('xb').checked) ['bulb', 'socket', 'frame', 'rings'].forEach(x => no.add(x)); return n => !no.has(n); }
function bumpBaked() { const G = lamp.G, rx = lamp.bump.repeat.x, ry = lamp.bump.repeat.y, n = 2048, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); for (let i = 0; i < rx; i++) for (let j = 0; j < ry; j++) g.drawImage(BUMP, i * n / rx, n - (j + 1) * n / ry, n / rx + 1, n / ry + 1); return c; }
const busy = f => async e => { const b = e.currentTarget; b.disabled = true; say('Preparing the file'); await new Promise(r => setTimeout(r, 30)); try { if (lamp.G.meshes[0].cols < 200) rebuild(1); await f(); } catch (x) { console.error(x); say('Export failed. Please try again.'); } b.disabled = false; };
$('xobj').onclick = busy(async () => {
  const ok = parts(), ms = lamp.G.meshes.filter(m => m.pos.length && ok(m.name)), obj = E.toOBJ({ meshes: ms }, +$('xu').value);
  const mtl = [...new Set(ms.map(m => m.mat))].map(k => { const m = MAT[k], c = m ? m.color.clone().convertLinearToSRGB().toArray() : [1, 1, 1]; return `newmtl ${k}\nKd ${c.map(v => v.toFixed(3)).join(' ')}\nKs 0.04 0.04 0.04\nNs ${m ? Math.round((1 - m.roughness) * 200) : 10}\nd 1\n${k === 'paper' ? 'map_Kd paper_color.png\nmap_bump -bm 0.3 paper_bump.png\n' : ''}`; }).join('\n');
  await give(fname() + '-obj.zip', E.zip([['lamp.obj', obj], ['lamp.mtl', mtl], ['paper_color.png', await png(lamp.cv)], ['paper_bump.png', await png(bumpBaked())]]));
});
$('xglb').onclick = busy(async () => {
  const ok = parts(), g = new THREE.Group(); g.name = fname();
  for (const o of lamp.group.children) if (ok(o.name)) { const geo = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, o.geometry.attributes[k]); geo.setIndex(o.geometry.index); const m = o.name === 'paper' ? std('#fff', .93, 0, { map: lamp.map, side: THREE.DoubleSide, name: 'paper' }) : o.material.clone(); if (m.map && o.name !== 'paper') m.map = null; m.emissiveIntensity = 1; if (o.name === 'bulb') m.emissive.set('#ffd9a0'); const x = new THREE.Mesh(geo, m); x.name = o.name; g.add(x); }
  const buf = await new GLTFExporter().parseAsync(g, { binary: true });
  await give(fname() + '-glb.zip', E.zip([[fname() + '.glb', buf], ['paper_bump.png', await png(bumpBaked())]]));
});
$('svgx').onclick = async () => { const t = $('svgx'); await give(fname() + '-pattern.svg', E.pattern(S, lamp.G, B).svg); t.textContent = $('msg').textContent; setTimeout(() => t.textContent = 'Download 1:1 pattern', 2500); };
const docName = () => docMode === 'lamp' ? fname() + '-documentation' : 'paper-lamps-overview';
const docSave = f => async e => { await busy(f)(e); $('dmsg').textContent = $('msg').textContent; };
$('dpdf').onclick = docSave(() => give(docName() + '.pdf', D.pdf(docSheets(), D.INKS[docInk], docMode === 'lamp' ? S.name : 'Paper lamps')));
$('dsvg').onclick = docSave(() => { const p = docSheets(); return p.length === 1 ? give(docName() + '.svg', D.svg(p[0], D.INKS[docInk])) : give(docName() + '-svg.zip', E.zip(p.map((x, i) => [`sheet-${i + 1}.svg`, D.svg(x, D.INKS[docInk])]))); });
$('xpng').onclick = busy(async () => { draw(); const b = await new Promise(r => canvas.toBlob(r, 'image/png')); await give(fname() + '.png', b); });
$('xjson').onclick = busy(() => give(fname() + '.json', JSON.stringify(S, null, 1)));
$('ijson').onclick = () => $('fjson').click();
$('fjson').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { say(load(JSON.parse(await f.text())) ? 'Project opened.' : 'This is not a project file.'); } catch { say('This is not a project file.'); } };

/* ================= Экраны ================= */
const VIEWS = ['constructor', 'forms', 'materials', 'documentation', 'export', 'history'];
let view = '';
function show(v, push = true) {
  if (!VIEWS.includes(v)) v = 'constructor'; if (v === view) return; view = v;
  const stageOn = v === 'constructor' || v === 'export';
  $('work').hidden = !stageOn; $('panel').hidden = v !== 'constructor'; $('export').hidden = v !== 'export';
  for (const [id, n] of [['library', 'forms'], ['spec', 'materials'], ['docs', 'documentation'], ['story', 'history']]) $(id).hidden = v !== n;
  document.querySelectorAll('header nav a').forEach(a => { const on = a.hash === '#' + v; on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); if (on) a.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  if (push && location.hash !== '#' + v) location.hash = v;
  if (v === 'documentation') { docSeen = true; docs(true); }
  $('work').scrollTop = 0; if (stageOn) { resize(); dirty = true; if (v === 'constructor') editor(); }
}
addEventListener('hashchange', () => show(location.hash.slice(1), false));
document.querySelector('header nav').onclick = e => { const a = e.target.closest('a'); if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); show(a.hash.slice(1)); } };

/* ================= Запуск ================= */
show(location.hash.slice(1), false); panel(); bars(); library(); resize(); rebuild(1); frame(); $('wait').remove(); loop(); setTimeout(shoot, 700);
if (new URLSearchParams(location.search).has('test')) window.T = { get S() { return S; }, V, load, lamp, E, cam, orbit, refresh, setDirty() { dirty = true; }, get undo() { return undo.length; } };

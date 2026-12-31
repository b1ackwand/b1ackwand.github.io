import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { Bake, SET_GLSL, AW } from './bake.js';
import { floorMaps, wallMaps, scanLoad, scanStored, scanClear } from './surfaces.js';
import * as E from './engine.js';
import * as D from './docs.js';

const $ = id => document.getElementById(id), clone = o => structuredClone(o), CM = .01;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('paperlight.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('paperlight.' + k, JSON.stringify(v)); return true; } catch { return false; } } };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/* ================= Состояние ================= */
// Чужой или старый файл проекта дополняем значениями по умолчанию и проверяем типы.
function sane(o) {
  const s = clone(E.DEF); if (!o || !Array.isArray(o.pts)) return null;
  const pts = o.pts.filter(p => p && isFinite(p.r) && isFinite(p.y)).slice(0, 24).map(p => ({ r: E.clamp(+p.r, 1, 90), y: E.clamp(+p.y, -50, 300), c: !!p.c }));
  if (pts.length < 2 || Math.max(...pts.map(p => p.y)) - Math.min(...pts.map(p => p.y)) < 2) return null;
  const merge = (d, v) => { for (const k in d) { if (k === 'pts' || v?.[k] === undefined) continue; if (typeof d[k] === 'object') merge(d[k], v[k]); else if (typeof v[k] === typeof d[k] && (typeof v[k] !== 'number' || isFinite(v[k]))) d[k] = v[k]; } };
  merge(s, o); s.pts = pts; s.name = s.name.slice(0, 40); return s;
}
let S = sane(store.get('current')) || clone(E.PRESETS[0]);
const V = Object.assign({ on: true, mode: 'lamp', dims: false, room: .35, bg: '#5d3f2d', power: 1, tab: 'form', set: 'room', wall: '#d8cfc0', scan: 40, pt: !matchMedia('(pointer:coarse)').matches }, store.get('view', {}));
let undo = [], redo = [], last = JSON.stringify(S);
function commit() { const j = JSON.stringify(S); if (j === last) return; undo.push(last); if (undo.length > 80) undo.shift(); redo = []; last = j; store.set('current', S); bars(); }
function travel(a, b) { if (!a.length) return; b.push(last); last = a.pop(); S = JSON.parse(last); store.set('current', S); sel = -1; panel(); refresh(); bars(); }

/* ================= Сцена ================= */
const canvas = $('gl'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.localClippingEnabled = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, .05, 60);
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
const orbit = new OrbitControls(cam, canvas); orbit.enableDamping = true; orbit.dampingFactor = .08; orbit.minDistance = .4; orbit.maxDistance = 7.5; orbit.maxPolarAngle = Math.PI * .52; orbit.addEventListener('change', () => dirty = true);
const key = new THREE.DirectionalLight('#fff4e6', 1); key.position.set(-2.2, 3.6, 2.6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 7; key.shadow.bias = -.0006; key.shadow.normalBias = .01;
Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 2.2, bottom: -1.2, near: .5, far: 9 }); scene.add(key, key.target);
// окружение: бесшовный фон студии или комната с деревянным полом и оштукатуренной стеной
const bakeU = { uBakeP: { value: 0 }, uBakeS: { value: 0 }, uTint: { value: new THREE.Vector3() }, uRoom: { value: 1 }, bL: { value: [null, null, null, null] }, bR: { value: [null, null, null, null] }, uSet: { value: 0 }, uWallP: { value: new THREE.Vector2() }, uBase: { value: 1 }, uAH: { value: 2 } };
const AIM = `vec3 aim(vec3 e,vec4 d,vec3 n,vec3 nb){vec3 m=d.xyz/max(d.w,1e-5);float k=length(m);if(k<.02)return e;m/=k;k=min(k,.97);return e*(1.-k+k*min(2.2,max(0.,dot(m,n))/max(.22,dot(m,nb))));}\nfloat lmv(vec3 c){return dot(c,vec3(.3,.6,.1));}\n`;
function setMaterial(wall, o = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: .96, envMapIntensity: .5, ...o });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, bakeU);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp;uniform sampler2D bL[4],bR[4];uniform float uBakeS,uBase,uAH,uRoom;uniform vec3 uTint;${SET_GLSL}${AIM}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if(uBakeS>0.){vec3 u=setUV(vWp,${wall});vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz),nb=normalize((vec4(normalize(vNormal),0.)*viewMatrix).xyz);
        vec3 e=aim(fetchSet(bL[0],u).rgb*uTint,fetchSet(bL[1],u)*lmv(uTint),wn,nb)+aim(fetchSet(bR[0],u).rgb*uRoom,fetchSet(bR[1],u)*uRoom,wn,nb);
        reflectedLight.directDiffuse*=1.-uBakeS;reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,material.diffuseColor*e/PI,uBakeS);reflectedLight.indirectSpecular*=mix(1.,clamp(lmv(e)*.6,0.,1.5),uBakeS);reflectedLight.directSpecular*=1.-.8*uBakeS;}`);
  };
  m.customProgramCacheKey = () => 'set' + wall; return m;
}
const studioMat = setMaterial(false, { side: THREE.DoubleSide }), FT = floorMaps(renderer), WT = wallMaps(), floorMat = setMaterial(false, { map: FT.map, normalMap: FT.normal, roughness: .52, normalScale: new THREE.Vector2(.5, .5) }), wallMat = setMaterial(true, { map: WT.map, normalMap: WT.normal, normalScale: new THREE.Vector2(.45, .45) });
const studio = (() => { const p = []; for (let i = 0; i <= 14; i++) p.push(new THREE.Vector2(.001 + i * .43, 0)); for (let i = 1; i <= 24; i++) { const a = i / 24 * Math.PI / 2; p.push(new THREE.Vector2(6 + 3 * Math.sin(a), 3 - 3 * Math.cos(a))); } p.push(new THREE.Vector2(9, 12)); const w = new THREE.Mesh(new THREE.LatheGeometry(p, 72), studioMat); w.receiveShadow = true; scene.add(w); return w; })();
const roomG = new THREE.Group(), wallMesh = new THREE.Mesh(new THREE.PlaneGeometry(40, 14), wallMat); {
  const uv = (g, k) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * k[0], a.getY(i) * k[1]); return g; };
  const f = new THREE.Mesh(uv(new THREE.PlaneGeometry(40, 40), [40 / FT.size, 40 / FT.size]).rotateX(-Math.PI / 2), floorMat); uv(wallMesh.geometry, [40 / WT.size, 14 / WT.size]); f.receiveShadow = wallMesh.receiveShadow = true; roomG.add(f, wallMesh); scene.add(roomG);
}
const wallZ = L => { const b = L.G.shadeBox; return -(Math.max(-b[2], L.G.foot) * CM + .42); };
function setting(kind, L) { const room = kind === 'room'; studio.visible = !room; roomG.visible = room; if (L.G) wallMesh.position.set(0, 7, wallZ(L)); orbit.minAzimuthAngle = room ? -1.35 : -Infinity; orbit.maxAzimuthAngle = room ? 1.35 : Infinity; }
const lampLights = Array.from({ length: 3 }, (_, i) => { const l = new THREE.PointLight('#fff', 0, 0, 2); if (!i) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.radius = 5; l.shadow.bias = -.002; l.shadow.camera.near = .02; l.shadow.camera.far = 16; } scene.add(l); return l; });
const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), composer = new EffectComposer(renderer, target);
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .22, .75, .82); composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());

/* ---- материалы ---- */
const std = (color, roughness, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
const MAT = { bamboo: std('#b98f55', .7), steel: std('#77736c', .4, .9), black: std('#171614', .55, .3), white: std('#e9e4da', .5), brass: std('#b08a45', .32, 1), wood: std('#a87848', .62), dark: std('#3d2819', .55), stone: std('#8d877d', .92), plastic: std('#1d1b19', .5), cordparts: std('#1d1b19', .5), cord: std('#1c1b1a', .7), glass: std('#fff6e6', .25, 0, { emissive: '#fff', emissiveIntensity: 0 }) };
const NAMES = { black: 'Black steel', white: 'White steel', brass: 'Brass', wood: 'Light wood', dark: 'Dark wood' };
const bakePart = m => { m.onBeforeCompile = s => {
  Object.assign(s.uniforms, bakeU);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + BAKE_VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\nif(uBakeP>0.)bakeFetch();');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBakeP;centroid varying vec3 vEA;')
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif(uBakeP>0.){reflectedLight.directDiffuse*=1.-uBakeP;reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,material.diffuseColor*vEA/PI,uBakeP);reflectedLight.indirectSpecular*=mix(1.,clamp(dot(vEA,vec3(.3,.6,.1))*.8,0.,1.6),uBakeP);reflectedLight.directSpecular*=1.-uBakeP;}');
}; m.customProgramCacheKey = () => 'part'; return m; };
const BAKE_VERT = `attribute float aI;uniform float uBakeP,uRoom;uniform vec3 uTint;uniform sampler2D bL[4],bR[4];centroid varying vec3 vEA,vEB;centroid varying vec4 vDA,vDB;
void bakeFetch(){ivec2 p=ivec2(int(aI+.5)%${AW},int(aI+.5)/${AW});float l=dot(uTint,vec3(.3,.6,.1));vEA=texelFetch(bL[0],p,0).rgb*uTint+texelFetch(bR[0],p,0).rgb*uRoom;vDA=texelFetch(bL[1],p,0)*l+texelFetch(bR[1],p,0)*uRoom;vEB=texelFetch(bL[2],p,0).rgb*uTint+texelFetch(bR[2],p,0).rgb*uRoom;vDB=texelFetch(bL[3],p,0)*l+texelFetch(bR[3],p,0)*uRoom;}`;
for (const k in MAT) { MAT[k].name = k; if (k !== 'glass') bakePart(MAT[k]); }
function grain(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
{ // дерево
  const c = grain(256, 1024, (g, w, h) => { seed = 7; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { const x = rnd() * w; g.strokeStyle = `rgba(70,35,10,${.03 + rnd() * .12})`; g.lineWidth = .6 + rnd() * 2.4; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd() * 14 - 7, h * .3, x + rnd() * 14 - 7, h * .7, x, h); g.stroke(); } });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1, .4); MAT.wood.map = MAT.dark.map = t;
}
const TILE = 34;
function fibre(g, w, h, len, st, lw, bend = .9) { let x = rnd() * w, y = rnd() * h, a = rnd() * 6.28; g.strokeStyle = st; g.lineWidth = lw; const dx = [0], dy = [0]; for (let i = 0; i < 6; i++) { a += (rnd() - .5) * bend; dx.push(dx[i] + Math.cos(a) * len / 6); dy.push(dy[i] + Math.sin(a) * len / 6); } for (const ox of x < len ? [0, w] : x > w - len ? [0, -w] : [0]) for (const oy of y < len ? [0, h] : y > h - len ? [0, -h] : [0]) { g.beginPath(); g.moveTo(x + ox, y + oy); for (let i = 1; i < 6; i += 2) g.quadraticCurveTo(x + ox + dx[i], y + oy + dy[i], x + ox + dx[i + 1], y + oy + dy[i + 1]); g.stroke(); } }
// волокна васи: облачная неравномерность листа, густая сетка тонких коротких волокон и немного длинных нитей
const fibreMap = (() => {
  const n = 2048, m = 256, cl = grain(m, m, (g) => { seed = 17; const im = g.createImageData(m, m), oct = [[9, .5], [21, .32], [47, .2]].map(([c, a]) => [c, a, Float32Array.from({ length: c * c }, rnd)]);
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { let v = 0; for (const [c, a, T] of oct) { const fx = x / m * c, fy = y / m * c, X = Math.floor(fx), Y = Math.floor(fy); let u = fx - X, w = fy - Y; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w); const q = (i, j) => T[(Y + j) % c * c + (X + i) % c]; v += a * ((q(0, 0) * (1 - u) + q(1, 0) * u) * (1 - w) + (q(0, 1) * (1 - u) + q(1, 1) * u) * w - .5); } const i = (y * m + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 128 + 62 * v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); });
  const c = grain(n, n, g => { g.imageSmoothingQuality = 'high'; g.drawImage(cl, 0, 0, n, n); seed = 5; const cm = n / TILE;
    for (let i = 0; i < 15000; i++) fibre(g, n, n, (.25 + rnd() * .9) * cm, rnd() > .5 ? `rgba(255,255,255,${.04 + rnd() * .1})` : `rgba(0,0,0,${.04 + rnd() * .1})`, .7 + rnd() * .7);
    for (let i = 0; i < 260; i++) fibre(g, n, n, (1.2 + rnd() * 2) * cm, `rgba(0,0,0,${.07 + rnd() * .12})`, .8 + rnd() * .6, 1.5); });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
})();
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
  g.globalAlpha = 1;
}
const GAIN = { value: new THREE.Vector3(.36, 2.2, 1.6) }, FAC = { value: 1.7 }; // насколько заметно разные грани светятся по-разному
const scanU = { tSA: { value: null }, tSN: { value: null }, uScan: { value: new THREE.Vector3() } }; // свой скан бумаги, загруженный пользователем
const arr = (f, d) => E.FOLDS.map(x => { const v = f(x); return d ? v.toFixed(5) : `vec3(${v.map(z => z.toFixed(5))})`; }).join(','), NF = E.FOLDS.length;
const PAPER_K = '\n#define PAPER_R .44\n#define PAPER_T .52\n';
// уклон складок в точке: складываем так же, как в engine.js, затем разворачиваем вектор обратно через все сгибы
const FOLD_GLSL = `
const vec3 FN[${NF}]=vec3[${NF}](${arr(f => f.n)});const vec3 FA[${NF}]=vec3[${NF}](${arr(f => f.a)});
const float FO[${NF}]=float[${NF}](${arr(f => f.o, 1)}),FT[${NF}]=float[${NF}](${arr(f => f.T, 1)});
vec3 folds(vec3 p,float w,out float line){float ds[${NF}];
  for(int i=0;i<${NF};i++){float t=dot(p,FN[i])+FO[i],T=FT[i],e=min(.9,3.1416*w/T),c=sqrt(1.-e*e),x=3.1416*t/T,q=c*cos(x);ds[i]=c*sin(x)/sqrt(max(1e-6,1.-q*q));p+=(T/3.1416*acos(clamp(q,-1.,1.))-t)*FN[i];}
  vec3 g=vec3(0.);line=0.;for(int i=${NF - 1};i>=0;i--){g+=FA[i];float k=dot(FN[i],g);line+=abs(k)*(1.-abs(ds[i]));g+=(ds[i]-1.)*k*FN[i];}return g;}
`;
function paperMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .93, side: THREE.DoubleSide, envMapIntensity: .55 }); m.name = 'paper'; const tx = () => ({ value: null });
  m.userData.u = { uLit: { value: new THREE.Color() }, uRib: { value: new THREE.Vector2() }, uLap: { value: .5 }, uFold: { value: new THREE.Vector2(5, 0) }, uFib: { value: 0 }, uFac: FAC, uGain: GAIN, uTile: { value: new THREE.Vector2(1, 1) }, tFibre: { value: fibreMap }, tSA: scanU.tSA, tSN: scanU.tSN, uScan: scanU.uScan, uSTile: { value: new THREE.Vector2(1, 1) }, uBulb: { value: [0, 1, 2].map(() => new THREE.Vector3()) }, uBn: { value: 1 }, uNorm: { value: 1 } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, m.userData.u, bakeU);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aP,aG,aQ,aW,aK;attribute vec3 aF,aN0;centroid varying vec4 vS;centroid varying vec3 vOb,vOn,vF;centroid varying vec3 vPu;' + BAKE_VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=vec4(aP,aG,aQ,aW);vOb=position;vOn=aN0;vF=aF;vPu=vec3(uv,aK);if(uBakeP>0.)bakeFetch();');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLit;uniform vec2 uRib,uFold,uTile,uSTile;uniform vec3 uScan;uniform sampler2D tFibre,tSA,tSN;uniform float uLap,uNorm,uFib,uBakeP,uFac;uniform vec3 uGain;uniform vec3 uBulb[3];uniform int uBn;centroid varying vec4 vS,vDA,vDB;centroid varying vec3 vOb,vOn,vF,vEA,vEB;centroid varying vec3 vPu;' + PAPER_K + FOLD_GLSL + AIM)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rd=abs(fract(vS.x+.5)-.5)*vS.y, rf=max(fwidth(vS.x)*vS.y,.012), rw=uRib.x*.5;
        float rib=(1.-smoothstep(max(0.,rw-rf),rw+rf+.05,rd))*min(1.,uRib.x/rf)*uRib.y;
        float sd=abs(fract(vS.z+.5)-.5)*vS.w, sf=max(fwidth(vS.z)*vS.w,.012);
        float lap=1.-smoothstep(uLap*.5-sf,uLap*.5+sf,sd);
        vec3 paperCol=diffuseColor.rgb,fp=vF/uFold.x;float l1=0.,l2=0.,px=length(fwidth(vF));
        // крупные сгибы и местами мелкая сетка заломов
        float fine=smoothstep(-.25,.75,sin(fp.x*.83+1.7*sin(fp.y*.61))*sin(fp.y*.71+1.3*sin(fp.z*.77))+.35*sin(fp.z*1.3+fp.x));
        vec3 crs=folds(fp,max(.035,px*.7)/uFold.x,l1)+folds(fp*3.3+7.,max(.03,px*.7)*3.3/uFold.x,l2)*.55*fine;crs*=uFold.y*vPu.z;
        float line=(l1+l2*.55*fine)*uFold.y*vPu.z;
        float dens=clamp(1.+(texture2D(tFibre,vPu.xy*uTile).r-.5)*uFib,.4,1.5);if(uScan.x>0.)dens*=mix(1.,clamp(dot(texture2D(tSA,vPu.xy*uSTile).rgb,vec3(.3,.6,.1))/uScan.x,.4,1.6),.8);
        diffuseColor.rgb*=(1.-.16*rib)*(1.-.03*lap)*mix(1.,dens,.18);`)
      .replace('#include <normal_fragment_maps>', `vec3 nb=normalize(vOn);
        if(uScan.y>0.){vec3 t=normalize(cross(nb,abs(nb.y)>.995?vec3(1.,0.,0.):vec3(0.,1.,0.))),q=texture2D(tSN,vPu.xy*uSTile).xyz*2.-1.;q.xy/=max(.3,q.z);crs-=(t*q.x+cross(t,nb)*q.y)*uScan.y;}
        vec3 paperN=normalize(nb-(crs-nb*dot(crs,nb)));
        normal=normalize((viewMatrix*vec4(paperN,0.)).xyz)*faceDirection;`)
      .replace('#include <emissivemap_fragment>', `float lum=0.,mu=abs(dot(normal,normalize(vViewPosition)));for(int i=0;i<3;i++){if(i>=uBn)break;vec3 q=vOb-uBulb[i];float d2=dot(q,q)+.0016;lum+=(.3+.7*max(0.,dot(paperN,q)/sqrt(d2)))/d2;}
        vec3 bd=normalize(vOb-uBulb[0]);lum=(.16+.84*min(2.8,pow(lum*uNorm,1.05)))*(.35+.75*mu)*clamp(1.+uFac*.7*(dot(bd,paperN)-dot(bd,nb))+uGain.z*dot(paperN-nb,vec3(-.45,.75,.48)),.35,1.7)*(1.-min(.6,line*uGain.y));
        totalEmissiveRadiance=uLit*lum*dens*pow(paperCol,vec3(1.9))*(1.-.95*rib)*(1.-.3*lap)*(1.-uBakeP);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if(uBakeP>0.){bool outer=gl_FrontFacing;vec3 ea=aim(vEA,vDA,paperN,nb),eb=aim(vEB,vDB,-paperN,-nb);
          vec3 tr=PAPER_T*pow(paperCol,vec3(1.25))*dens*(1.-.85*rib)*(1.-.3*lap)*(1.-min(.6,line*uGain.y))*(.45+.65*mu)*uGain.x,re=diffuseColor.rgb*PAPER_R;
          vec3 dir=vDB.xyz+vec3(0.,1e-5,0.);float fac=clamp(1.+uFac*(dot(normalize(dir),-paperN)-dot(normalize(dir),-nb))+uGain.z*dot(paperN-nb,vec3(-.45,.75,.48)),.3,1.9);
          vec3 o=((outer?ea:eb*uGain.x*.7)*re+(outer?eb:ea)*tr*fac)/PI;float ol=lmv(o);o*=ol>.55?(.55+(ol-.55)/(1.+(ol-.55)*.8))/ol:1.;
          reflectedLight.directDiffuse*=1.-uBakeP;reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,o,uBakeP);reflectedLight.directSpecular*=1.-uBakeP;reflectedLight.indirectSpecular*=1.-.7*uBakeP;}`);
  };
  m.customProgramCacheKey = () => 'paper'; return m;
}
const noPoint = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(2.,2.,2.,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.);}' });
const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);

function toGeo(m) {
  const g = new THREE.BufferGeometry(), idx = []; for (const q of m.quads) { idx.push(q[0], q[1], q[2]); if (q.length > 3) idx.push(q[0], q[2], q[3]); }
  const pos = new Float32Array(m.pos.length); for (let i = 0; i < pos.length; i++) pos[i] = m.pos[i] * CM;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uv), 2)); g.setIndex(idx); g.computeVertexNormals(); g.userData.rings = m.rings;
  if (m.cols) { const n = g.attributes.normal, c = m.cols; for (let j = 0; j < n.count / c; j++) { const a = j * c, b = a + c - 1, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; for (const i of [a, b]) n.setXYZ(i, x / l, y / l, z / l); } }
  return g;
}
function glow(geo, lights) {
  const p = geo.attributes.position, n = geo.attributes.normal; let sum = 0;
  for (let i = 0; i < p.count; i++) { let e = 0; for (const l of lights) { const x = p.getX(i) - l[0] * CM, y = p.getY(i) - l[1] * CM, z = p.getZ(i) - l[2] * CM, d2 = x * x + y * y + z * z + .0016, d = Math.sqrt(d2), c = (x * n.getX(i) + y * n.getY(i) + z * n.getZ(i)) / d; e += (.3 + .7 * Math.max(0, c)) / d2; } sum += e; }
  return p.count / sum;
}
const scanTile = L => L.paper.userData.u.uSTile.value.set(Math.max(1, Math.round(L.per / V.scan)), Math.max(.2, L.G.sh.P.L / V.scan));
class Lamp {
  constructor() { this.group = new THREE.Group(); this.paper = paperMaterial(); this.cv = document.createElement('canvas'); this.key = ''; }
  set(S, q, tex = 2048) {
    const id = q === 1 && this === TH && JSON.stringify(S); if (id && id === this.id) return this.G; this.id = id; this.ver = (this.ver || 0) + 1;
    const G = this.G = E.build(S, q); this.S = S;
    for (const c of this.group.children) c.geometry.dispose(); this.group.clear();
    for (const m of G.meshes) {
      if (!m.pos.length) continue; const geo = toGeo(m); let mat = MAT[m.mat];
      if (m.name === 'paper') { mat = this.paper; for (const k in m.attr) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(m.attr[k]), 1));
        { const n = m.base.length / 6, F = new Float32Array(n * 3), b0 = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { F[i * 3 + j] = m.base[i * 6 + j]; b0[i * 3 + j] = m.base[i * 6 + 3 + j]; } const g0 = toGeo({ ...m, pos: b0 }); geo.setAttribute('aF', new THREE.BufferAttribute(F, 3)); geo.setAttribute('aN0', g0.attributes.normal); } const u = this.paper.userData.u; u.uNorm.value = glow(geo, G.lights); u.uBn.value = G.lights.length; G.lights.forEach((p, i) => u.uBulb.value[i].set(...p).multiplyScalar(CM)); }
      else if (!m.smooth) mat = bakePart(mat.clone()), mat.flatShading = true;
      const o = new THREE.Mesh(geo, mat); o.name = m.name; o.receiveShadow = !['bulb', 'paper'].includes(m.name); o.castShadow = !['bulb', 'ribs', 'socket', 'frame'].includes(m.name); if (['paper', 'cord', 'cord_parts'].includes(m.name)) o.customDistanceMaterial = noPoint; this.group.add(o);
    }
    const P = G.sh.P, per = P.rMax * 6.283, u = this.paper.userData.u, k = JSON.stringify([S.paper.color, S.paper.print, S.paper.ink, S.paper.size, per | 0, P.L | 0]);
    if (k !== this.key && q === 1) { this.key = k; bakeColor(this.cv, S, G, tex); this.map?.dispose(); this.map = new THREE.CanvasTexture(this.cv); this.map.colorSpace = THREE.SRGBColorSpace; this.map.wrapS = THREE.RepeatWrapping; this.map.anisotropy = 8; const had = !!this.paper.map; this.paper.map = this.map; if (!had) this.paper.needsUpdate = true; }
    u.uTile.value.set(Math.max(1, Math.round(per / TILE)), Math.max(.3, P.L / TILE)); u.uFib.value = S.paper.fiber * 2.6;
    u.uRib.value.set(G.rb.count ? S.ribs.d / 10 : 0, S.ribs.dark); u.uLap.value = S.paper.lap / 10; u.uFold.value.set(S.paper.fold, S.paper.crumple * 2.3 * Math.min(1, 2.2 * E.clamp(P.rMax / 9, .6, 4) / S.paper.fold) ** .3); this.per = per; scanTile(this);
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
  key.intensity = .12 + room * 3; scene.environmentIntensity = .06 + room * .85; studioMat.color.set(v.bg); wallMat.color.set(v.wall); setting(v.set, L); bakeLights(); MAT.bamboo.emissiveIntensity = 0;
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
/* ---- расчёт света по поверхностям ---- */
let bake = null, bakeGeo = '', bakeLook = '', bakeWait = 0, bakeFade = 0;
const PTL = { bulb: 5.6, room: 1, first: 8 };
function bakeLights() { // линейные множители: пересчёт не нужен
  const c = kelvin(S.bulb.K), I = glowT * V.power * PTL.bulb * lamp.paper.userData.u.uNorm.value * (1 + S.paper.crumple * .3);
  bakeU.uTint.value.set(c.r, c.g ** .78, c.b ** .68).multiplyScalar(I); bakeU.uRoom.value = PTL.room * V.room * (1.55 - .75 * glowT) * 2 + .05;
}
const bakeSay = () => { const b = $('modes').querySelector('[data-a=pt] span'); if (b) b.style.backgroundSize = `${V.pt && bake ? bake.n / bake.max * 100 : 0}% 1px`; }; // подчёркивание заполняется по мере накопления
function bakeTick(now) {
  if (!V.pt) { if (bakeU.uBakeP.value || bakeU.uBakeS.value) { bakeU.uBakeP.value = bakeU.uBakeS.value = 0; dirty = true; } return; }
  if (!W || !lamp.map) return;
  const geo = [lamp.ver, V.mode === 'frame', V.set, lamp.group.position.y].join(), look = [V.bg, V.wall, S.paper.color, S.paper.print, S.paper.ink, S.paper.size, S.paper.lap].join();
  if (geo !== bakeGeo) { bakeGeo = geo; bakeLook = look; bakeWait = now + 280; bakeFade = bakeU.uBakeP.value = 0; if (bake) bake.stale = true; else bakeWait = now + 60; dirty = true; }
  if (look !== bakeLook) { bakeLook = look; if (bake && !bake.stale) { bake.keepOld = true; bake.restart(); bakeColors(); } }
  if (drag || now < bakeWait) return;
  if (!bake) { if (!Bake.ok(renderer)) { V.pt = false; return; } bake = new Bake(renderer, PAPER_K, {}); bake.stale = true; }
  if (!bake.idle(now)) return;
  if (bake.stale) { bake.stale = false; bake.keepOld = false; bakeScene(); if (!bake.compiled) bake.compile(cam); }
  if (!bake.compiled) return;
  if (bake.n < bake.max && bake.step(now)) { const n = bake.n; bakeSay(); if (n === PTL.first || n === 20 || n === 40 || n === 80 || n === bake.max) { bake.resolve(); for (const k of ['bL', 'bR']) bakeU[k].value = bake.out[k].value; for (const k of ['uSet', 'uWallP', 'uBase', 'uAH']) bakeU[k].value = bake.set[k].value; dirty = true; } }
  if (bake.live && bakeFade < 1) { bakeFade = Math.min(1, bakeFade + 1 / 18); const e = bakeFade * bakeFade * (3 - 2 * bakeFade); bakeU.uBakeP.value = e; bakeU.uBakeS.value = Math.max(bakeU.uBakeS.value, e); dirty = true; }
}
function bakeColors() { const u = bake.u; u.tMap.value = lamp.map; u.uLapW.value = S.paper.lap / 10; u.uWallC.value.copy(wallMat.color); if (V.set === 'room') u.uWallC.value.multiplyScalar(WT.mean); u.uFloorC.value.copy(FT.mean); }
function bakeScene() {
  const G = lamp.G, y = lamp.group.position.y, b = G.shadeBox, u = bake.u, list = [], n = G.lights.length;
  for (const o of lamp.group.children) if (o.visible && o.name !== 'bulb') list.push({ geo: o.geometry, color: o.material.color, paper: o.name === 'paper', block: o.name !== 'ribs' || V.mode === 'frame', stride: o.name === 'paper' ? G.meshes[0].cols : { cord: 10 }[o.name] || 0 });
  const lo = new THREE.Vector3(b[0], b[1], b[2]).multiplyScalar(CM), hi = new THREE.Vector3(b[3], b[4], b[5]).multiplyScalar(CM), mid = lo.clone().add(hi).multiplyScalar(.5);
  G.lights.forEach((p, i) => u.uBulbP.value[i].set(p[0] * CM, p[1] * CM + y, p[2] * CM)); u.uBulbN.value = n; u.uBulbR.value = E.BULBS[S.bulb.shape].r * CM * .8; u.uBulbH.value = n > 1 ? G.sh.P.H * CM / n * .8 : 0;
  u.uKeyDir.value.set(-2.2, 3.4, 2.6).normalize(); u.uKeyE.value = V.set === 'room' ? .9 : 1.3; u.uSkyE.value = V.set === 'room' ? .85 : 1; u.uShade.value.set(mid.x, mid.y + y, mid.z, hi.distanceTo(lo) * .5);
  bakeColors(); bake.setScene(list, y, { kind: +(V.set === 'room'), wall: [wallZ(lamp), mid.y + y] });
}
function draw() {
  bloom.strength = .2 * V.power * glowT; composer.render();
  if (V.dims && dimLine.userData.h) for (const [id, p] of [['dh', dimLine.userData.h], ['dw', dimLine.userData.w]]) { const v = new THREE.Vector3(...p).project(cam); $(id).style.transform = `translate(${(v.x + 1) / 2 * W}px,${(1 - v.y) / 2 * H}px) translate(${id === 'dh' ? '6px,-50%' : '-50%,-120%'})`; }
}
function loop(now) { requestAnimationFrame(loop); if ($('work').hidden) return; orbit.update(); bakeTick(now || 0); if (dirty && W) { dirty = false; draw(); } }

let hiT = 0, raf = 0, B = null;
function refresh(fast = false) {
  if (fast) { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; rebuild(.5); }); clearTimeout(hiT); hiT = setTimeout(() => rebuild(1), 220); }
  else { clearTimeout(hiT); rebuild(1); }
}
function rebuild(q) { const G = lamp.set(S, q); lights(); look(); dims(); dirty = true; editor(); if (q === 1) { B = E.bom(S, G); spec(); } else summary(E.bom(S, G)); }

/* ================= Панель ================= */
const TABS = { form: 'Form', ribs: 'Ribs', paper: 'Paper', stand: 'Base', light: 'Light' };
const path = (o, p) => p.split('.').reduce((a, k) => a[k], o), put = (o, p, v) => { const k = p.split('.'), l = k.pop(); k.reduce((a, x) => a[x], o)[l] = v; };
const sl = (p, label, a, b, step, un = '', show, o = {}) => ({ t: 'sl', p, label, a, b, step, un, show, ...o }), sg = (p, label, opts, show, o = {}) => ({ t: 'sg', p, label, opts, show, ...o }), sw = (p, label, opts, show, o = {}) => ({ t: 'sw', p, label, opts, show, ...o });
const pct = { view: v => Math.round(v * 100), read: v => v / 100 }, lampOnly = s => s.type !== 'ceiling', st = (...k) => s => s.type !== 'ceiling' && k.includes(s.stand.kind);
const extent = s => { const P = E.profile(s.pts, 200); return P; };
const CT = {
  form: [{ t: 'ed' }, sl('@H', 'Shade height', 10, 180, 1, 'cm'), sl('@D', 'Diameter', 10, 120, 1, 'cm'), { t: 'hr' },
    sg('sec.kind', 'Cross section', { round: 'Round', poly: 'Faceted', lobe: 'Lobed' }), sl('sec.n', 'Sides', 3, 16, 1, '', s => s.sec.kind !== 'round'), sl('sec.soft', 'Softness', 0, 1, .01, '%', s => s.sec.kind !== 'round', pct), sl('sec.oval', 'Depth to width', .3, 1, .01, '%', null, pct), { t: 'hr' },
    sl('sec.twist', 'Twist', -270, 270, 5, '°', s => s.sec.kind !== 'round' || s.sec.oval < 1), sl('sec.bend', 'Bend', -30, 30, .5, 'cm'), sl('sec.wave', 'Wave', -20, 20, .5, 'cm')],
  ribs: [sg('ribs.mode', 'Ribbing', { spiral: 'Spiral', rings: 'Rings', free: 'Irregular', none: 'No ribs' }), sl('ribs.gap', 'Spacing', .8, 8, .1, 'cm', s => s.ribs.mode !== 'none'), sl('ribs.d', 'Rod thickness', .8, 5, .1, 'mm', s => s.ribs.mode !== 'none'), sl('ribs.dark', 'Visibility through paper', 0, 1, .01, '%', s => s.ribs.mode !== 'none', pct),
    { t: 'hint', x: 'A spiral uses one long rod and is the easiest to build. Irregular ribbing looks livelier, but every ring is cut separately.' }],
  paper: [sl('paper.crumple', 'Crumple strength', 0, 1, .01, '%', null, pct), sl('paper.fold', 'Crease size', 1.5, 18, .1, 'cm', s => s.paper.crumple > 0), sl('paper.sag', 'Tension between ribs', 0, 1, .01, '%', s => s.ribs.mode !== 'none', pct), sl('paper.fiber', 'Fibres', 0, 1, .01, '%', null, pct), { t: 'scan' }, sl('v.scan', 'Scan size', 10, 120, 1, 'cm', () => scanU.uScan.value.lengthSq() > 0), sw('paper.color', 'Colour', ['#f6efe0', '#fbf8f1', '#f3dfba', '#efc48f', '#e9b7a0', '#cfd3bd']),
    sg('paper.print', 'Print', { none: 'None', dip: 'Dipped', band: 'Band', sun: 'Circle', brush: 'Brush' }), sl('paper.size', 'Print size', .1, 1, .01, '%', s => s.paper.print !== 'none', pct), sw('paper.ink', 'Ink', ['#b8402a', '#2a2724', '#3c5470', '#c98a2b', '#5d6b4a'], s => s.paper.print !== 'none'), { t: 'hr' },
    sl('paper.strips', 'Vertical strips', 4, 32, 1), sl('paper.lap', 'Overlap', 3, 12, 1, 'mm'), sl('paper.gsm', 'Paper weight', 20, 120, 5, 'g/m²'), sl('paper.sheetW', 'Sheet width', 20, 150, 1, 'cm'), sl('paper.sheetL', 'Sheet length', 30, 1000, 1, 'cm')],
  stand: [sg('type', 'Type', { table: 'Table', floor: 'Floor', ceiling: 'Ceiling' }), sl('drop', 'Drop length', 10, 200, 1, 'cm', s => s.type === 'ceiling'),
    sg('stand.kind', 'Base', { wire: 'Wire legs', wood: 'Wooden legs', post: 'Pole', cross: 'Cross', none: 'No base' }, lampOnly), sl('stand.h', 'Base height', 2, 140, 1, 'cm', s => lampOnly(s) && s.stand.kind !== 'none'), sl('stand.n', 'Legs', 3, 6, 1, '', st('wire', 'wood')), sl('stand.splay', 'Splay', -4, 30, .5, 'cm', st('wire', 'wood', 'cross')), sl('stand.d', 'Thickness', 2, 30, 1, 'mm', s => lampOnly(s) && s.stand.kind !== 'none'),
    sg('stand.mat', 'Material', { black: 'Black', white: 'White', brass: 'Brass', wood: 'Light wood', dark: 'Dark wood' }, s => lampOnly(s) && s.stand.kind !== 'none'), sg('stand.shape', 'Foot', { disc: 'Disc', dome: 'Dome', drum: 'Block', stone: 'Stone' }, st('post')), sl('stand.base', 'Foot diameter', 8, 50, 1, 'cm', st('post')), { t: 'hr' },
    sg('cord.on', 'Cord', { true: 'Yes', false: 'No' }), sl('cord.len', 'Length along the floor', 60, 400, 10, 'cm', s => lampOnly(s) && s.cord.on), sw('cord.color', 'Cord colour', ['#1c1b1a', '#efe9dc', '#a87f45', '#a83a22'], s => s.cord.on)],
  light: [sg('bulb.shape', 'Bulb', { a60: 'Pear', globe: 'Globe', candle: 'Candle' }), sl('bulb.n', 'Quantity', 1, 3, 1), sl('bulb.K', 'Colour temperature', 2200, 5000, 100, 'K'), sl('v.power', 'Brightness on screen', .15, 1.4, .01, '%', null, pct), { t: 'hr' }, sg('v.set', 'Setting', { room: 'Room', studio: 'Studio' }), sl('v.room', 'Room light', 0, 1, .01, '%', null, pct), sw('v.wall', 'Wall', ['#d8cfc0', '#a9a08f', '#8c6f5a', '#6f7564', '#5b5550'], () => V.set === 'room'), sw('v.bg', 'Backdrop', ['#5d3f2d', '#cbc3b4', '#383531', '#6d6a55', '#7d3f2e'], () => V.set === 'studio')]
};
const get = p => p === '@H' ? extent(S).H : p === '@D' ? extent(S).rMax * 2 : p.startsWith('v.') ? V[p.slice(2)] : path(S, p);
function setv(p, v, fast) {
  if (p.startsWith('v.')) { V[p.slice(2)] = v; store.set('view', V); lights(); if (p === 'v.scan') scanTile(lamp); if (p === 'v.set') panel(); dirty = true; return; }
  if (p === '@H') { const e = extent(S), k = v / e.H; S.pts.forEach(q => q.y = (q.y - e.yMin) * k); } else if (p === '@D') { const k = v / (extent(S).rMax * 2); S.pts.forEach(q => q.r = Math.max(1, q.r * k)); } else put(S, p, v);
  refresh(fast);
}
/* ---- свой скан бумаги: файлы остаются в браузере пользователя ---- */
const SCAN0 = 'Pick the albedo and normal images of a paper scan, JPG or PNG. They stay in this browser and are never uploaded.'; let scanNote = SCAN0;
function scanUse(r) { for (const k of ['tSA', 'tSN']) scanU[k].value?.dispose(); scanU.tSA.value = r?.albedo || null; scanU.tSN.value = r?.normal || null; scanU.uScan.value.set(r?.albedo ? r.mean : 0, r?.normal ? 1 : 0, 0); scanNote = r ? `Loaded: ${[r.albedo && 'colour', r.normal && 'relief'].filter(Boolean).join(' and ')}.` : SCAN0; dirty = true; if (V.tab === 'paper') panel(); }
const scanPick = document.createElement('input'); scanPick.type = 'file'; scanPick.multiple = true; scanPick.accept = 'image/*';
scanPick.onchange = async () => { const f = [...scanPick.files]; scanPick.value = ''; if (!f.length) return; try { scanUse(await scanLoad(f, renderer)); } catch (e) { scanNote = 'These files could not be read. Use JPG or PNG with "albedo" or "normal" in the name.'; panel(); } };
$('ctl').addEventListener('click', e => { if (e.target.id === 'scan-add') scanPick.click(); if (e.target.id === 'scan-del') { scanClear(); scanUse(null); } });
const cid = p => 'c-' + p.replace(/[^\w]/g, '-').replace('cord-on', 'cable');
function panel() {
  $('tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button role="tab" id="tab-${k}" aria-controls="ctl" aria-selected="${V.tab === k}" data-tab="${k}">${v}</button>`).join('');
  const top = $('ctl').scrollTop;
  $('ctl').innerHTML = CT[V.tab].map((c, i) => {
    if (c.show && !c.show(S)) return '';
    if (c.t === 'hr') return '<hr>'; if (c.t === 'scan') return `<div class="acts"><button id="scan-add">Load paper scan</button><button id="scan-del" ${scanU.uScan.value.lengthSq() ? '' : 'disabled'}>Remove scan</button></div><p class="hint" id="scan-msg">${scanNote}</p>`; if (c.t === 'hint') return `<p class="hint">${c.x}</p>`;
    if (c.t === 'ed') return `<svg id="ed" aria-label="Lamp profile"></svg><div class="acts"><button id="e-draw" aria-pressed="false">Draw freehand</button><button id="e-corner">Sharp corner</button><button id="e-del">Delete point</button></div><p class="hint" id="e-hint"></p>`;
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
let sel = -1, box = null, drag = null, drawing = false, ink = [];
function editor() {
  const ed = $('ed'); if (!ed) return; const P = E.profile(S.pts, 160), r = ed.getBoundingClientRect(), asp = (r.width || 360) / (r.height || 270);
  if (!drag && !(drawing && box)) { let h = P.H * 1.22 + 2, w = Math.max(P.rMax * 2.3, h * asp); h = Math.max(h, w / asp); box = [-w / 2, -(P.yMin + P.H / 2) - h / 2, w, h]; }
  const u = box[2] / (r.width || 360), rp = [], lp = []; for (let i = 0; i <= 160; i++) { rp.push(`${P.R[i].toFixed(2)},${(-P.Y[i]).toFixed(2)}`); lp.unshift(`${(-P.R[i]).toFixed(2)},${(-P.Y[i]).toFixed(2)}`); }
  let g = ''; for (let x = Math.ceil(box[0] / 10) * 10; x < box[0] + box[2]; x += 10) g += `M${x},${box[1]}v${box[3]}`; for (let y = Math.ceil(box[1] / 10) * 10; y < box[1] + box[3]; y += 10) g += `M${box[0]},${y}h${box[2]}`;
  ed.setAttribute('viewBox', box.join(' '));
  ed.innerHTML = `<path d="${g}" stroke="#3a332c" stroke-width="${u}" fill="none"/><path d="M${rp.join('L')}L${lp.join('L')}Z" fill="#ffd9a0" fill-opacity="${drawing ? .06 : .16}"/><path d="M${lp.join('L')}" fill="none" stroke="#7d7264" stroke-width="${u * 1.4}"/><path d="M0,${box[1]}v${box[3]}" stroke="#7d7264" stroke-width="${u}" stroke-dasharray="${u * 5} ${u * 5}"/>` +
    (drawing ? !ink.length ? '' : `<path d="M${ink.map(p => p.join(',')).join('L')}" fill="none" stroke="#ffb867" stroke-width="${u * 2.4}"/>` : `<path class="hot" d="M${rp.join('L')}" stroke-width="${u * 20}"/><path d="M${rp.join('L')}" fill="none" stroke="#f3ede2" stroke-width="${u * 2}" pointer-events="none"/>` +
      S.pts.map((p, i) => { const s = u * (i === sel ? 7 : 5.5), a = `fill="${i === sel ? '#ffb867' : '#1b1714'}" stroke="${i === sel ? '#ffb867' : '#f3ede2'}" stroke-width="${u * 1.6}" pointer-events="none"`; return (p.c ? `<rect x="${p.r - s}" y="${-p.y - s}" width="${s * 2}" height="${s * 2}" ${a}/>` : `<circle cx="${p.r}" cy="${-p.y}" r="${s}" ${a}/>`) + `<circle class="hit" data-k="${i}" tabindex="0" role="button" aria-label="Point ${i + 1}: radius ${p.r.toFixed(0)}, height ${p.y.toFixed(0)} cm" cx="${p.r}" cy="${-p.y}" r="${u * 14}"/>`; }).join(''));
  $('e-draw').setAttribute('aria-pressed', drawing); $('e-corner').disabled = sel <= 0 || sel >= S.pts.length - 1; $('e-corner').setAttribute('aria-pressed', !!S.pts[sel]?.c); $('e-del').disabled = sel < 0 || S.pts.length < 3;
  $('e-hint').textContent = drawing ? 'Draw one line to the right of the axis, top to bottom.' : sel >= 0 ? `Radius ${S.pts[sel].r.toFixed(1)} cm. Arrow keys move the point by 0.5 cm.` : 'Drag the points. Click the line to add one. Grid is 10 cm.';
}
const epos = e => { const m = $('ed').getScreenCTM(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [p.x, -p.y]; };
const r1 = v => Math.round(v * 10) / 10;
$('ctl').addEventListener('pointerdown', e => {
  const ed = $('ed'); if (!ed || !ed.contains(e.target)) return; const [x, y] = epos(e);
  if (drawing) { ink = [[Math.max(1, x), -y]]; drag = { ink: 1 }; }
  else if (e.target.dataset.k) { sel = +e.target.dataset.k; drag = { k: sel }; }
  else if (e.target.classList.contains('hot')) { let best = 1e9, at = 1; const P = E.profile(S.pts, 400); let j0 = 0; for (let j = 0; j <= 400; j++) { const d = Math.hypot(P.R[j] - x, P.Y[j] - y); if (d < best) { best = d; j0 = j; } } const near = S.pts.map(p => { let b = 1e9, k = 0; for (let j = 0; j <= 400; j++) { const d = Math.hypot(P.R[j] - p.r, P.Y[j] - p.y); if (d < b) { b = d; k = j; } } return k; }); at = near.findIndex((k, i) => i && k > j0); if (at < 1) at = S.pts.length - 1; if (S.pts.length < 20) { S.pts.splice(at, 0, { r: r1(P.R[j0]), y: r1(P.Y[j0]), c: false }); sel = at; drag = { k: at }; } }
  else { sel = -1; editor(); return; }
  e.preventDefault(); editor();
});
addEventListener('pointermove', e => {
  if (!drag || !$('ed')) return; const [x, y] = epos(e);
  if (drag.ink) { const l = ink[ink.length - 1]; if (Math.hypot(l[0] - x, l[1] + y) > box[2] / 150) ink.push([Math.max(1, x), -y]); editor(); return; }
  const p = S.pts[drag.k]; p.r = r1(E.clamp(x, 1, 90)); p.y = r1(E.clamp(y, box ? -box[1] - box[3] : 0, -box[1])); 
  const ys = S.pts.map(q => q.y); if (Math.max(...ys) - Math.min(...ys) < 4) p.y += 4; refresh(true); editor();
});
function drop() {
  if (!drag) return; const d = drag; drag = null;
  if (d.ink) { drawing = false; let q = ink.map(([x, y]) => [x, -y]); ink = [];
    if (q.length > 5) { if (q[0][1] < q[q.length - 1][1]) q.reverse(); const eps = box[3] * .012, out = []; // Дуглас-Пекер
      const rdp = (a, b) => { let m = 0, k = -1; const [ax, ay] = q[a], [bx, by] = q[b], l = Math.hypot(bx - ax, by - ay) || 1; for (let i = a + 1; i < b; i++) { const v = Math.abs((bx - ax) * (ay - q[i][1]) - (ax - q[i][0]) * (by - ay)) / l; if (v > m) { m = v; k = i; } } if (m > eps) { rdp(a, k); rdp(k, b); } else out.push(q[b]); };
      out.push(q[0]); rdp(0, q.length - 1); const ys = out.map(p => p[1]), lo = Math.min(...ys); if (Math.max(...ys) - lo > 5) { S.pts = out.slice(0, 20).map(([r, y]) => ({ r: r1(E.clamp(r, 1, 90)), y: r1(y - lo), c: false })); sel = -1; } }
  }
  box = null; rebuild(1); panel(); commit();
}
addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
$('ctl').addEventListener('click', e => { if (e.target.id === 'e-draw') { drawing = !drawing; ink = []; sel = -1; editor(); } if (e.target.id === 'e-corner') { S.pts[sel].c = !S.pts[sel].c; rebuild(1); commit(); } if (e.target.id === 'e-del') delPt(); });
function delPt() { if (sel < 0 || S.pts.length < 3) return; const c = S.pts.filter((_, i) => i !== sel); if (Math.max(...c.map(p => p.y)) - Math.min(...c.map(p => p.y)) < 4) return; S.pts = c; sel = -1; rebuild(1); commit(); }
$('ctl').addEventListener('focusin', e => { if (e.target.dataset?.k && !drag && sel !== +e.target.dataset.k) { sel = +e.target.dataset.k; editor(); $('ed').querySelector(`[data-k="${sel}"]`).focus(); } });
$('ctl').addEventListener('keydown', e => { if (!e.target.dataset?.k) return; const d = { ArrowLeft: [-.5, 0], ArrowRight: [.5, 0], ArrowUp: [0, .5], ArrowDown: [0, -.5] }[e.key], k = +e.target.dataset.k; if (d) { e.preventDefault(); const p = S.pts[k]; p.r = E.clamp(p.r + d[0], 1, 90); p.y += d[1]; sel = k; rebuild(1); commit(); $('ed').querySelector(`[data-k="${k}"]`).focus(); } if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delPt(); } });
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !/^(text|number)$/.test(e.target.type)) { e.preventDefault(); e.shiftKey ? travel(redo, undo) : travel(undo, redo); } });

/* ---- кнопки над сценой ---- */
function bars() {
  const m = [['lamp', 'Lamp'], ['cut', 'Section'], ['frame', 'Frame']];
  $('modes').innerHTML = m.map(([k, l]) => `<button data-m="${k}" aria-pressed="${V.mode === k}"><span>${l}</span></button>`).join('') + `<button data-a="pt" aria-pressed="${V.pt}" title="Ray-traced light and shadows" style="margin-left:auto"><span>Path tracing</span></button><button data-a="dims" aria-pressed="${V.dims}"><span>Dimensions</span></button><button id="fit" data-a="fit"><span>Fit view</span></button><button data-a="undo" ${undo.length ? '' : 'disabled'}><span>Undo</span></button><button data-a="redo" ${redo.length ? '' : 'disabled'}><span>Redo</span></button>`;
}
$('modes').onclick = e => { const b = e.target.closest('button'); if (!b) return; const { m, a } = b.dataset; if (m) V.mode = m; if (a === 'pt') V.pt = !V.pt; if (a === 'dims') V.dims = !V.dims; if (a === 'fit') frame(); if (a === 'undo') travel(undo, redo); if (a === 'redo') travel(redo, undo); store.set('view', V); look(); lights(); dims(); bars(); dirty = true; $('modes').querySelector(m ? `[data-m="${m}"]` : `[data-a="${a}"]`)?.focus(); };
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
  r.push(['Stretcher', '3 mm steel wire: two uprights and two crossbars', `${mtr(b.wire * 1.05)} m`]);
  if (s.type !== 'ceiling' && st.kind !== 'none') {
    const m = NAMES[st.mat], l = G.legLen, one = num(l / Math.max(1, G.legs), 0);
    r.push(st.kind === 'wire' ? ['Wire legs', `${m}, ${st.d} mm diameter`, `${G.legs} × ${one} cm`] : st.kind === 'wood' ? ['Legs and support ring', `${m}, tapered from ${num(st.d * 1.5, 0)} to ${num(st.d * .9, 0)} mm`, `${G.legs} × ${one} cm`] : st.kind === 'post' ? ['Pole', `${m} tube, ${st.d} mm diameter, cord runs inside`, `${one} cm`] : ['Cross base', `${m}, two slotted planks, ${st.h} cm high, ${num(Math.max(1.6, st.d * .14), 1)} cm thick`, `2 × ${num(l / 2, 0)} cm`]);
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
function load(s) { const n = sane(s); if (!n) return false; S = n; sel = -1; box = null; V.mode = 'lamp'; if (!V.on) setLight(true); rebuild(1); frame(); panel(); commit(); bars(); return true; }
function snap(s, w = 480, h = 600, on = true) { // рендер миниатюры тем же рендерером, потом возврат к основной сцене
  const keep = [cam.position.clone(), orbit.target.clone(), cam.aspect, cam.fov], pr = renderer.getPixelRatio(), cc = S.cord.color;
  const kb = [bakeU.uBakeP.value, bakeU.uBakeS.value]; bakeU.uBakeP.value = bakeU.uBakeS.value = 0; scene.remove(lamp.group); dimLine.visible = false; TH.set(s, 1, 1024); scene.add(TH.group); lights(TH, s, { on, power: 1, room: .35, bg: '#5d3f2d', set: 'studio' });
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); cam.aspect = w / h; frame(TH, s, w / h, 1.55); cam.updateProjectionMatrix(); renderer.render(scene, cam); const url = canvas.toDataURL('image/jpeg', .82);
  scene.remove(TH.group); scene.add(lamp.group); [bakeU.uBakeP.value, bakeU.uBakeS.value] = kb; MAT.cord.color.set(cc); MAT.cordparts.color.set(cc); cam.position.copy(keep[0]); orbit.target.copy(keep[1]); cam.aspect = keep[2]; cam.lookAt(orbit.target); cam.updateProjectionMatrix(); renderer.setPixelRatio(pr); if (W) renderer.setSize(W, H, false); lights(); dims(); if (W) draw(); return url;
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
function parts() { const no = new Set(); if (!$('xc').checked) ['cord', 'cord_parts'].forEach(x => no.add(x)); if (!$('xo').checked) no.add('outlet'); if (!$('xs').checked) ['stand', 'base'].forEach(x => no.add(x)); if (!$('xb').checked) ['bulb', 'socket', 'frame'].forEach(x => no.add(x)); return n => !no.has(n); }
function bumpBaked() { const { x: rx, y: ry } = lamp.paper.userData.u.uTile.value, n = 2048, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); for (let i = 0; i < rx; i++) for (let j = 0; j < ry; j++) g.drawImage(fibreMap.image, i * n / rx, n - (j + 1) * n / ry, n / rx + 1, n / ry + 1); return c; }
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
scanStored(renderer).then(r => r && scanUse(r)).catch(() => {});
addEventListener('hashchange', () => show(location.hash.slice(1), false));
document.querySelector('header nav').onclick = e => { const a = e.target.closest('a'); if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); show(a.hash.slice(1)); } };

/* ================= Запуск ================= */
show(location.hash.slice(1), false); panel(); bars(); library(); resize(); rebuild(1); frame(); $('wait').remove(); loop(); if (!self.__noshoot) setTimeout(shoot, 700);
if (new URLSearchParams(location.search).has('test')) window.T = { get S() { return S; }, V, load, lamp, E, cam, orbit, refresh, setDirty() { dirty = true; }, PTL, FAC, GAIN, get bake() { return bake; }, bakeU, draw, get undo() { return undo.length; } };

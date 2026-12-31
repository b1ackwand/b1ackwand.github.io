// Расчёт света трассировкой лучей не по пикселям экрана, а по поверхностям: в каждой вершине лампы и в точках пола и стены
// копится освещённость. Она не зависит от камеры, поэтому лампу можно вращать без шума и ожидания.
// Свет лампочки и свет комнаты хранятся отдельно: выключатель, яркость и температура меняются мгновенно.
import * as THREE from 'three';
import { MeshBVH, MeshBVHUniformStruct, shaderStructs, shaderIntersectFunction } from 'three-mesh-bvh';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const AW = 1024, PS = 512, S0 = .4, MAXM = 16, ROWS = 240;
const VERT = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';

// общая для расчёта и показа развёртка фона: 0 циклорама, 1 комната (пол и стена)
export const SET_GLSL = `
uniform int uSet;uniform vec2 uWallP; // z стены и высота центра стены
vec2 warp(vec2 q,float s){float r=length(q);return (r<1e-5?vec2(0.):q/r)*(s/(s+${S0.toFixed(2)}))*.5+.5;}
vec3 setUV(vec3 p,bool wall){ // xy: место в своей карте, z: номер карты
  if(uSet==1){if(wall){vec2 q=p.xy-vec2(0.,uWallP.y);return vec3(warp(q,length(q)),1.);}return vec3(warp(p.xz,length(p.xz)),0.);}
  float r=length(p.xz),s=r;if(r>6.){vec2 q=vec2(r-6.,3.-p.y);s=q.y>0.?6.+3.*atan(q.x,q.y):10.712+p.y-3.;}
  return vec3(warp(p.xz,s),0.);}
vec4 fetchSet(sampler2D t,vec3 u){vec2 e=vec2(1.5/${PS}.);return texture2D(t,vec2((clamp(u.xy,e,1.-e).x+u.z)*.5,(clamp(u.xy,e,1.-e).y*${PS}.+uBase)/uAH));}
`;
const BAKE = paperGLSL => `
precision highp float;precision highp int;precision highp isampler2D;precision highp usampler2D;
#define BVH_STACK_DEPTH 48
#define TRI_INTERSECT_EPSILON 1e-6
${shaderStructs}
${shaderIntersectFunction}
#define PI 3.14159265
layout(location=1) out vec4 oDA;layout(location=2) out vec4 oB;layout(location=3) out vec4 oDB;
uniform BVH bvh;uniform sampler2D tPos,tNor,tUvq,tMap,pA,pDA,pB,pDB;
uniform float uAlpha,uBase,uAH;uniform int uMode,uBulbN;uniform uint uSeed;
uniform vec4 mCol[${MAXM}];uniform vec3 uBulbP[3],uFloorC,uWallC,uKeyDir;uniform float uBulbR,uBulbH,uLapW,uKeyE,uSkyE;uniform vec4 uShade;
${SET_GLSL}
${paperGLSL}
uvec4 st;
vec4 rnd(){st=st*1664525u+1013904223u;st.x+=st.y*st.w;st.y+=st.z*st.x;st.z+=st.x*st.y;st.w+=st.y*st.z;st^=st>>16u;st.x+=st.y*st.w;st.y+=st.z*st.x;st.z+=st.x*st.y;st.w+=st.y*st.z;return vec4(st)*(1./4294967296.);}
void basis(vec3 n,out vec3 t,out vec3 b){float s=n.z>=0.?1.:-1.,a=-1./(s+n.z),c=n.x*n.y*a;t=vec3(1.+s*n.x*n.x*a,s*c,-s*n.x);b=vec3(c,s+n.y*n.y*a,-n.y);}
vec3 cone(vec3 n,float cm,vec2 u){vec3 t,b;basis(n,t,b);float c=1.-u.x*(1.-cm),s=sqrt(max(0.,1.-c*c)),p=2.*PI*u.y;return t*s*cos(p)+b*s*sin(p)+n*c;}
vec3 cosDir(vec3 n,vec2 u){vec3 t,b;basis(n,t,b);float r=sqrt(u.x),p=2.*PI*u.y;return t*r*cos(p)+b*r*sin(p)+n*sqrt(max(0.,1.-u.x));}
float backD(vec3 p){vec2 q=vec2(length(p.xz)-6.,3.-p.y);return 3.-(length(max(q,0.))+min(max(q.x,q.y),0.));}
bool back(vec3 o,vec3 d,out float t,out bool wall){
  wall=false;
  if(uSet==1){t=1e9;if(d.y<-1e-5)t=-o.y/d.y;if(d.z<-1e-5){float w=(uWallP.x-o.z)/d.z;if(w>0.&&w<t){t=w;wall=true;}}return t<30.&&t>0.;}
  t=0.;for(int i=0;i<32;i++){float h=backD(o+d*t);t+=h;if(h<.0006*max(1.,t))break;}return true;}
vec3 sky(vec3 d){ // мягкое окно слева спереди и рассеянный свет сверху
  return uSkyE*(vec3(.55,.56,.6)*(.45+.55*max(0.,d.y))+vec3(1.,.95,.86)*1.5*smoothstep(.45,.95,dot(d,normalize(vec3(-.75,.35,.55)))));}
bool hit(vec3 o,vec3 d,out uvec4 fi,out vec3 fn,out vec3 bc,out float dist){float side;fi=uvec4(0u);fn=bc=vec3(0.);dist=1e9;return bvhIntersectFirstHit(bvh,o,d,fi,fn,bc,side,dist);}
bool clear(vec3 o,vec3 d,float tm){uvec4 fi;vec3 fn,bc;float t;return !hit(o,d,fi,fn,bc,t)||t>tm;}
ivec2 ix(uint i){return ivec2(int(i%${AW}u),int(i/${AW}u));}
vec3 bary(sampler2D t,uvec4 f,vec3 b){return (texelFetch(t,ix(f.x),0)*b.x+texelFetch(t,ix(f.y),0)*b.y+texelFetch(t,ix(f.z),0)*b.z).rgb;}
void paper(vec2 uv,vec2 q,out vec3 R,out vec3 T){vec3 c=texture2D(tMap,uv).rgb;float lap=step(abs(fract(q.x+.5)-.5)*q.y,uLapW*.5);R=c*PAPER_R;T=PAPER_T*pow(c,vec3(1.7))*(1.-.3*lap);}
// свет, который приходит по лучу: берём уже накопленную освещённость в точке попадания, так отражения считаются сами
vec3 arrive(vec3 o,vec3 d){
  uvec4 fi;vec3 fn,bc;float t,tb;bool wall,m=hit(o,d,fi,fn,bc,t),b=back(o,d,tb,wall);
  if(b&&(!m||tb<t)){vec3 p=o+d*tb;if(uSet==0&&p.y>3.4)return uMode==1?sky(d):vec3(0.);return (wall||uSet==0?uWallC:uFloorC)*fetchSet(pA,setUV(p,wall)).rgb/PI;}
  if(!m)return uMode==1?sky(d):vec3(0.);
  int k=int(texelFetch(tPos,ix(fi.x),0).w+.5)-1;vec3 n=bary(tNor,fi,bc);bool front=dot(n,d)<0.;vec3 ea=bary(pA,fi,bc);
  if(mCol[k].w<.5)return mCol[k].rgb*ea/PI;
  vec3 eb=bary(pB,fi,bc),R,T;vec4 u=texelFetch(tUvq,ix(fi.x),0)*bc.x+texelFetch(tUvq,ix(fi.y),0)*bc.y+texelFetch(tUvq,ix(fi.z),0)*bc.z;paper(u.xy,u.zw,R,T);
  return (front?R*ea+T*eb:R*eb+T*ea)/PI;}
void add(inout vec3 E,inout vec4 D,vec3 c,vec3 d){E+=c;float l=dot(c,vec3(.3,.6,.1));D+=vec4(d*l,l);}
void gather(vec3 p,vec3 n,out vec3 E,out vec4 D){
  E=vec3(0.);D=vec4(0.);vec3 o=p+n*.0012;vec4 r=rnd(),q=rnd();
  if(uMode==0){int i=min(uBulbN-1,int(r.x*float(uBulbN)));vec3 c=uBulbP[i];c.y+=(r.y-.5)*uBulbH;vec3 z=normalize(o-c);c+=cone(z,0.,q.xy)*uBulbR;
    vec3 v=c-o;float l=length(v);v/=l;float cs=dot(n,v);if(cs>0.&&clear(o,v,l))add(E,D,vec3(min(cs/max(l*l,.0009),400.)*float(uBulbN)),v);}
  else{vec3 v=normalize(uKeyDir+(cosDir(uKeyDir,q.xy)-uKeyDir*.7)*.16);float cs=dot(n,v);if(cs>0.&&clear(o,v,50.))add(E,D,vec3(1.,.93,.82)*cs*uKeyE,v);}
  for(int k=0;k<2;k++){vec4 w=rnd();vec3 d;float pd;vec3 c=uShade.xyz-o;float l=length(c);
    if(uMode==0&&l>uShade.w*1.03){float cm=sqrt(max(0.,1.-uShade.w*uShade.w/(l*l)));c/=l;d=w.x<.6?cone(c,cm,w.yz):cosDir(n,w.yz);float cs=dot(n,d);if(cs<=1e-4)continue;pd=.4*cs/PI+(dot(d,c)>=cm-1e-5?.6/(2.*PI*(1.-cm)):0.);}
    else{d=cosDir(n,w.yz);pd=max(1e-4,dot(n,d))/PI;}
    add(E,D,arrive(o,d)*max(0.,dot(n,d))/pd*.5,d);}
  if(any(isnan(E))||any(isinf(E))){E=vec3(0.);D=vec4(0.);}
}
void main(){
  ivec2 ip=ivec2(gl_FragCoord.xy);vec4 P=texelFetch(tPos,ip,0);
  if(P.w<.5){gl_FragColor=oDA=oB=oDB=vec4(0.);return;}
  st=uvec4(ip,uSeed,ip.x*7+ip.y*13);rnd();vec3 n=normalize(texelFetch(tNor,ip,0).xyz),E;vec4 D;
  gather(P.xyz,n,E,D);gl_FragColor=mix(texelFetch(pA,ip,0),vec4(E,1.),uAlpha);oDA=mix(texelFetch(pDA,ip,0),D,uAlpha);
  oB=oDB=vec4(0.);if(P.w<100.&&mCol[int(P.w+.5)-1].w>.5){gather(P.xyz,-n,E,D);oB=mix(texelFetch(pB,ip,0),vec4(E,1.),uAlpha);oDB=mix(texelFetch(pDB,ip,0),D,uAlpha);}
}`;
// сглаживание по самой поверхности: соседи берутся по сетке детали или по карте пола
const FILT = `
precision highp float;precision highp int;layout(location=1) out vec4 oDA;layout(location=2) out vec4 oB;layout(location=3) out vec4 oDB;
uniform sampler2D tPos,tNor,tUvq,pA,pDA,pB,pDB;uniform int uStep,uRows;uniform float uSig;uniform vec3 uGrid; // начало, ширина и число рядов сетки бумаги
float lm(vec3 c){return dot(c,vec3(.3,.6,.1));}
void main(){ivec2 ip=ivec2(gl_FragCoord.xy);vec4 P=texelFetch(tPos,ip,0),a0=texelFetch(pA,ip,0),b0=texelFetch(pB,ip,0);gl_FragColor=a0;oDA=texelFetch(pDA,ip,0);oB=b0;oDB=texelFetch(pDB,ip,0);if(P.w<.5)return;
  float kr[3];kr[0]=.375;kr[1]=.25;kr[2]=.0625;vec4 A=vec4(0.),B=vec4(0.),DA=vec4(0.),DB=vec4(0.);float wa=0.,wb=0.,la=lm(a0.rgb),lb=lm(b0.rgb);
  vec4 N0=texelFetch(tNor,ip,0);int id=ip.y*${AW}+ip.x,st=int(N0.w);bool patch_=ip.y>=uRows;ivec3 g=ivec3(uGrid);int gi=id-g.x,gc=gi%g.y,gr=gi/g.y;bool sheet=!patch_&&gi>=0&&gr<g.z;vec4 U0=texelFetch(tUvq,ip,0);int rf=int(U0.z),rs=int(U0.w);bool ring=!patch_&&!sheet&&rs>1;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ivec2 q;
    if(patch_){int k=ip.x/${PS};q=ivec2(ip.x+x*uStep,ip.y+y*uStep);if(q.x<k*${PS}||q.x>=(k+1)*${PS}||q.y<uRows||q.y>=uRows+${PS})continue;}
    else if(sheet){int c=gc+x*uStep;int w=g.y-1;c=((c%w)+w)%w;int j=gr+y*uStep;if(j<0||j>=g.z)continue;int i=g.x+j*g.y+c;q=ivec2(i%${AW},i/${AW});}
    else if(ring){if(y!=0)continue;int i=rf+((id-rf+x*uStep)%rs+rs)%rs;q=ivec2(i%${AW},i/${AW});}
    else{if(x!=0||st==0&&y!=0)continue;int i=id+y*st*uStep;if(i<0)continue;q=ivec2(i%${AW},i/${AW});if(q.y>=uRows)continue;}
    vec4 Q=texelFetch(tPos,q,0);if(abs(Q.w-P.w)>.1)continue;vec4 a=texelFetch(pA,q,0),b=texelFetch(pB,q,0);float k=kr[abs(x)]*kr[abs(y)];
    if(!patch_)k*=max(.0,dot(N0.xyz,texelFetch(tNor,q,0).xyz))*exp(-distance(P.xyz,Q.xyz)*(sheet?12.:30.));
    float da=(lm(a.rgb)-la)/(la+.02),db=(lm(b.rgb)-lb)/(lb+.02),ka=k*exp(-da*da*uSig),kb=k*exp(-db*db*uSig);A+=a*ka;DA+=texelFetch(pDA,q,0)*ka;wa+=ka;B+=b*kb;DB+=texelFetch(pDB,q,0)*kb;wb+=kb;}
  if(wa>1e-4){gl_FragColor=A/wa;oDA=DA/wa;}if(wb>1e-4){oB=B/wb;oDB=DB/wb;}
}`;

export class Bake {
  constructor(renderer, paperGLSL, paperU) {
    this.r = renderer; this.n = 0; this.max = 160; this.tiles = 2; this.tile = 0; this.mode = 0; this.cur = [0, 0]; this.fence = null; this.bvhU = new MeshBVHUniformStruct();
    const v3 = () => new THREE.Vector3(), nil = { value: null };
    this.set = { uSet: { value: 0 }, uWallP: { value: new THREE.Vector2() }, uBase: { value: 1 }, uAH: { value: 2 } };
    this.u = { bvh: { value: this.bvhU }, tPos: { value: null }, tNor: { value: null }, tUvq: { value: null }, tMap: { value: null }, pA: { value: null }, pDA: { value: null }, pB: { value: null }, pDB: { value: null }, uAlpha: { value: 1 }, uMode: { value: 0 }, uSeed: { value: 1 }, uBulbN: { value: 1 }, mCol: { value: Array.from({ length: MAXM }, () => new THREE.Vector4()) }, uBulbP: { value: [v3(), v3(), v3()] }, uFloorC: { value: new THREE.Color() }, uWallC: { value: new THREE.Color() }, uKeyDir: { value: v3() }, uBulbR: { value: .03 }, uBulbH: { value: 0 }, uLapW: { value: .5 }, uKeyE: { value: 1 }, uSkyE: { value: 1 }, uShade: { value: new THREE.Vector4() }, ...this.set, ...paperU };
    const mat = (f, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: f, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.quad = new FullScreenQuad(mat(BAKE(paperGLSL), this.u));
    this.fu = { tPos: this.u.tPos, tNor: this.u.tNor, tUvq: this.u.tUvq, pA: { value: null }, pDA: { value: null }, pB: { value: null }, pDB: { value: null }, uStep: { value: 1 }, uRows: { value: 1 }, uSig: { value: 1 }, uGrid: { value: v3() } };
    this.filt = new FullScreenQuad(mat(FILT, this.fu));
    // то, что читают материалы сцены: [лампа, комната] × [A, DA, B, DB]
    this.out = { bL: { value: [null, null, null, null] }, bR: { value: [null, null, null, null] } };
    this.rt = null; this.compiled = false; this.live = false;
  }
  static ok(r) { return !!r.extensions.get('EXT_color_buffer_float') && r.getContext().getParameter(r.getContext().MAX_DRAW_BUFFERS) >= 4; }
  compile(cam) { const r = this.r, keep = r.getRenderTarget(); r.setRenderTarget(this.rt[0][0]); const p = Promise.all([r.compileAsync(this.quad._mesh, cam), r.compileAsync(this.filt._mesh, cam)]); r.setRenderTarget(keep); p.catch(() => {}).then(() => this.compiled = true); }
  // list: [{ geo, color, paper, block, stride }]; block=false не отбрасывает тень (рёбра под бумагой)
  setScene(list, y, set) {
    let nv = 0, ni = 0; for (const m of list) { nv += m.geo.attributes.position.count; if (m.block) ni += m.geo.index.count; }
    const rows = Math.max(ROWS, Math.ceil((nv + 1) / AW)), H = rows + PS, N = AW * H, pos = new Float32Array(N * 4), nor = new Float32Array(N * 4), uvq = new Float32Array(N * 4), p3 = new Float32Array(nv * 3), idx = new Uint32Array(ni); let v = 0, w = 0; this.fu.uGrid.value.set(0, 1, 0);
    list.forEach((m, k) => {
      const p = m.geo.attributes.position.array, n = (m.geo.attributes.aN0 || m.geo.attributes.normal).array, t = m.geo.attributes.uv.array, q = m.geo.attributes.aQ?.array, W = m.geo.attributes.aW?.array, c = p.length / 3, ai = new Float32Array(c);
      for (let j = 0; j < c; j++) { const a = v + j, b = a * 4, e = j * 3; ai[j] = a; p3[a * 3] = pos[b] = p[e]; p3[a * 3 + 1] = pos[b + 1] = p[e + 1] + y; p3[a * 3 + 2] = pos[b + 2] = p[e + 2]; pos[b + 3] = k + 1; nor[b] = n[e]; nor[b + 1] = n[e + 1]; nor[b + 2] = n[e + 2]; nor[b + 3] = m.stride || 0; uvq[b] = t[j * 2]; uvq[b + 1] = t[j * 2 + 1]; if (q) { uvq[b + 2] = q[j]; uvq[b + 3] = W[j]; } }
      if (!m.paper) for (const [f, sg, n] of m.geo.userData.rings || []) for (let j = 0; j < sg * n; j++) { const b = (v + f + j) * 4; uvq[b + 2] = v + f + Math.floor(j / sg) * sg; uvq[b + 3] = sg; }
      if (m.block) { const ix = m.geo.index.array; for (let j = 0; j < ix.length; j++) idx[w++] = ix[j] + v; }
      m.geo.setAttribute('aI', new THREE.BufferAttribute(ai, 1)); if (m.paper) this.fu.uGrid.value.set(v, m.stride, c / m.stride);
      this.u.mCol.value[k].set(m.color.r, m.color.g, m.color.b, m.paper ? 1 : 0); v += c;
    });
    // точки пола и стены: чаще у лампы, реже вдали
    for (let k = 0; k <= set.kind; k++) for (let j = 0; j < PS; j++) for (let i = 0; i < PS; i++) {
      const a = (i + .5) / PS * 2 - 1, b = (j + .5) / PS * 2 - 1, q = Math.hypot(a, b), o = ((rows + j) * AW + k * PS + i) * 4; if (q >= .985) continue; const s = S0 * q / (1 - q), x = a / (q || 1), z = b / (q || 1); let P, n;
      if (k) { P = [x * s, set.wall[1] + z * s, set.wall[0]]; n = [0, 0, 1]; if (P[1] < 0) P[1] = 0; }
      else if (set.kind || s <= 6) { P = [x * s, 0, z * s]; n = [0, 1, 0]; if (set.kind && P[2] < set.wall[0]) P[2] = set.wall[0]; }
      else if (s < 10.712) { const f = (s - 6) / 3, r = 6 + 3 * Math.sin(f); P = [x * r, 3 - 3 * Math.cos(f), z * r]; n = [-x * Math.sin(f), Math.cos(f), -z * Math.sin(f)]; }
      else { P = [x * 9, 3 + s - 10.712, z * 9]; n = [-x, 0, -z]; }
      pos.set([...P, 100 + k], o); nor.set([...n, 0], o);
    }
    const tex = d => { const t = new THREE.DataTexture(d, AW, H, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; }, u = this.u;
    for (const [k, d] of [['tPos', pos], ['tNor', nor], ['tUvq', uvq]]) { u[k].value?.dispose(); u[k].value = tex(d); }
    this.set.uSet.value = set.kind; this.set.uWallP.value.set(...set.wall); this.set.uBase.value = rows; this.set.uAH.value = H; this.fu.uRows.value = rows;
    if (!ni) { idx.fill(0); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p3, 3)); g.setIndex(new THREE.BufferAttribute(ni ? idx : new Uint32Array([0, 0, 0]), 1));
    this.bvhU.updateFrom(new MeshBVH(g, { strategy: 0, targetLeafSize: 4, maxDepth: 40 }));
    if (!this.rt || this.H !== H) {
      this.rt?.flat().forEach(t => t.dispose()); this.H = H; const mk = () => new THREE.WebGLRenderTarget(AW, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, count: 4 });
      this.rt = [0, 1, 2, 3].map(() => [mk(), mk()]); // лампа, комната, их сглаженные копии
    }
    this.restart(); this.live = false;
  }
  restart() { this.n = 0; this.tile = 0; this.mode = 0; }
  idle(now) {
    if (!this.fence) return true; const gl = this.r.getContext(), st = gl.clientWaitSync(this.fence, 0, 0);
    if (st === gl.TIMEOUT_EXPIRED && now - this.sent < 4000) return false;
    gl.deleteSync(this.fence); this.fence = null; const dt = now - this.sent;
    if (dt < 600) this.tiles = Math.min(24, Math.max(1, dt > 140 ? this.tiles * 2 : dt > 60 ? this.tiles + 1 : dt < 40 ? this.tiles - 1 : this.tiles)); return true;
  }
  // часть одного прохода; true, когда посчитаны и лампа, и комната
  step(now) {
    const r = this.r, u = this.u, m = this.mode, A = this.rt[m][this.cur[m]], B = this.rt[m][1 - this.cur[m]], keep = r.getRenderTarget(), ac = r.autoClear;
    if (!this.tile) { const n = this.n; u.uAlpha.value = !n ? 1 : n < 10 ? .45 : 1 / (n - 8); u.uMode.value = m; u.uSeed.value = (n * 7919 + m * 104729 + 17) >>> 0; this.k = this.tiles; if (!n && !this.keepOld) { r.setRenderTarget(A); r.clear(true, false, false); } }
    ['pA', 'pDA', 'pB', 'pDB'].forEach((k, i) => u[k].value = A.textures[i]); r.autoClear = false;
    const y0 = Math.floor(this.H * this.tile / this.k), y1 = Math.floor(this.H * (this.tile + 1) / this.k); B.scissorTest = true; B.scissor.set(0, y0, AW, y1 - y0); r.setRenderTarget(B); this.quad.render(r); B.scissorTest = false; r.setRenderTarget(keep); r.autoClear = ac;
    const gl = r.getContext(); this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); this.sent = now;
    if (++this.tile < this.k) return false; this.tile = 0; this.cur[m] = 1 - this.cur[m]; this.mode = 1 - m; if (this.mode) return false; this.n++; return true;
  }
  resolve() {
    const r = this.r, f = this.fu, keep = r.getRenderTarget(), n = this.n, it = n < 40 ? 4 : n < 100 ? 3 : 2;
    for (const m of [0, 1]) {
      let src = this.rt[m][this.cur[m]], d = 0; const T = this.rt[2 + m];
      for (let i = 0; i < it; i++) { ['pA', 'pDA', 'pB', 'pDB'].forEach((k, j) => f[k].value = src.textures[j]); f.uStep.value = 1 << i; f.uSig.value = !i && n < 120 ? 0 : 1.5 + n * .35; r.setRenderTarget(T[d]); this.filt.render(r); src = T[d]; d = 1 - d; }
      (m ? this.out.bR : this.out.bL).value = [...src.textures];
    }
    r.setRenderTarget(keep); this.live = true;
  }
}

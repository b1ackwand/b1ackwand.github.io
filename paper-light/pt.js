// Трассировка пути для неподвижного кадра: бумага рассеивает свет насквозь, каркас даёт настоящие тени,
// шум убирает à-trous фильтр по нормалям и глубине. Работает поверх WebGL2, пока камера и лампа не меняются.
import * as THREE from 'three';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, shaderStructs, shaderIntersectFunction } from 'three-mesh-bvh';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const MAXM = 16;

const traceFrag = paperGLSL => `
precision highp float;precision highp int;precision highp isampler2D;precision highp usampler2D;
#define BVH_STACK_DEPTH 48
#define TRI_INTERSECT_EPSILON 1e-6
${shaderStructs}
${shaderIntersectFunction}
#define PI 3.14159265
layout(location=1) out vec4 oAlb;layout(location=2) out vec4 oNor;
varying vec2 vUv;
uniform BVH bvh;uniform sampler2D aNor,aUv,aRib,tMap,tWood;uniform sampler2D pRad,pAlb,pNor;
uniform mat4 camW,camPI;uniform vec2 uRes;uniform int uN;uniform uint uSeed;
uniform vec4 mCol[${MAXM}],mPar[${MAXM}]; // цвет, шероховатость; металл, вид (0 обычный, 1 бумага, 2 лампочка, 3 дерево)
uniform vec3 uBulbP[3],uBulbE,uKeyDir,uKeyE,uSky,uWall;uniform int uBulbN;uniform float uBulbR,uBulbH,uLapW;uniform vec2 uRib;
uniform vec4 uShade; // сфера вокруг абажура
${paperGLSL}
uvec4 st;
void pcg(){st=st*1664525u+1013904223u;st.x+=st.y*st.w;st.y+=st.z*st.x;st.z+=st.x*st.y;st.w+=st.y*st.z;st^=st>>16u;st.x+=st.y*st.w;st.y+=st.z*st.x;st.z+=st.x*st.y;st.w+=st.y*st.z;}
vec4 rnd(){pcg();return vec4(st)*(1./4294967296.);}
void basis(vec3 n,out vec3 t,out vec3 b){float s=n.z>=0.?1.:-1.,a=-1./(s+n.z),c=n.x*n.y*a;t=vec3(1.+s*n.x*n.x*a,s*c,-s*n.x);b=vec3(c,s+n.y*n.y*a,-n.y);}
vec3 cosDir(vec3 n,vec2 u){vec3 t,b;basis(n,t,b);float r=sqrt(u.x),p=2.*PI*u.y;return normalize(t*r*cos(p)+b*r*sin(p)+n*sqrt(max(0.,1.-u.x)));}
vec3 coneDir(vec3 n,float cm,vec2 u){vec3 t,b;basis(n,t,b);float c=1.-u.x*(1.-cm),s=sqrt(max(0.,1.-c*c)),p=2.*PI*u.y;return t*s*cos(p)+b*s*sin(p)+n*c;}
// фон-циклорама: пол, скругление радиусом 3 м, стена на 9 м
float backD(vec3 p){vec2 q=vec2(length(p.xz)-6.,3.-p.y);return 3.-(length(max(q,0.))+min(max(q.x,q.y),0.));}
bool back(vec3 o,vec3 d,float tm,out float t,out vec3 n){
  t=0.;for(int i=0;i<40;i++){float h=backD(o+d*t);t+=h;if(h<.0005*max(1.,t)||t>tm)break;}
  if(t>=tm)return false;vec3 p=o+d*t;vec2 q=vec2(length(p.xz)-6.,3.-p.y),g=q.x>0.&&q.y>0.?normalize(q):q.x>q.y?vec2(1.,0.):vec2(0.,1.);
  n=normalize(vec3(-p.xz/max(1e-4,length(p.xz))*g.x,g.y).xzy);return true;}
struct Hit{float t;vec3 p,n,g;vec3 alb;float rough,metal;int kind;float tr;};
bool hitMesh(vec3 o,vec3 d,out uvec4 fi,out vec3 fn,out vec3 bc,out float dist){float side;fi=uvec4(0u);fn=bc=vec3(0.);dist=1e9;return bvhIntersectFirstHit(bvh,o,d,fi,fn,bc,side,dist);}
int matOf(uvec4 fi){return int(texelFetch1D(aNor,fi.x).w+.5);}
bool lit(vec3 o,vec3 d,float tm){uvec4 fi;vec3 fn,bc;float t;if(!hitMesh(o,d,fi,fn,bc,t)||t>tm)return true;return tm<50.&&mPar[matOf(fi)].y==2.;}
bool trace(vec3 o,vec3 d,out Hit h){
  uvec4 fi;vec3 fn,bc;float t;bool m=hitMesh(o,d,fi,fn,bc,t);float tb;vec3 nb;
  h.metal=0.;h.rough=1.;h.kind=0;h.tr=0.;
  if(back(o,d,m?t:40.,tb,nb)){h.t=tb;h.p=o+d*tb;h.p+=nb*(.0012-backD(h.p));h.n=h.g=nb;h.alb=uWall;h.kind=4;return true;}
  if(!m)return false;
  vec4 a=textureSampleBarycoord(aNor,bc,fi.xyz),u=textureSampleBarycoord(aUv,bc,fi.xyz);int k=matOf(fi);
  h.t=t;h.p=o+d*t;h.g=fn;h.alb=mCol[k].rgb;h.rough=mCol[k].w;h.metal=mPar[k].x;h.kind=int(mPar[k].y+.5);vec3 n=normalize(a.xyz);
  if(h.kind==1){vec3 s=paperSlope(u.xy);n=paperNormal(n,s.xy);float lap=step(abs(fract(u.z+.5)-.5)*u.w,uLapW*.5);h.alb=texture2D(tMap,u.xy).rgb;vec2 pg=textureSampleBarycoord(aRib,bc,fi.xyz).xy;float rib=(1.-smoothstep(uRib.x*.5,uRib.x*.5+.05,abs(fract(pg.x+.5)-.5)*pg.y))*uRib.y;h.tr=paperDensity(u.xy,s.z)*(1.-.3*lap)*(1.-.85*rib);}
  if(h.kind==3)h.alb*=texture2D(tWood,u.xy*vec2(1.,.4)).rgb;
  if(dot(n,fn)<0.)n=-n;h.n=dot(n,d)<-.02?n:normalize(n-d*(dot(n,d)+.02));return true;}
void main(){
  st=uvec4(gl_FragCoord.xy,uint(uN),uSeed);pcg();
  vec4 r0=rnd();vec2 px=(gl_FragCoord.xy+(r0.xy+r0.zw-1.)*.75)/uRes*2.-1.;
  vec3 o,d;ndcToCameraRay(px,camW,camPI,o,d);d=normalize(d);
  vec3 L=vec3(0.),T=vec3(1.),alb=vec3(1.),nor=vec3(0.);float dep=0.;Hit h;float coneP=0.;
  for(int b=0;b<6;b++){
    if(!trace(o,d,h)){L+=T*uSky;break;}
    if(h.kind==4&&b>0&&h.p.y>3.4){L+=T*uSky;break;}
    vec3 paperT=vec3(0.),R=h.alb;
    if(h.kind==1){paperT=.52*pow(h.alb,vec3(1.7))*h.tr;R=h.alb*.44;float mu=abs(dot(d,h.n));if(b==0)paperT*=.3+.95*mu;}
    if(b==0){dep=h.t;nor=h.n;alb=h.kind==1?R+paperT:h.kind==2?vec3(1.):h.alb;}
    if(h.kind==2){if(b==0)L+=uBulbE*14.;break;}
    vec4 r=rnd(),q=rnd(),w=rnd();
    // зеркальная часть у металла и лака
    float fr=pow(1.-max(0.,-dot(d,h.n)),5.);vec3 F=mix(vec3(.04),h.alb,h.metal);F+=(1.-F)*fr*(1.-h.rough);float ps=h.kind==1||h.kind==4?0.:clamp(max(F.r,max(F.g,F.b)),.08,.95);
    vec3 clampMax=vec3(b==0?1e3:4.);
    if(ps>0.&&r.x<ps){T*=F/ps;vec3 m=normalize(reflect(d,h.n)+h.rough*h.rough*.9*(cosDir(h.n,q.xy)*sqrt(q.z)));if(dot(m,h.g)<=0.)break;
      float s=pow(max(0.,dot(reflect(d,h.n),uKeyDir)),2./max(.02,h.rough*h.rough*h.rough*h.rough));if(s>.01&&lit(h.p+h.g*4e-4,uKeyDir,60.))L+=min(clampMax,T*uKeyE*s*.25/max(.02,h.rough*h.rough));
      o=h.p+h.g*4e-4;d=m;continue;}
    if(ps>0.)T*=(1.-h.metal)/(1.-ps);
    if(max(T.r,max(T.g,T.b))<.003)break;
    // прямой свет лампочки, для бумаги с обеих сторон
    {int i=min(uBulbN-1,int(r.y*float(uBulbN)));vec3 c=uBulbP[i];c.y+=(r.w-.5)*uBulbH;vec3 to=c-h.p;float dc=length(to);vec3 z=to/dc;vec3 sp=c-coneDir(z,0.,q.xy)*uBulbR,ld=sp-h.p;float l=length(ld);ld/=l;
      float c0=dot(h.n,ld);vec3 f=c0>0.?R:paperT;float sg=dot(h.g,ld)>0.?1.:-1.;
      if(max(uBulbE.r,uBulbE.b)>0.&&max(f.r,f.b)>0.&&(h.kind==1||sg>0.)&&lit(h.p+h.g*sg*4e-4,ld,l-.001))L+=min(clampMax,T*f/PI*abs(c0)*uBulbE*float(uBulbN)/max(dc*dc,.0009));}
    {vec3 ld=normalize(uKeyDir+cosDir(uKeyDir,q.zw)*.13-uKeyDir*.09);float c0=dot(h.n,ld);vec3 f=c0>0.?R:paperT;float sg=dot(h.g,ld)>0.?1.:-1.;
      if((h.kind==1||c0>0.&&sg>0.)&&lit(h.p+h.g*sg*4e-4,ld,60.))L+=min(clampMax,T*f/PI*abs(c0)*uKeyE);}
    // продолжение пути
    vec3 n=h.n,g=h.g;
    if(h.kind==1){float pt=clamp(paperT.g/(R.g+paperT.g+1e-4),.1,.9);if(r.z<pt){T*=paperT/pt;n=-n;g=-g;}else T*=R/(1.-pt);d=cosDir(n,w.xy);}
    else{T*=R;vec3 c=uShade.xyz-h.p;float l=length(c);
      if(l>uShade.w*1.02){float cm=sqrt(max(0.,1.-uShade.w*uShade.w/(l*l)));c/=l;d=r.w<.5?coneDir(c,cm,w.xy):cosDir(n,w.xy);float cs=dot(n,d);if(cs<=0.)break;float pd=.5*cs/PI+(dot(d,c)>=cm-1e-5?.5/(2.*PI*(1.-cm)):0.);T*=cs/PI/pd;}
      else d=cosDir(n,w.xy);}
    if(dot(d,g)<=0.)break;
    o=h.p+g*4e-4;
    if(b>1){float k=clamp(max(T.r,max(T.g,T.b)),.1,1.);if(w.z>k)break;T/=k;}
  }
  if(any(isnan(L))||any(isinf(L)))L=vec3(0.);
  float k=1./float(uN+1);ivec2 ip=ivec2(gl_FragCoord.xy);
  vec4 a=vec4(min(L,vec3(40.)),dot(L,L)),c=vec4(alb,1.),e=vec4(nor,dep);
  if(uN>0){a=mix(texelFetch(pRad,ip,0),a,k);c=mix(texelFetch(pAlb,ip,0),c,k);e=mix(texelFetch(pNor,ip,0),e,k);}
  gl_FragColor=a;oAlb=c;oNor=e;
}`;

const filtFrag = `
precision highp float;varying vec2 vUv;uniform sampler2D tRad,tAlb,tNor;uniform int uStep,uFirst,uLast;uniform float uSig,uKeep;
vec3 enc(vec3 c){return c/(1.+c);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),sz=textureSize(tNor,0)-1;vec4 n0=texelFetch(tNor,p,0);vec3 a0=max(texelFetch(tAlb,p,0).rgb,.02);
  vec4 c0=texelFetch(tRad,p,0);if(uFirst==1)c0.rgb/=a0;
  if(uFirst==1){vec3 mx=vec3(0.),mn=vec3(0.);float cn=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){if(x==0&&y==0)continue;ivec2 q=clamp(p+ivec2(x,y),ivec2(0),sz);mn+=texelFetch(tRad,q,0).rgb/max(texelFetch(tAlb,q,0).rgb,.02);cn+=1.;}mn/=cn;c0.rgb=min(c0.rgb,mn*2.+.01);}
  vec3 sum=vec3(0.),e0=enc(c0.rgb);float w=0.;
  float kr[3];kr[0]=.375;kr[1]=.25;kr[2]=.0625;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ivec2 q=clamp(p+ivec2(x,y)*uStep,ivec2(0),sz);vec4 n=texelFetch(tNor,q,0);vec3 c=texelFetch(tRad,q,0).rgb;if(uFirst==1)c/=max(texelFetch(tAlb,q,0).rgb,.02);
    vec3 dc=enc(c)-e0;float k=kr[abs(x)]*kr[abs(y)]*exp(-dot(n.xyz-n0.xyz,n.xyz-n0.xyz)*45.-abs(n.w-n0.w)/(.012*n0.w*float(uStep)+.004)-dot(dc,dc)*uSig);sum+=c*k;w+=k;}
  vec3 r=sum/max(w,1e-5);if(uLast==1){r*=a0;}
  gl_FragColor=vec4(r,1.);}`;
const mixFrag = `
precision highp float;varying vec2 vUv;uniform sampler2D tDiffuse,tPT,tRaw;uniform float uMix,uKeep;
void main(){vec3 a=texture2D(tDiffuse,vUv).rgb,b=mix(texture2D(tPT,vUv).rgb,texture2D(tRaw,vUv).rgb,uKeep);gl_FragColor=vec4(mix(a,b,uMix),1.);}`;

export class PathTracer {
  constructor(renderer, paperGLSL, paperUniforms, wood) {
    this.r = renderer; this.n = 0; this.max = 220; this.tiles = 4; this.tile = 0; this.cur = 0; this.bvhU = new MeshBVHUniformStruct(); this.aN = new FloatVertexAttributeTexture(); this.aU = new FloatVertexAttributeTexture(); this.aR = new FloatVertexAttributeTexture(); this.ready = false; this.size = new THREE.Vector2();
    const u = this.u = { bvh: { value: this.bvhU }, aNor: { value: this.aN }, aUv: { value: this.aU }, aRib: { value: this.aR }, tWood: { value: wood }, pRad: { value: null }, pAlb: { value: null }, pNor: { value: null }, camW: { value: new THREE.Matrix4() }, camPI: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uN: { value: 0 }, uSeed: { value: 1 },
      mCol: { value: Array.from({ length: MAXM }, () => new THREE.Vector4()) }, mPar: { value: Array.from({ length: MAXM }, () => new THREE.Vector4()) }, uBulbP: { value: [0, 1, 2].map(() => new THREE.Vector3()) }, uBulbE: { value: new THREE.Vector3() }, uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyE: { value: new THREE.Vector3() }, uSky: { value: new THREE.Vector3() }, uWall: { value: new THREE.Color() }, uBulbN: { value: 1 }, uBulbR: { value: .03 }, uBulbH: { value: 0 }, uLapW: { value: .5 }, uShade: { value: new THREE.Vector4() }, tMap: { value: null } };
    for (const k of ['tRelief', 'tFibre', 'uTile', 'uCr', 'uFib', 'uRib']) u[k] = paperUniforms[k];
    const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.trace = new FullScreenQuad(mat(traceFrag(paperGLSL), u));
    this.filt = new FullScreenQuad(mat(filtFrag, { tRad: { value: null }, tAlb: { value: null }, tNor: { value: null }, uStep: { value: 1 }, uFirst: { value: 0 }, uLast: { value: 0 }, uSig: { value: 1 } }));
    this.mix = mat(mixFrag, { tDiffuse: { value: null }, tPT: { value: null }, tRaw: { value: null }, uMix: { value: 0 }, uKeep: { value: 0 } });
    const o = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false };
    this.acc = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { ...o, count: 3 }));
    this.tmp = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { ...o, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
  }
  static ok(r) { return !!r.extensions.get('EXT_color_buffer_float'); }
  // meshes: [{ geo, mat, kind, uv2 }], y: сдвиг группы по высоте
  setGeometry(list, y) {
    let nv = 0, ni = 0; for (const m of list) { nv += m.geo.attributes.position.count; ni += m.geo.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 4), uv = new Float32Array(nv * 4), rib = new Float32Array(nv * 2), idx = new Uint32Array(ni); let v = 0, i = 0;
    list.forEach((m, k) => {
      const p = m.geo.attributes.position, n = m.geo.attributes.normal, t = m.geo.attributes.uv, q = m.geo.attributes.aQ, w = m.geo.attributes.aW, P = m.geo.attributes.aP, Gp = m.geo.attributes.aG, ix = m.geo.index.array;
      for (let j = 0; j < p.count; j++) { const a = v + j; pos[a * 3] = p.array[j * 3]; pos[a * 3 + 1] = p.array[j * 3 + 1] + y; pos[a * 3 + 2] = p.array[j * 3 + 2]; nor[a * 4] = n.array[j * 3]; nor[a * 4 + 1] = n.array[j * 3 + 1]; nor[a * 4 + 2] = n.array[j * 3 + 2]; nor[a * 4 + 3] = k; uv[a * 4] = t.array[j * 2]; uv[a * 4 + 1] = t.array[j * 2 + 1]; if (q) { uv[a * 4 + 2] = q.array[j]; uv[a * 4 + 3] = w.array[j]; rib[a * 2] = P.array[j]; rib[a * 2 + 1] = Gp.array[j]; } }
      for (let j = 0; j < ix.length; j++) idx[i++] = ix[j] + v; v += p.count;
      const c = m.mat.color, wood = m.kind === 3; this.u.mCol.value[k].set(c.r, c.g, c.b, m.mat.roughness); this.u.mPar.value[k].set(m.mat.metalness, m.kind, wood ? 1 : 0, 0);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const bvh = new MeshBVH(g, { strategy: 0, targetLeafSize: 4, maxDepth: 40, indirect: false });
    this.bvhU.updateFrom(bvh); this.aN.updateFrom(new THREE.BufferAttribute(nor, 4)); this.aU.updateFrom(new THREE.BufferAttribute(uv, 4)); this.aR.updateFrom(new THREE.BufferAttribute(rib, 2)); this.ready = true; this.reset();
  }
  compile(cam) { // асинхронно, чтобы страница не замирала
    const r = this.r, keep = r.getRenderTarget(); r.setRenderTarget(this.acc[0]); const p = r.compileAsync(this.trace._mesh, cam); r.setRenderTarget(keep);
    p.catch(() => {}).then(() => this.compiled = true);
  }
  reset() { this.n = 0; this.tile = 0; this.mix.uniforms.uMix.value = 0; }
  setSize(w, h) { w = Math.max(4, Math.round(w)); h = Math.max(4, Math.round(h)); if (this.size.x === w && this.size.y === h) return; this.size.set(w, h); for (const t of [...this.acc, ...this.tmp]) t.setSize(w, h); this.reset(); }
  // видеокарта закончила прошлую полосу? Без этой проверки очередь команд растёт и система подвисает
  idle(now) {
    if (!this.fence) return true; const gl = this.r.getContext(), st = gl.clientWaitSync(this.fence, 0, 0);
    if (st === gl.TIMEOUT_EXPIRED && now - this.sent < 4000) return false;
    gl.deleteSync(this.fence); this.fence = null; const dt = now - this.sent;
    if (dt < 600) this.tiles = Math.min(24, Math.max(1, dt > 140 ? this.tiles * 2 : dt > 70 ? this.tiles + 1 : dt < 45 ? this.tiles - 1 : this.tiles)); // дольше значит вкладка в фоне
    return true;
  }
  // одна полоса кадра; возвращает true, когда накоплен ещё один полный проход
  step(cam, now) {
    const r = this.r, u = this.u, A = this.acc[this.cur], B = this.acc[1 - this.cur], { x: w, y: h } = this.size, keep = r.getRenderTarget(), ac = r.autoClear;
    if (!this.tile) { cam.updateMatrixWorld(); u.camW.value.copy(cam.matrixWorld); u.camPI.value.copy(cam.projectionMatrixInverse); u.uRes.value.set(w, h); u.uN.value = this.n; u.uSeed.value = (this.n * 7919 + 17) >>> 0; this.k = this.tiles; }
    u.pRad.value = A.textures[0]; u.pAlb.value = A.textures[1]; u.pNor.value = A.textures[2]; r.autoClear = false;
    const y0 = Math.floor(h * this.tile / this.k), y1 = Math.floor(h * (this.tile + 1) / this.k);
    B.scissorTest = true; B.scissor.set(0, y0, w, y1 - y0); r.setRenderTarget(B); this.trace.render(r); B.scissorTest = false;
    r.setRenderTarget(keep); r.autoClear = ac;
    const gl = r.getContext(); this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); this.sent = now;
    if (++this.tile < this.k) return false;
    this.tile = 0; this.n++; this.cur = 1 - this.cur; return true;
  }
  denoise() {
    const r = this.r, f = this.filt.material.uniforms, A = this.acc[this.cur], keep = r.getRenderTarget(), n = this.n, it = n < 24 ? 5 : n < 90 ? 4 : 3; let src = A.textures[0], d = 0;
    f.tAlb.value = A.textures[1]; f.tNor.value = A.textures[2];
    for (let i = 0; i < it; i++) { f.tRad.value = src; f.uStep.value = 1 << i; f.uFirst.value = +!i; f.uLast.value = +(i === it - 1); f.uSig.value = 6 + n * 1.2 * (i + 1); r.setRenderTarget(this.tmp[d]); this.filt.render(r); src = this.tmp[d].texture; d = 1 - d; }
    r.setRenderTarget(keep); const m = this.mix.uniforms; m.tPT.value = src; m.tRaw.value = A.textures[0]; m.uKeep.value = Math.min(.55, Math.max(0, (n - 60) / 290));
  }
}

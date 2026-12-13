import numpy as np, gzip, json, base64
from PIL import Image
S="/mnt/user-data/uploads/2. Blender/web_export/"
O="/home/claude/site6data/"
def yup(p): return np.stack([p[...,0],p[...,2],-p[...,1]],-1)
def b64gz(path,raw): open(path,"w").write(base64.b64encode(gzip.compress(raw,9)).decode())
t=np.load(S+"tube_topo_v2.npz")
tris=t['tris']; lv=t['lv']; uv=t['uv']; tmat=t['tmat']
P=yup(np.load(S+"tube_frames_v2.npy"))[::2]  # каждый второй кадр
F,N,_=P.shape
key=np.concatenate([lv[:,None].astype(np.float64), np.round(uv.astype(np.float64)*65536)],1)
uk,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.ravel()
rmap=uk[:,0].astype(np.uint32); ruv=(uk[:,1:]/65536).astype(np.float32)
tri_r=inv[tris].reshape(-1,3)[np.argsort(tmat,kind='stable')]; counts=np.bincount(tmat).tolist()
lo=P.reshape(-1,3).min(0); hi=P.reshape(-1,3).max(0)
q=np.round((P-lo)/(hi-lo)*65535-32768).astype(np.int32)
d=np.diff(q,axis=0,prepend=np.zeros((1,N,3),np.int32)).astype(np.int16).transpose(0,2,1).copy()
b64gz(O+"tube.b64.txt", rmap.tobytes()+ruv.tobytes()+tri_r.astype(np.uint32).tobytes()+d.tobytes())
meta={'tube':{'frames':F,'step':2,'srcFrames':170,'N':int(N),'R':int(len(rmap)),'T':int(len(tri_r)),'groups':counts,'lo':lo.tolist(),'hi':hi.tolist()}}
st=[]; sraw=b''
for name in ('tube_sim_cap','tube_nozzle'):
    z=np.load(S+name+"_v2.npz")
    co=z['co'].reshape(-1,3); mw=z['mw']; co=co@mw[:3,:3].T+mw[:3,3]
    cn=z['cn'].reshape(-1,3)@np.linalg.inv(mw[:3,:3]).T; cn/=np.linalg.norm(cn,axis=1,keepdims=True)+1e-12
    lvv=z['lv']; uvs=z['uv'].reshape(-1,2) if 'uv' in z else np.zeros((len(lvv),2),np.float32)
    k=np.concatenate([lvv[:,None].astype(np.int64), np.round(cn*127).astype(np.int64), np.round(uvs*65536).astype(np.int64)],1)
    uk2,first,inv2=np.unique(k,axis=0,return_index=True,return_inverse=True); inv2=inv2.ravel()
    pos=yup(co[uk2[:,0]]).astype(np.float32)
    nrm=yup(cn[first]).astype(np.float32)
    uvo=uvs[first].astype(np.float32)
    idx=inv2[z['tris']].astype(np.uint32)
    st.append({'name':name,'V':int(len(pos)),'I':int(len(idx))})
    sraw+=pos.tobytes()+nrm.tobytes()+uvo.tobytes()+idx.tobytes()
b64gz(O+"parts.b64.txt",sraw)
meta['parts']=st
json.dump(meta,open(O+"meta.json","w"))
print(meta)

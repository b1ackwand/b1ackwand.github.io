import numpy as np
from scipy.optimize import minimize
S2R=np.array([[0.6274,0.3293,0.0433],[0.0691,0.9195,0.0114],[0.0164,0.0880,0.8956]])
R2S=np.linalg.inv(S2R)
# glsl mat3(cols): matrices given as columns
Ins=np.array([[0.856627153315983,0.137318972929847,0.11189821299995],[0.0951212405381588,0.761241990602591,0.0767994186031903],[0.0482516061458583,0.101439036467562,0.811302368396859]]).T
Out=np.array([[1.1271005818144368,-0.1413297634984383,-0.14132976349843826],[-0.11060664309660323,1.157823702216272,-0.11060664309660294],[-0.016493938717834573,-0.016493938717834257,1.2519364065950405]]).T
def agx(c):
    c=S2R@c; c=Ins@c; c=np.log2(np.maximum(c,1e-10)); c=(c+12.47393)/(4.026069+12.47393); c=np.clip(c,0,1)
    x2=c*c;x4=x2*x2; c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+0.4298*x2+0.1191*c-0.00232
    c=Out@c; c=np.maximum(c,0)**2.2; c=R2S@c; return np.clip(c,0,1)
oetf=lambda v: np.where(v<=0.0031308,v*12.92,1.055*v**(1/2.4)-0.055)
tgt=np.array([20,22,23])/255
f=lambda x: np.sum((oetf(agx(np.exp(x)))-tgt)**2)
r=minimize(f,np.log([0.01,0.01,0.01]),method='Nelder-Mead',options={'xatol':1e-6,'fatol':1e-12,'maxiter':4000})
lin=np.exp(r.x); print(lin, oetf(agx(lin))*255)
s=oetf(np.clip(lin,0,1)); print('#'+''.join('%02x'%int(round(v*255)) for v in s))

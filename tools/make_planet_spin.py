# Builds the two textures behind the slowly turning planet (render.js / planet_spin.js) from planet_base.png:
# the surface with its baked sunlight taken out (albedo), and the fixed light it gets put back under (gain + offset
# per pixel, plus the cloud shade). The sun-lit and night halves stay put on screen; only the land turns.
# Run from the repo root: python3 tools/make_planet_spin.py  (needs numpy, scipy, pillow)
from PIL import Image; import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
im=np.asarray(Image.open('assets/planet_base.png')).astype(np.float32)/255
a0=im[...,:3]; al=im[...,3:]
N=1024;c=512;R=501
ys,xs=np.mgrid[0:N,0:N].astype(np.float32); X=xs+0.5-c; Y=ys+0.5-c; r=np.sqrt(X*X+Y*Y)/R
th=np.radians(230); lx,ly=np.cos(th),np.sin(th); nl=(X*lx+Y*ly)/R
m=r<0.985
ocean=np.clip((a0[...,2]-a0[...,0]-0.04)/0.12,0,1)
ocean=gaussian_filter(ocean,1.5)
GLc=np.array([0.70,0.69,0.62])
glw=np.exp(-((xs-366)**2+(ys-332)**2)/(2*35*35))
a=np.clip(a0-(glw*ocean)[...,None]*GLc,0,1)
NB,RB=24,14
bi=np.clip(((nl+1)/2*NB).astype(int),0,NB-1); ri=np.clip((r*RB).astype(int),0,RB-1)
lo=np.full((NB,RB,3),np.nan); hi=np.full((NB,RB,3),np.nan)
P0,P1=15,85
for i in range(NB):
  for j in range(RB):
    s=m&(bi==i)&(ri==j)
    if s.sum()>150: lo[i,j]=np.percentile(a[s],P0,axis=0); hi[i,j]=np.percentile(a[s],P1,axis=0)
ref=m&(nl>0.35)&(r<0.75)
rlo=np.percentile(a[ref],P0,axis=0); rhi=np.percentile(a[ref],P1,axis=0)
gain=(hi-lo)/(rhi-rlo); off=lo-gain*rlo
def fill(M):
  for k in range(3):
    for i in range(NB):
      row=M[i,:,k]; ok=~np.isnan(row)
      if ok.any(): M[i,:,k]=np.interp(np.arange(RB),np.where(ok)[0],row[ok])
    for j in range(RB):
      col=M[:,j,k]; ok=~np.isnan(col)
      if ok.any(): M[:,j,k]=np.interp(np.arange(NB),np.where(ok)[0],col[ok])
  return M
gain=fill(gain); off=fill(off)
fb=np.clip((nl+1)/2*NB-0.5,0,NB-1); fr=np.clip(r*RB-0.5,0,RB-1)
def samp(M):
  i0=np.floor(fb).astype(int); j0=np.floor(fr).astype(int); i1=np.minimum(i0+1,NB-1); j1=np.minimum(j0+1,RB-1)
  u=(fb-i0)[...,None]; v=(fr-j0)[...,None]
  return (M[i0,j0]*(1-u)*(1-v)+M[i1,j0]*u*(1-v)+M[i0,j1]*(1-u)*v+M[i1,j1]*u*v)
G=np.stack([gaussian_filter(samp(gain)[...,k],8) for k in range(3)],-1)
O=np.stack([gaussian_filter(samp(off)[...,k],8) for k in range(3)],-1)
G=np.clip(G,0.04,1.5)
Af=(a-O)/G
# palette from the reliable lit side: luminance -> median colour
conf=np.clip((G.mean(-1)-0.18)/0.45,0,1)
lum=Af.mean(-1)
good=m&(conf>0.95)
PB=64; lb=np.clip((lum*PB/1.3).astype(int),0,PB-1)
pal=np.full((PB,3),np.nan)
for i in range(PB):
  s=good&(lb==i)
  if s.sum()>30: pal[i]=np.median(Af[s],axis=0)
for k in range(3):
  ok=~np.isnan(pal[:,k]); pal[:,k]=np.interp(np.arange(PB),np.where(ok)[0],pal[ok,k])
# dark side: denoised luminance, clamped into the lit side's range, coloured by the palette
lumd=gaussian_filter(lum,1.2)
lq=np.percentile(lum[good],[1,99.5]); lumd=np.clip(lumd,lq[0],lq[1])
pf=np.clip(lumd*PB/1.3-0.5,0,PB-1); p0=np.floor(pf).astype(int); p1=np.minimum(p0+1,PB-1); u=(pf-p0)[...,None]
Apal=pal[p0]*(1-u)+pal[p1]*u
# keep a little of the real chroma where it's half-reliable
A=Apal*(1-conf[...,None])+Af*conf[...,None]
A=np.clip(A,0,1.3)

print('G',G[m].min(),G[m].max(),'O',O[m].min(),O[m].max(),'A',A[m].max())

# ---- export: albedo (A/1.3, edge-extended past the disc so filtering never pulls in black) ----
rr=np.clip(r,0,0.975)/np.maximum(r,1e-6)
ex=np.where(r>0.975, X*rr+c-0.5, xs); ey=np.where(r>0.975, Y*rr+c-0.5, ys)
Ae=np.stack([map_coordinates(A[...,k],[ey,ex],order=1,mode='nearest') for k in range(3)],-1)
Image.fromarray((np.clip(Ae/1.3,0,1)*255+0.5).astype(np.uint8)).save('assets/planet_albedo.jpg',quality=92,subsampling=0)
# ---- light maps, 256 px each: gain/1.3 | (offset+0.3)/1.2 | cloud shade ----
cl=np.asarray(Image.open('assets/planet_clouds.png')).astype(np.float32)/255
cL,cA=cl[...,0],cl[...,1]
# cloud shade as a smooth function of sun angle and radius (median lit-cloud brightness per bin), like the land's light
cs=np.full((NB,RB),np.nan)
for i in range(NB):
  for j in range(RB):
    s_=m&(bi==i)&(ri==j)&(cA>0.6)
    if s_.sum()>60: cs[i,j]=np.median(cL[s_])
cs=fill(cs[...,None].repeat(3,-1))[...,0]
Cs=gaussian_filter(samp(cs[...,None])[...,0],8)
def small(M): return np.asarray(Image.fromarray(M.astype(np.float32)).resize((256,256),Image.BILINEAR))
def edge(M):  # radial edge-extend like the albedo
  return map_coordinates(M,[ey,ex],order=1,mode='nearest')
Gs=np.stack([small(edge(G[...,k])/1.3) for k in range(3)],-1)
Os=np.stack([small((edge(O[...,k])+0.3)/1.2) for k in range(3)],-1)
Cs3=np.repeat(small(edge(Cs))[...,None],3,-1)
maps=np.concatenate([Gs,Os,Cs3],1)
Image.fromarray((np.clip(maps,0,1)*255+0.5).astype(np.uint8)).save('assets/planet_maps.png',optimize=True)
print('wrote assets/planet_albedo.jpg, assets/planet_maps.png')

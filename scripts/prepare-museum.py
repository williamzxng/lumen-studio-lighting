"""Prepare SMK's full KAS2232 STL. Coordinates are in studio metres, Y up.
Run with Python, NumPy and SciPy. No Blender scene or network access is required.
"""
import sys
from pathlib import Path
import numpy as np
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree

if len(sys.argv) not in (3,4):
    raise SystemExit("Usage: prepare-museum.py KAS2232.stl output-directory [edge-length-mm]")
field = Path(sys.argv[2])
field.mkdir(exist_ok=True, parents=True)
stl = np.fromfile(sys.argv[1], dtype=[('n','<3f4'),('p','<9f4'),('att','<u2')], offset=84)
if len(stl)!=1083370: raise ValueError("Expected the full 1,083,370 face SMK KAS2232 scan")
points,index = np.unique(stl['p'].reshape(-1,3),axis=0,return_inverse=True)
tri = index.reshape(-1,3)
if len(points)!=541681: raise ValueError("Unexpected vertex or weld count")
# This print version of the 137 cm plaster cast was scaled to 200 mm.
# Centre the footprint, not the widest part of the head. Match the existing
# camera and the exhibition scale of the proxy and the studio stand-in.
v=points[:,[0,2,1]].astype(float)*np.array([1,1,-1])
v-=np.array([(v[:,0].max()+v[:,0].min())/2,v[:,1].min(),(v[:,2].max()+v[:,2].min())/2])
v=v*(1.3715*.49/200.)+np.array([-.0798,1.04,.0126])

def unit(values):
    return values/np.maximum(1.e-12,np.linalg.norm(values,axis=1,keepdims=True))

def dot(a,b): return np.einsum('ij,ij->i',a,b)

def normals(v,t):
    # Angle-weighted normals resist long thin triangles around the pedestal.
    p,q,r=v[t[:,0]],v[t[:,1]],v[t[:,2]]
    normal=unit(np.cross(q-p,r-p))
    result=np.zeros_like(v)
    for k in range(3):
        weights=np.arccos(dot(unit(q-p),unit(r-p)).clip(-1,1))
        for j in range(3):
            result[:,j]+=np.bincount(t[:,k],normal[:,j]*weights,minlength=len(v))
        p,q,r=q,r,p
    return unit(result)

def neighbourhood(v,t):
    a,b=t.ravel(), t[:,[1,2,0]].ravel()
    inv=1./np.maximum(.0004,np.linalg.norm(v[a]-v[b],axis=1))
    return csr_matrix((inv/np.maximum(1.e-12,np.bincount(a,inv,minlength=len(v))[a]),(a,b)),shape=(len(v),len(v)))

def diffuse(W,attr,steps):
    for i in range(steps):attr=.45*attr+.55*(W@attr)
    return attr

def ease(x):
    t = np.clip(x, 0., 1.)
    return t*t*(3.-2.*t)

def soften_cast_join(v, N):
    # KAS2232 has a shallow, nearly horizontal registration line through the
    # cheeks. Fit a local quadric to the measured points on either side.
    # All selection is in object space, independent of pose and illumination.
    x,y,z = v.T
    join = 1.426 - .008*x
    mask = ease((.006-abs(y-join))/.003)*ease((z-.084)/.036)
    # Leave creases, the nostrils and the profile alone.
    mask *= ease((.53-abs(N[:,1]))/.24)*ease((N[:,2]-.24)/.26)
    idx = np.flatnonzero(mask>0.)
    tree = cKDTree(v)
    shift = np.zeros(len(v))
    for i, near in zip(idx, tree.query_ball_point(v[idx], .0068)):
        if len(near)<22:continue
        delta = (v[near]-v[i])*1000. # fit in millimetres
        tangent = np.cross(N[i], [0.,1.,0.])
        tangent /= np.linalg.norm(tangent)
        u = delta@tangent
        w = delta@np.cross(N[i], tangent)
        h = delta@N[i]
        # Across a sharp change of orientation a quadratic fit is unreliable.
        angle = ease((N[near]@N[i]-.89)/.09)
        confidence = ease((angle.mean()-.62)/.31)
        if confidence==0.:continue
        kernel = angle*np.exp(-.5*((u/2.)**2+(w/2.9)**2))
        A = np.column_stack([np.ones_like(u),u,w,u*u,u*w,w*w])
        weights = kernel
        for _ in range(2):
            q = np.linalg.lstsq(A*weights[:,None],h*weights,rcond=None)[0]
            residual = A@q-h
            weights = kernel/(1.+(residual/.092)**2)
        # Do not fill pits or cut down high features. This only relaxes a
        # fraction of a tenth of a millimetre on the otherwise smooth cast.
        guard = ease((.20-abs(q[0]))/.095)
        shift[i] = .00009*np.tanh(q[0]/.09)*confidence*guard*mask[i]
    print('Casting join:',np.count_nonzero(shift),'points, max microns',
          round(np.max(abs(shift))*1.e6,2),flush=True)
    return v+N*shift[:,None]

v=soften_cast_join(v,normals(v,tri))
N=normals(v,tri)
W=neighbourhood(v,tri)
near=diffuse(W,v,1)
medium=diffuse(W,near,5)
broad=diffuse(W,medium,33)
fade=np.clip((v[:,1]-1.062)/.12,0.,1.)
# Keep the measured surface and gently recover the signed curvature of
# ridges. Use a bounded displacement so even sharp folds move < 0.38 mm.
fine=np.tanh(dot(near-medium,N)*3500)*fade
coarse=np.tanh(dot(medium-broad,N)*710)*fade
features=np.column_stack([fine,coarse])
offset=.00015*fine+.00023*coarse
noise=np.clip(dot(near-v,N)*.10,-.00004,.00004)*fade
v+=(offset+noise)[:,None]*N
N=normals(v,tri)
del near,medium,broad,W

def split(v,tri,N,features,limit):
    # Split all uses of each long edge together, avoiding cracks and also
    # avoiding a dense cloud of tiny triangles where the cast is already fine.
    a,b=tri.ravel(),tri[:,[1,2,0]].ravel()
    edge=v[a]-v[b]
    sel=dot(edge,edge)>(limit*limit)
    if not sel.any():return v,tri,N,features
    a,b=a[sel],b[sel]
    encoded=np.minimum(a,b)*len(v)+np.maximum(a,b)
    keys,inv=np.unique(encoded,return_inverse=True)
    mid=np.full(tri.size,-1,dtype='i8')
    mid[sel]=inv+len(v)
    mid=mid.reshape(-1,3)
    a,b=keys//len(v),keys%len(v)
    # Cubic Hermite midpoint projected onto both tangent planes. The limit
    # preserves measured edges even on the very large triangles of the base.
    d=v[b]-v[a]
    correction=.125*(N[b]*dot(d,N[b])[:,None]-N[a]*dot(d,N[a])[:,None])
    correction*=np.minimum(1.,.00018/np.maximum(1.e-10,np.linalg.norm(correction,axis=1)))[:,None]
    added=.5*(v[a]+v[b])+correction
    added[:,1]=np.maximum(1.04,added[:,1])
    v=np.vstack([v,added])
    N=np.vstack([N,unit(N[a]+N[b])])
    features=np.vstack([features,.5*(features[a]+features[b])])
    count=(mid>=0).sum(axis=1)
    output=[tri[count==0]]
    def face(a,b,c): output.append(np.column_stack([a,b,c]))
    for i in range(3):
        j,k=(i+1)%3,(i+2)%3
        mask=(count==1)&(mid[:,i]>=0)
        a,b,c,m=tri[mask,i],tri[mask,j],tri[mask,k],mid[mask,i]
        face(a,m,c);face(m,b,c)
        mask=(count==2)&(mid[:,k]<0)
        a,b,c=tri[mask,i],tri[mask,j],tri[mask,k]
        m,n=mid[mask,i],mid[mask,j]
        face(m,b,n)
        first=np.linalg.norm(v[a]-v[n],axis=1)<np.linalg.norm(v[c]-v[m],axis=1)
        face(a[first],m[first],n[first]);face(a[first],n[first],c[first])
        face(a[~first],m[~first],c[~first]);face(c[~first],m[~first],n[~first])
        mask=count==3
        face(tri[mask,i],mid[mask,i],mid[mask,k])
    output.append(mid[count==3])
    return v,np.vstack(output),N,features

limit=(float(sys.argv[3]) if len(sys.argv)>3 else 2.04)*.001
for step in range(10):
    before=len(v)
    v,tri,N,features=split(v,tri,N,features,limit)
    print(step,len(v),len(tri),flush=True)
    if len(v)==before:break
if len(tri)!=2*len(v)+8:raise ValueError('Topology error')
# A smoothed normal field and the measured geometric normal both contribute.
W=neighbourhood(v,tri)
N=unit(.75*N+.25*normals(v,tri))
N=unit(N+.18*(N-diffuse(W,N,6)))
with open(field/'museum.bin','wb') as output:
    np.array([len(v),tri.size],dtype='<u4').tofile(output)
    v.astype('<f4').tofile(output)
    tri.astype('<u4').tofile(output)
    N.astype('<f4').tofile(output)
    features.astype('<f4').tofile(output)
print('Wrote',len(v),'vertices',len(tri),'faces at',limit,'maximum edge length', v.min(0),v.max(0))

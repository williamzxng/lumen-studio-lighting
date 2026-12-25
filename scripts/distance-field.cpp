// Bake the fixed sculpture to an isotropic, trilinearly sampleable distance volume.
// Exact point-to-triangle distances in the narrow band, fast sweeping farther out.
// Signed by three independent parity scans to tolerate small gaps in the cast.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <fstream>
#include <vector>
using namespace std;

struct V {
  float x,y,z;
  V operator+(V b) const { return {x+b.x,y+b.y,z+b.z}; }
  V operator-(V b) const { return {x-b.x,y-b.y,z-b.z}; }
  V operator*(float s) const { return {x*s,y*s,z*s}; }
  float at(int i) const { return i==0 ? x : i==1 ? y : z; }
};
static inline float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline float norm2(V a){return dot(a,a);}
static inline float segment(V q,V edge) {
  return norm2(q-edge*clamp(dot(q,edge)/max(1e-16f,norm2(edge)),0.f,1.f));
}
static inline float dist2(V p,V a,V b,V c) {
  V q=p-a,u=b-a,v=c-a;
  float uu=norm2(u),vv=norm2(v),uv=dot(u,v),qu=dot(q,u),qv=dot(q,v);
  float det=uu*vv-uv*uv;
  float s=qu*vv-qv*uv,t=qv*uu-qu*uv;
  if(det>1e-10f && s>=0 && t>=0 && s+t<=det)
    return max(0.f, norm2(q) - (qu*s+qv*t)/det);
  return min({segment(q,u),segment(q,v),segment(p-b,c-b)});
}
constexpr int W=320,H=456,D=320;
constexpr int size3=W*H*D;
constexpr float pitch=.0016f;
constexpr V origin={-.336f,1.008f,-.24f};
constexpr int dims[]={W,H,D}, stride[]={1,W,W*H};
vector<uint8_t> hits(size3,0);
vector<float> dist(size3,1000.f);

void crossings(V a,V b,V c,int axis) {
  int u=(axis+1)%3,v=(axis+2)%3;
  double bu=b.at(u)-a.at(u),bv=b.at(v)-a.at(v),cu=c.at(u)-a.at(u),cv=c.at(v)-a.at(v);
  double den=bu*cv-bv*cu;
  if(abs(den)<1.e-10)return;
  int left=ceil(min({a.at(u),b.at(u),c.at(u)})),right=floor(max({a.at(u),b.at(u),c.at(u)}));
  int top=ceil(min({a.at(v),b.at(v),c.at(v)})),bottom=floor(max({a.at(v),b.at(v),c.at(v)}));
  for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++){
    double pu=x-a.at(u),pv=y-a.at(v);
    double s=(pu*cv-pv*cu)/den,t=(pv*bu-pu*bv)/den;
    if(s<0 || t<0 || s+t>1)continue;
    int k=ceil(a.at(axis)+s*(b.at(axis)-a.at(axis))+t*(c.at(axis)-a.at(axis)));
    hits[k*stride[axis]+x*stride[u]+y*stride[v]]^=1<<axis;
  }
}
void seed(V a,V b,V c) {
  int lo[3],hi[3];
  for(int t=0;t<3;t++){
    lo[t]=ceil(min({a.at(t),b.at(t),c.at(t)})-1.65f);
    hi[t]=floor(max({a.at(t),b.at(t),c.at(t)})+1.65f);
    crossings(a,b,c,t);
  }
  for(int z=lo[2];z<=hi[2];z++)for(int y=lo[1];y<=hi[1];y++)for(int x=lo[0];x<=hi[0];x++){
    float &d=dist[x+W*(y+H*z)];
    d=min(d,dist2({float(x),float(y),float(z)},a,b,c));
  }
}
// Quadratic upwind solution of |grad d|=1 with up to three neighbours.
inline float eikonal(float a,float b,float c) {
  if(a>b)swap(a,b);
  if(b>c)swap(b,c);
  if(a>b)swap(a,b);
  if(b-a>=1)return a+1;
  float d=.5f*(a+b+sqrtf(2-(a-b)*(a-b)));
  if(c>=d)return d;
  return (a+b+c+sqrtf(max(0.f,3-(a-b)*(a-b)-(b-c)*(b-c)-(c-a)*(c-a))))/3;
}
void sweep(int dir) {
  const int ix=(dir&1)?-1:1,iy=(dir&2)?-1:1,iz=(dir&4)?-1:1;
  for(int z=iz>0?0:D-1;z>=0&&z<D;z+=iz)for(int y=iy>0?0:H-1;y>=0&&y<H;y+=iy)
  for(int x=ix>0?0:W-1;x>=0&&x<W;x+=ix) {
    const int j=x+W*(y+H*z);
    if(dist[j]<=1.6f)continue;
    float a=min(x?dist[j-1]:100.f,x<W-1?dist[j+1]:100.f);
    float b=min(y?dist[j-W]:100.f,y<H-1?dist[j+W]:100.f);
    float c=min(z?dist[j-W*H]:100.f,z<D-1?dist[j+W*H]:100.f);
    float near=min({a,b,c});
    if(near>58 || dist[j]<=near+.57f)continue;
    dist[j]=min(dist[j],eikonal(a,b,c));
  }
}
int main(int argc,char**argv) {
  if(argc!=3)return 1;
  ifstream in(argv[1],ios::binary);
  uint32_t count=0,N=0;
  in.read((char*)&count,4);
  in.read((char*)&N,4);
  if(!in||count>2000000||N>8000000||!N||N%3)return 2;
  vector<V> vertices(count);
  vector<uint32_t> indices(N);
  in.read((char*)vertices.data(),count*sizeof(V));
  in.read((char*)indices.data(),N*4);
  if(!in||*max_element(indices.begin(),indices.end())>=count)return 3;
  for(auto &p:vertices){
    p=(p-origin)*(1/pitch)-V{.5f,.5f,.5f};
    for(int t=0;t<3;t++)if(!(p.at(t)>2 && p.at(t)<dims[t]-3))return 4;
  }
  for(unsigned i=0;i<N;i+=3)seed(vertices[indices[i]],vertices[indices[i+1]],vertices[indices[i+2]]);
  for(int axis=0;axis<3;axis++){
    const int u=(axis+1)%3,v=(axis+2)%3;
    for(int y=0;y<dims[v];y++)for(int x=0;x<dims[u];x++){
      int mask=0;
      for(int k=0,j=x*stride[u]+y*stride[v];k<dims[axis];k++,j+=stride[axis]){
        mask^=hits[j]&(1<<axis);
        hits[j]=(hits[j]&~(1<<axis))|mask;
      }
    }
  }
  for(float &d:dist)d=d<2.72f?sqrtf(d):100.f;
  for(int pass=0;pass<8;pass++)sweep(pass);
  // Log magnitudes preserve sub-voxel precision at the surface. Delta
  // coding makes coherent runs of distance values much easier to gzip.
  vector<uint8_t> bytes(size3);
  int prev=0, insideCount=0, conflicts=0;
  for(int i=0;i<size3;i++){
    int votes=__builtin_popcount(hits[i]);
    if(votes==1||votes==2)conflicts++;
    bool inside=votes>=2;
    insideCount+=inside;
    int level=min(127,int(roundf(31.75f*log2f(1+dist[i]*pitch/.006f))));
    int current=128+(inside?-level:level);
    bytes[i]=uint8_t(current-prev);
    prev=current;
  }
  printf("Grid %d x %d x %d, interior %d, inconsistent parity %d\n",W,H,D,insideCount,conflicts);
  ofstream out(argv[2],ios::binary);
  out.write((char*)bytes.data(),bytes.size());
  return out.good()?0:5;
}

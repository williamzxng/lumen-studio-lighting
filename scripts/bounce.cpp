// Directional diffuse interreflection for the fixed sculpture.
// Bake cosine-weighted visibility over exact triangles and project secondary
// illumination onto spherical harmonics up to order two. Direct shadows,
// lamps, tint, exposure and specular highlights remain live in the browser.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <fstream>
#include <thread>
#include <vector>

using namespace std;
struct V {
    float x,y,z;
    V operator+(V b) const {return {x+b.x,y+b.y,z+b.z};}
    V operator-(V b) const {return {x-b.x,y-b.y,z-b.z};}
    V operator*(float s) const {return {s*x,s*y,s*z};}
    float operator[](int i) const {return i==0?x:i==1?y:z;}
};
// The quadratic form is traceless. The last diagonal is -(xx+yy).
struct Moment {
    V direction;
    float mean;
    float xx, yy;
    V mixed;
    Moment operator+(Moment b) const {
        return {direction+b.direction,mean+b.mean,xx+b.xx,yy+b.yy,mixed+b.mixed};
    }
    Moment operator*(float a) const {
        return {direction*a,mean*a,xx*a,yy*a,mixed*a};
    }
};
// Projection of a clamped cosine. For direction w, the second-order
// contribution is 5/8 * (3*dot(d,w)^2 - 1), by the addition theorem.
inline Moment project(V d) {
    return {d*.75f,.25f,.625f*(3*d.x*d.x-1),.625f*(3*d.y*d.y-1),
            V{d.x*d.y,d.x*d.z,d.y*d.z}*1.875f};
}
V vmin(V a,V b){return {min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
V vmax(V a,V b){return {max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};}
float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V cross(V a,V b){return {a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x};}
V unit(V a){return a*(1.f/sqrtf(max(1.e-18f,dot(a,a))));}
struct Box {
    V lo={1.e6f,1.e6f,1.e6f},hi={-1.e6f,-1.e6f,-1.e6f};
    void extend(V p){lo=vmin(lo,p);hi=vmax(hi,p);}
};
struct Ray {V o,d,r;};
struct Triangle {V a,u,v;uint32_t id;};
struct Node {
    Box box;
    uint32_t start=0,count=0;
};
struct Face {uint32_t x,y,z;};
vector<V> vertex,normal;
vector<Face> face;
vector<Node> nodes;
vector<Triangle> triangles;
vector<uint32_t> order;
vector<V> centres;

void makeTree(size_t index,uint32_t lo,uint32_t hi){
    Node node;
    Box bound;
    for(uint32_t i=lo;i<hi;++i){
        const Face &f=face[order[i]];
        node.box.extend(vertex[f.x]);node.box.extend(vertex[f.y]);node.box.extend(vertex[f.z]);
        bound.extend(centres[order[i]]);
    }
    if(hi-lo<=6){
        node.start=triangles.size();
        node.count=hi-lo;
        for(uint32_t i=lo;i<hi;++i){
            Face f=face[order[i]];
            V a=vertex[f.x];
            triangles.push_back({a,vertex[f.y]-a,vertex[f.z]-a,order[i]});
        }
    }else{
        V extent=bound.hi-bound.lo;
        int axis=extent.y>extent.x?1:0;
        if(extent.z>extent[axis])axis=2;
        uint32_t mid=(lo+hi)/2;
        nth_element(order.begin()+lo,order.begin()+mid,order.begin()+hi,
             [=](int a,int b){return centres[a][axis]<centres[b][axis];});
        node.start=nodes.size();
        nodes.resize(nodes.size()+2);
        makeTree(node.start,lo,mid);makeTree(node.start+1,mid,hi);
    }
    nodes[index]=node;
}
inline float enter(const Ray &ray,const Box &box,float limit){
    V u=box.lo-ray.o, v=box.hi-ray.o;
    V a{u.x*ray.r.x,u.y*ray.r.y,u.z*ray.r.z},b{v.x*ray.r.x,v.y*ray.r.y,v.z*ray.r.z};
    V lo=vmin(a,b),hi=vmax(a,b);
    float nearT=max(0.f,max(lo.x,max(lo.y,lo.z)));
    float farT=min(limit,min(hi.x,min(hi.y,hi.z)));
    return nearT<=farT?nearT:2.f;
}
inline uint32_t trace(V origin,V dir){
    Ray ray{origin,dir,{1.f/dir.x,1.f/dir.y,1.f/dir.z}};
    uint32_t best=UINT32_MAX;
    float dist=1.f;
    unsigned stack[48]={0},depth=1;
    while(depth){
        const Node &node=nodes[stack[--depth]];
        if(node.count){
            for(unsigned k=node.start;k<node.start+node.count;++k){
                const Triangle &t=triangles[k];
                V h=cross(ray.d,t.v),q=ray.o-t.a;
                float det=dot(t.u,h);
                if(det<1e-14f)continue;
                float u=dot(q,h);
                if(u<0.f||u>det)continue;
                V w=cross(q,t.u);
                float v=dot(ray.d,w);
                if(v<0.f||u+v>det)continue;
                float hit=dot(w,t.v)/det;
                if(hit>1.e-5f&&hit<dist){
                    dist=hit;
                    Face f=face[t.id];
                    best=(det-u-v)>max(u,v)?f.x:u>v?f.y:f.z;
                }
            }
        }else{
            unsigned left=node.start,right=left+1;
            float a=enter(ray,nodes[left].box,dist),b=enter(ray,nodes[right].box,dist);
            if(a<b){
                if(b<dist)stack[depth++]=right;
                if(a<dist)stack[depth++]=left;
            }else{
                if(a<dist)stack[depth++]=left;
                if(b<dist)stack[depth++]=right;
            }
        }
    }
    return best;
}
template <typename Fn> void each(unsigned count, Fn func) {
    atomic<unsigned> next(0);
    vector<thread> pool;
    for(unsigned id=0;id<min(8u,max(1u,thread::hardware_concurrency()));++id){
        pool.emplace_back([&]{
            for(;;){
                unsigned start=next.fetch_add(128);
                if(start>=count)return;
                for(unsigned i=start;i<min(count,start+128);++i)func(i);
            }
        });
    }
    for(auto &w:pool)w.join();
}

int main(int argc,char **argv){
    if(argc<3)return 1;
    unsigned n=0,m=0;
    ifstream input(argv[1],ios::binary);
    input.read((char*)&n,4);input.read((char*)&m,4);
    if(!input||!n||n>2000000||!m||m>8000000||m%3)return 2;
    m/=3;
    vertex.resize(n);normal.resize(n);face.resize(m);
    input.read((char*)vertex.data(),sizeof(V)*n);
    input.read((char*)face.data(),sizeof(Face)*m);
    input.read((char*)normal.data(),sizeof(V)*n);
    if(!input)return 3;
    centres.resize(m);order.resize(m);
    for(unsigned i=0;i<m;++i){
        const Face f=face[i];
        if(max(f.x,max(f.y,f.z))>=n)return 4;
        centres[i]=(vertex[f.x]+vertex[f.y]+vertex[f.z])*(1.f/3.f);
        order[i]=i;
    }
    nodes.reserve(m);nodes.resize(1);triangles.reserve(m);
    makeTree(0,0,m);
    unsigned samples=argc>3?clamp(atoi(argv[3]),1,512):512;
    printf("%d points, %d triangles, %zu nodes, %d paths per point\n",n,m,nodes.size(),samples);
    fflush(stdout);
    vector<uint32_t> hits(size_t(n)*samples);
    vector<Moment> direct(n),first(n),second(n);
    vector<V> samplesDir;
    for(unsigned j=0;j<samples;j++){
        float u=(j+.5f)/samples, phi=2.39996323f*j;
        samplesDir.push_back({sqrtf(u)*cosf(phi),sqrtf(u)*sinf(phi),sqrtf(1.f-u)});
    }
    atomic<unsigned> progress(0);
    each(n,[&](unsigned i){
        V N=normal[i],axis=abs(N.y)<.92f?V{0,1,0}:V{1,0,0};
        V X=unit(cross(N,axis)),Y=cross(N,X);
        float phi=6.2831853f*((i*2654435761u)/4294967296.f);
        V U=X*cosf(phi)+Y*sinf(phi),W=cross(N,U);
        Moment open{};
        for(unsigned j=0;j<samples;j++){
            V s=samplesDir[j],d=U*s.x+W*s.y+N*s.z;
            uint32_t k=trace(vertex[i]+N*.00022f,d);
            hits[i*samples+j]=k;
            // Cosine-weighted directions cancel the Lambert cosine. The
            // spherical mean of a fully visible unit Lambert lobe is 1/4.
            if(k==UINT32_MAX)open=open+project(d);
        }
        direct[i]=open*(1.f/samples);
        if((i&4095)==0 && (progress.fetch_add(1)%32==0)){
            printf("sampled %u of %u vertices\n",i,n);fflush(stdout);
        }
    });
    auto reflect=[&](const vector<Moment>&src, vector<Moment>&dst){
        each(n,[&](unsigned i){
            Moment total{};
            for(unsigned j=0;j<samples;j++){
                unsigned hit=hits[i*samples+j];
                if(hit!=UINT32_MAX)total=total+src[hit];
            }
            dst[i]=total*(.65f/samples);
        });
    };
    reflect(direct,first);reflect(first,second);
    ofstream out(argv[2],ios::binary);
    for(unsigned i=0;i<n;i++){
        float ao=4.f*direct[i].mean;
        Moment irradiance=first[i]+second[i];
        out.write((char*)&ao,4);out.write((char*)&irradiance,sizeof(Moment));
    }
    printf("Baked occlusion and two diffuse reflections.\n");
    return out.good()?0:5;
}

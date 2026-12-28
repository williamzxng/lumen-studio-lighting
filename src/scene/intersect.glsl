uniform BVH tree;

// Keep the original David bounds. The fitted GLB spans at most 61 cm
// vertically and 53 cm across, before the user's uniform scale.
bool missesSubject(vec3 start,vec3 dir,float limit,float davidRadiusSq){
  vec3 centre=modelCentre;
  float radiusSq=(customSubject?.164:davidRadiusSq)*modelScale*modelScale;
  vec3 m=start-centre;
  vec3 closest=m+dir*clamp(-dot(m,dir),0.,limit);
  return dot(closest,closest)>radiusSq;
}
// Only secondary rays use this proxy. The visible surface uses the carved
// mesh. Share the quadratic between the foot, shaft and overhanging cap.
void turnedSection(vec3 p,vec3 d,vec3 abc,vec2 slab,float radius,inout float hit,inout vec3 normal){
  float disc=abc.y*abc.y-abc.x*(abc.z-radius*radius);
  if(disc<=0.)return;
  float halfSpan=sqrt(disc)/abc.x;
  float mid=-abc.y/abc.x;
  float invY=(d.y<0.?-1.:1.)/max(abs(d.y),1.e-7);
  vec2 heights=(slab-p.y)*invY;
  float enter=min(heights.x,heights.y);
  float t=max(enter,mid-halfSpan);
  float farT=min(max(heights.x,heights.y),mid+halfSpan);
  if(t<=.0001||t>=hit||t>=farT)return;
  hit=t;
  normal=t==enter?vec3(0.,-sign(d.y),0.):normalize(vec3(p.x+t*d.x,0.,p.z+t*d.z));
}
float plinth(vec3 p,vec3 d,out vec3 normal){
  normal=vec3(0.,1.,0.);
  if(!hasPodium)return 100.;
  // Transform the unnormalised ray so the hit parameter remains in studio units.
  p/=podiumScale.xyx;
  d/=podiumScale.xyx;
  if(p.y>=1.04&&d.y>=0.)return 100.;
  float a=max(1.e-12,dot(d.xz,d.xz)), b=dot(p.xz,d.xz), c=dot(p.xz,p.xz);
  // At the scan's seat the normal bias can push the ray origin just
  // inside the stone. A downward ray there is already blocked. Treat
  // it as a cap hit before the positive-entry test rejects it.
  float seat=plinthRadius-.007;
  if(d.y<0. && p.y>=1.039 && p.y<=1.0401 && c<seat*seat)return .0001;
  float outer=c-plinthRadius*plinthRadius;
  if(outer>0.&&(b>=0.||b*b<a*outer))return 100.;
  vec3 abc=vec3(a,b,c);
  float hit=100.;
  float cap=1.04-.055*podiumTrim, foot=.073*podiumTrim;
  turnedSection(p,d,abc,vec2(cap,1.04),plinthRadius,hit,normal);
  if(p.y>=1.04&&hit<100.)return hit;
  turnedSection(p,d,abc,vec2(foot,cap),.162,hit,normal);
  turnedSection(p,d,abc,vec2(0.,foot),plinthRadius,hit,normal);
  return hit;
}

// The seamless surround is the inside of a box with a 70 cm fillet.
// Test the flat planes first. Only rays entering a rounded corner need
// subdivision. This is used for diffuse bounces on export.
uniform vec3 paperExtension;
vec3 paperOffset(vec3 p){
  float core=2.55*paperSpread-.7;
  vec2 lo=vec2(-core)+min(paperExtension.xz,vec2(0.));
  vec2 hi=vec2(core)+max(paperExtension.xz,vec2(0.));
  vec2 offset=p.xz-clamp(p.xz,lo,hi);
  return vec3(offset.x,min(p.y-.7,0.),offset.y);
}
float sweepHit(vec3 p,vec3 d,out vec3 n){
  p=inverseSet*p;
  d=inverseSet*d;
  float wall=2.55*paperSpread;
  vec3 lo=vec3(-wall,0.,-wall)+min(paperExtension,vec3(0.));
  vec3 hi=vec3(wall,7.,wall)+max(paperExtension,vec3(0.));
  vec3 plane=mix(lo,hi,step(vec3(0.),d));
  vec3 t=abs(plane-p)/max(abs(d),vec3(.000001));
  float limit=min(t.x,min(t.y,t.z));
  vec3 v=paperOffset(p+limit*d);
  if(dot(v,v)>.49001){
    float lo=0.;
    for(int i=0;i<12;i++){
      float mid=(lo+limit)*.5;
      vec3 q=paperOffset(p+mid*d);
      if(dot(q,q)<.49)lo=mid;
      else limit=mid;
    }
    v=paperOffset(p+limit*d);
  } else if(limit==t.y&&d.y>0.)return 100.;
  n=-transpose(inverseSet)*normalize(v);
  return limit;
}
float castRay(vec3 p,vec3 d,out vec3 n){
  uvec4 idx=uvec4(0u);vec3 bary=vec3(0),norm=vec3(0);
  float side=0.,distanceToSurface=100.;
  // Query the original BVH in object space. Distances return to world metres.
  vec3 origin=modelPoint(p);
  bool hit=bvhIntersectFirstHit(tree,origin,inverseTurn*d,idx,norm,bary,side,distanceToSurface);
  n=transpose(inverseTurn)*norm;
  return hit?distanceToSurface*modelScale:100.;
}
vec3 hemisphere(vec3 normal,vec2 uv){
  vec3 axis=abs(normal.y)<.98?vec3(0.,1.,0.):vec3(1.,0.,0.);
  vec3 tx=normalize(cross(normal,axis));
  float phi=6.2831853*uv.y;
  return sqrt(uv.x)*(cos(phi)*tx+sin(phi)*cross(normal,tx))+sqrt(1.-uv.x)*normal;
}


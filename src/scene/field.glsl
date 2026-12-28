// Deterministic finite-source shadows in the sculpture's local coordinates.
// Voxel centres and the log transfer curve match scripts/distance-field.cpp.
precision highp sampler3D;
uniform sampler3D volume;
#ifdef IMPORT_FIELD
uniform vec3 volumeMin,extent;
#else
const vec3 volumeMin=vec3(-.336,1.008,-.24);
const vec3 extent=vec3(320.,456.,320.)*.0016;
#endif

float distanceToCast(vec3 q) {
  vec3 offset=q-volumeMin;
  float encoded=textureLod(volume,offset/extent,0.).x*255.-128.;
  float d=sign(encoded)*.006*(exp2(abs(encoded)/31.75)-1.);
  // Continue out to the footprint of the entire cone. At a grazing
  // angle, clipping just its centre ray cuts hard planes into the paper.
  vec3 outside=offset-clamp(offset,vec3(0.),extent);
  return sign(encoded)*sqrt(d*d+dot(outside,outside));
}
float softCone(vec3 start,vec3 direction,float endT,float slope) {
  // Clip the ray segment to the occupied volume. A sweep pixel can be
  // several metres from David, whereas a point on the face starts inside.
  vec3 inv=mix(vec3(-1.),vec3(1.),step(vec3(0.),direction))/max(abs(direction),vec3(1.e-7));
  vec3 a=(volumeMin-.095-start)*inv;
  vec3 b=(volumeMin+extent+.095-start)*inv;
  vec3 nearT=min(a,b),farT=max(a,b);
  float t=max(.0018,max(nearT.x,max(nearT.y,nearT.z)));
  float limit=min(endT,min(farT.x,min(farT.y,farT.z)));
  float gap=1.14;
  float hard=1.-smoothstep(.038,.082,slope);
  float pitch=mix(.00058,.00043,hard);
  float rate=mix(.137,.19,hard);
  for(int k=0;k<160;k++){
    if(t>=limit)break;
    float radius=max(.0012-hard*.00025,t*slope);
    float dist=distanceToCast(start+t*direction);
    // Stop the limited distance range of the volume from darkening
    // unoccluded rays as they exit the box around the head.
    float separation=dist/radius+smoothstep(.062,.088,dist);
    float blend=max(0.,.155-abs(gap-separation));
    gap=min(gap,separation)-1.6129*blend*blend;
    if(gap<=-1.+.16*hard)return 0.;
    t+=max(abs(dist)*(.32+.24*hard),pitch+radius*rate);
  }
  return smoothstep(-1.+.16*hard,1.,gap);
}

// Project the shoulder and foot separately on steep rays. A single
// cylinder would cast the outline of the cap along the entire shaft.
float baseShadow(vec3 p,vec3 L,float limit,float slope){
  // A near-horizontal ray can pass inside the footprint of the cap while
  // staying far above the actual stone. Reject by height before the near-zero
  // direction guard, otherwise one row of vertices loses a fill-light sample.
  if(!hasPodium)return 1.;
  p/=podiumScale.xyx;
  L/=podiumScale.xyx;
  slope/=podiumScale.x;
  float endHeight=p.y+limit*L.y;
  if(min(p.y,endHeight)>1.04 || max(p.y,endHeight)<0.)return 1.;
  float t=clamp(-dot(p.xz,L.xz)/max(.0001,dot(L.xz,L.xz)),.001,limit);
  if(L.y<-.0001)t=max(t,(1.04-p.y)/L.y);
  if(L.y>.0001)t=min(t,(1.04-p.y)/L.y);
  if(t<.001 || t>limit)return 1.;
  float y=p.y+t*L.y;
  float h=pedestalProfile(y);
  float edge=max(smoothstep(.933,.988,h),1.-smoothstep(.055,.101,h));
  float gap=length(p.xz+L.xz*t)-mix(.17-.017*h,plinthRadius,edge);
  if(abs(L.y)>.01){
    float cap=(clamp(y,1.04-.055*podiumTrim,1.04)-p.y)/L.y;
    float foot=(clamp(y,0.,.073*podiumTrim)-p.y)/L.y;
    if(cap>.001&&cap<limit)gap=min(gap,length(p.xz+L.xz*cap)-plinthRadius);
    if(foot>.001&&foot<limit)gap=min(gap,length(p.xz+L.xz*foot)-plinthRadius);
  }
  float width=max(.0015,t*slope);
  return smoothstep(-width,width,gap);
}

// Cache unit-power transport for one emitter. Radiance and tint are composed
// later, so changing gels, intensity or white balance needs no new rays.
uniform int sourceIndex;
uniform vec2 tileOffset;
uniform vec2 primarySize;
uniform float tileCone;
#ifdef PODIUM_SHADOW
uniform bool seatPass;
uniform mat4 seatProjection;
#endif

float contribution(Emitter light, vec3 p, vec3 n, vec2 xi, inout float available, float viewCosine){
  vec2 uv=panelPoint(light,xi);
  vec3 delta=light.origin+uv.x*light.side+uv.y*light.up-p;
  float dd=max(.0001,dot(delta,delta));
  vec3 dir=delta*inversesqrt(dd);
  float w=max(0.,dot(n,dir))*falloff(light,dir)/dd;
  if(w<=0.)return 0.;
  available+=w;
  if(boardCount>0 && transmission(p,delta,light)<.5)return 0.;
  vec3 start=p+n*.00068,normal;
  float limit=sqrt(dd)-.00075;
  float hit=plinth(start,dir,normal);
  if(hit>=limit&&!missesSubject(start,dir,limit,.205))hit=castRay(start,dir,normal);
  if(hit>=limit)return w;
  #ifdef PODIUM_SHADOW
    if(seatPass){
      // Width of the penumbra on the marble, in shadow texels.
      float extent=max(length(light.side),length(light.up));
      float width=extent*(hit/max(.0001,limit-hit))*seatSize/seatSpan();
      return -w*(1.-smoothstep(1.,12.,width));
    }
  #endif
  if(viewCosine>=0.){
    // Estimate the penumbra in shadow texels at this receiver. Preserve
    // narrow contacts as the lens, camera distance or light size changes.
    float texel=max(.00001,-(viewMatrix*vec4(p,1.)).z*tileCone);
    float width=max(length(light.side),length(light.up))*hit/max(.0001,limit-hit);
    // The projected area shrinks at grazing angles. Use its equivalent
    // linear size, bounded so distant soft shadows still get filtered.
    return -(1.-smoothstep(1.,10.,width*sqrt(max(.16,viewCosine))/texel));
  }
  // A near blocker casts a sharp contact shadow even under a softbox.
  // Use the spare negative range until the first filter pass.
  return customSubject?-max(0.,1.-hit/.025):0.;
}
#ifdef PODIUM_SHADOW
// Trace two emitter samples per point on a fixed grid across the marble.
// Keep the lit, incident and near-blocked energy separate through filtering.
vec4 seatSample(Emitter light, vec2 ij){
  vec2 st=ij/seatSize-.5;
  if(dot(st,st)>.25)return vec4(0.);
  vec2 xz=st*seatSpan();
  vec3 p=vec3(xz.x,1.04*podiumScale.y,xz.y);
  vec4 clip=seatProjection*vec4(p,1.);
  if(any(greaterThan(abs(clip.xy),vec2(clip.w*1.12))))return vec4(0.);
  // A low-discrepancy sequence and its opposite half share the diffuser.
  // Anchor the sequence to the podium so moving the camera adds no noise.
  vec2 ij0=floor(ij);
  vec2 jitter=vec2(hash(ij0+9.),hash(ij0+43.))-.5;
  vec2 xi=fract(ij0.x*vec2(.754877666,.569840296)+ij0.y*vec2(.430159704,.754877666)+.1*jitter);
  float total=0.;
  float a=contribution(light,p,vec3(0.,1.,0.),xi,total,-1.);
  float b=contribution(light,p,vec3(0.,1.,0.),fract(xi+vec2(.5,.5)),total,-1.);
  return vec4(max(a,0.)+max(b,0.),total,-min(a,0.)-min(b,0.),0.)*.5;
}
#endif

void main(){
  vec2 ij=gl_FragCoord.xy-tileOffset;
  #ifdef PODIUM_SHADOW
    if(seatPass){
      gl_FragColor=seatSample(lamps[sourceIndex],ij);
      return;
    }
  #endif
  // Unproject at the centre of the actual primary texel. Otherwise the
  // normal and the ray origin drift apart as a silhouette crosses a pixel.
  ivec2 pixel=ivec2(ij/tileSize*primarySize);
  vec2 uv=(vec2(pixel)+.5)/primarySize;
  vec4 g=texelFetch(surfaceData,pixel,0);
  vec3 p=pointAtDepth(uv,texelFetch(cameraDepth,pixel,0).r),n=normalize(g.xyz);
  #ifdef PODIUM_SHADOW
    // Reserve a value outside the cosine range for the separate top
    // surface. The regular shadow filter skips these texels entirely.
    if(g.a>2.5&&seatWeight(p,n)>=1.){
      gl_FragColor=vec4(0.,0.,p.z,4.);
      return;
    }
  #endif
  Emitter light=lamps[sourceIndex];
  // A stratified 4x4 lattice covers the whole softbox locally. Dither
  // within strata to break up bands while leaving each pose reproducible.
  float index=mod(dot(floor(ij),vec2(1.,4.)),16.);
  vec2 jitter=vec2(hash(ij),hash(ij+19.))-.5;
  vec2 xi=fract((index*vec2(5.,9.)+.5)/16.+jitter*.10);
  float total=0.;
  bool paper=g.a>1.5&&g.a<2.5;
  float viewCosine=paper?abs(dot(n,normalize(cameraPosition-p))):-1.;
  float lit=contribution(light,p,n,xi,total,viewCosine);
  // Filter both integrals before dividing. A ray below the horizon
  // contributes to neither term, avoiding sparkles on grazing surfaces.
  float cosine=dot(normalize(light.origin-p),n);
  // On the floor, shrink the first filter along projected world up.
  // Fade the correction out over the curve and for overhead views.
  float grazing=max(n.y,0.)*(1.-smoothstep(.2,.7,viewCosine));
  gl_FragColor=vec4(lit,total,paper?grazing:p.z,shadowGuide(cosine,paper));
}

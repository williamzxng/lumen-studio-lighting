// Cache unit-power transport for one emitter. Radiance and tint are composed
// later, so changing gels, intensity or white balance needs no new rays.
uniform int sourceIndex;
uniform vec2 tileOffset;

bool unobstructed(vec3 origin, vec3 L, float limit){
  vec3 normal;
  if(plinth(origin,L,normal)<limit)return false;
  vec3 m=origin-vec3(0.,1.38,0.);
  vec3 closest=m+L*clamp(-dot(m,L),0.,limit);
  return dot(closest,closest)>.205 || castRay(origin,L,normal)>limit;
}
float contribution(Emitter light, vec3 p, vec3 n, vec2 xi, inout float available){
  vec2 uv=panelPoint(light,xi);
  vec3 delta=light.origin+uv.x*light.side+uv.y*light.up-p;
  float dd=max(.0001,dot(delta,delta));
  vec3 dir=delta*inversesqrt(dd);
  float w=max(0.,dot(n,dir))*falloff(light,dir)/dd;
  if(w<=0.)return 0.;
  available+=w;
  if(boardCount>0 && transmission(p,delta,light)<.5)return 0.;
  return unobstructed(p+n*.00068,dir,sqrt(dd)-.00075)?w:0.;
}
void main(){
  vec2 ij=gl_FragCoord.xy-tileOffset;
  // Unproject at the centre of the actual primary texel. Otherwise the
  // normal and the ray origin drift apart as a silhouette crosses a pixel.
  vec2 size=vec2(textureSize(surfaceData,0));
  vec2 uv=(floor(ij/tileSize*size)+.5)/size;
  vec4 g=texture2D(surfaceData,uv);
  vec3 p=pointAt(uv),n=normalize(g.xyz);
  Emitter light=lamps[sourceIndex];
  // A stratified 4x4 lattice covers the whole softbox locally. Dither
  // within strata to break up bands while leaving each pose reproducible.
  float index=mod(dot(floor(ij),vec2(1.,4.)),16.);
  vec2 jitter=vec2(hash(ij),hash(ij+19.))-.5;
  vec2 xi=fract((index*vec2(5.,9.)+.5)/16.+jitter*.10);
  float total=0.;
  float lit=contribution(light,p,n,xi,total);
  // Filter both integrals before dividing. A ray below the horizon
  // contributes to neither term, avoiding sparkles on grazing surfaces.
  float cosine=dot(normalize(light.origin-p),n);
  gl_FragColor=vec4(lit,total,p.z,cosine);
}

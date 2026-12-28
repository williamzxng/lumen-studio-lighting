// The view does not move when a lamp moves. One high resolution raster
// gives all subsequent lighting passes material, surface normals and depth.
#ifdef STAGE
varying vec3 vPosition;
varying vec3 vNormal;
uniform int surface;
uniform vec2 filmSize;
#define uvFilm (gl_FragCoord.xy/filmSize)
#else
varying vec2 uvFilm;
#endif
uniform sampler2D surfaceData;
uniform sampler2D cameraDepth;
uniform mat4 unproject;
uniform vec2 tileSize;
uniform vec3 plaster;
uniform vec3 backdrop;
uniform vec3 ambientRoom;

vec3 pointAtDepth(vec2 uv,float depth) {
  vec4 world = unproject * vec4(vec3(uv,depth)*2.-1.,1.);
  return world.xyz/world.w;
}
vec3 pointAt(vec2 uv) {
  return pointAtDepth(uv,texture2D(cameraDepth,uv).r);
}
// The connected floor, cove and walls are one continuous receiver. At
// grazing angles even adjacent floor samples can be metres apart in Z.
// Encode paper below the usual [-1,1] cosine range. Preserve the cosine
// differences across the bend and free up Z for the contact filter.
float shadowGuide(float cosine,bool paper) {
  return paper ? cosine-4. : cosine;
}
#ifdef PODIUM_SHADOW
uniform float seatSize;
// The top is flat until the last few millimetres of the rolled rim.
// Fade into the regular mesh shadows there to avoid an abrupt seam.
float seatWeight(vec3 p,vec3 n){
  if(!hasPodium||!customSubject)return 0.;
  float drop=abs(1.04*podiumScale.y-p.y);
  return smoothstep(.25,.92,n.y)*(1.-smoothstep(.001,.006,drop/(podiumScale.y*podiumTrim)));
}
// Leave space around the disk for the reconstruction filter.
float seatSpan(){return 2.*plinthRadius*podiumScale.x*seatSize/(seatSize-10.);}
#endif
vec2 panelPoint(Emitter light,vec2 xi){
  if(light.shape<.5)return xi-.5;
  return .5*sqrt(xi.x)*vec2(cos(2.*PI*xi.y),sin(2.*PI*xi.y));
}
float falloff(Emitter light,vec3 L){
  float f=light.shape>1.5?1.:max(0.,dot(-L,light.normal));
  if(light.cutoff>0.)f*=smoothstep(light.cutoff,mix(light.cutoff,1.,.87),f);
  return f;
}

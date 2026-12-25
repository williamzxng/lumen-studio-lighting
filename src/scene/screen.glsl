// The view does not move when a lamp moves. One high resolution raster
// gives all subsequent lighting passes material, surface normals and depth.
varying vec2 uvFilm;
uniform sampler2D surfaceData;
uniform sampler2D cameraDepth;
uniform mat4 unproject;
uniform vec2 tileSize;
uniform vec3 plaster;
uniform vec3 backdrop;
uniform vec3 ambientRoom;

vec3 pointAt(vec2 uv) {
  float depth = texture2D(cameraDepth,uv).r;
  vec4 world = unproject * vec4(vec3(uv,depth)*2.-1.,1.);
  return world.xyz/world.w;
}
vec2 panelPoint(Emitter light,vec2 xi){
  if(light.shape<.5)return xi-.5;
  return .5*sqrt(xi.x)*vec2(cos(2.*PI*xi.y),sin(2.*PI*xi.y));
}
float falloff(Emitter light,vec3 L){
  float f=light.shape>1.5?1.:max(0.,dot(-L,light.normal));
  if(light.cutoff>0.)f*=smoothstep(light.cutoff,mix(light.cutoff,1.,.87),f);
  return f;
}

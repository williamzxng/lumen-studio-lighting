uniform sampler2D film;
uniform sampler2D indirectPass;

uniform bool relit;
varying vec2 uvFilm;

// Retain fine edges and add bounded local contrast to mid-frequency detail.
#ifdef PRINT
// PRINT_SOURCE
#else
vec3 develop(vec3 center){
  vec2 pixel=1./vec2(textureSize(film,0));
  float y=luma(center);
  vec3 filtered=center;
  float total=1.;
  float local=y, neighbourhood=1.;
  for(int i=0;i<4;i++){
    vec2 d = i==0?vec2(1.,0.):i==1?vec2(-1.,0.):i==2?vec2(0.,1.):vec2(0.,-1.);
    vec3 neighbour=texture2D(film,uvFilm+pixel*d).rgb;
    float weight=.05+.12*smoothstep(.32,.85,abs(y-luma(neighbour))/(y+luma(neighbour)+.02));
    filtered+=neighbour*weight;
    total+=weight;
    // Disregard high-contrast neighbours on the other side of a silhouette.
    float surrounding=luma(texture2D(film,uvFilm+pixel*d*3.5).rgb);
    float edge=abs(surrounding-y)/(.01+y+surrounding);
    float influence=1.-smoothstep(.15,.48,edge);
    local+=surrounding*influence;
    neighbourhood+=influence;
  }
  filtered/=total;
  float mid=local/neighbourhood;
  float contrast=clamp((luma(filtered)-mid)/(.027+y+mid),-.19,.19);
  return filtered*(1.+1.02*contrast);
}
#endif
void main(){
  vec3 source=texture2D(film,uvFilm).rgb;
  #ifdef PRINT
    vec3 c=printColour(source);
  #else
    vec3 c=relit?develop(source):source;
  #endif
  vec3 display=displayColour(c);
  vec2 d=uvFilm-.5;
  display*=1.-.33*dot(d,d);
  float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  gl_FragColor=vec4(displayValue(display+dither/255.),1.);
}

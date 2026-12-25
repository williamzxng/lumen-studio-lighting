uniform sampler2D noisy;
uniform float stride;
uniform float softness;
uniform vec2 tileSize;
uniform vec2 tileOffset;

// Recover visibility from the local area integral. Later passes widen
// the footprint across soft shadows, always using the original guides.
void main(){
  vec4 center=texelFetch(noisy,ivec2(gl_FragCoord.xy),0);
  vec2 sum=vec2(0.),weight=vec2(0.);
  for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
    vec2 d=vec2(i,j);
    vec2 uv=clamp(gl_FragCoord.xy+d*stride,tileOffset+.5,tileOffset+tileSize-.5);
    vec4 tap=texelFetch(noisy,ivec2(uv),0);
    float dz=(tap.z-center.z);
    float dc=(tap.w-center.w);
    float edge=dz*dz*6600./stride+dc*dc*16.;
    float spatial=exp2(-dot(d,d)*mix(.72,.46,softness));
    vec2 w=vec2(spatial/(1.+edge));
    if(stride>1.){
      float dv=tap.x-center.x;
      w.x/=1.+dv*dv*mix(22.,5.,softness);
      w.y=spatial/(1.+dz*dz*220.);
    }
    sum+=w*tap.xy;
    weight+=w;
  }
  vec2 value=sum/weight;
  if(stride==1.){
    // The denominator excludes rays below the surface. The second
    // channel holds incident energy for a wider diffuse return.
    value=vec2(sum.y>1.e-6?clamp(sum.x/sum.y,0.,1.):1.,min(value.x,1.5));
  }else if(stride>2. && center.z>-.5){
    value.x=mix(center.x,value.x,.42*softness);
  }
  gl_FragColor=vec4(value,center.ba);
}

uniform sampler2D noisy;
uniform float stride;
uniform float softness;
uniform vec2 tileSize;
uniform vec2 tileOffset;

// Recover visibility from the local area integral. Later passes widen
// the footprint across soft shadows, always using the original guides.
void main(){
  vec4 center=texelFetch(noisy,ivec2(gl_FragCoord.xy),0);
  if(center.w>2.){
    gl_FragColor=center;
    return;
  }
  float sharpness=mix(.72,.46,softness);
  bool paper=center.w< -2.;
  vec2 contact=vec2(0.);
  // Across a foreshortened floor, adjacent rows can be far apart.
  // Keep smoothing along the footprint, including when the camera rolls.
  vec2 across=vec2(0.);
  if(stride==1.){
    if(paper)across=1.15*center.z*viewMatrix[1].xy;
    else sharpness-=min(0.,center.x)*1.4;
  }
  vec2 sum=vec2(0.),weight=vec2(0.);
  for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
    vec2 d=vec2(i,j);
    vec2 uv=clamp(gl_FragCoord.xy+d*stride,tileOffset+.5,tileOffset+tileSize-.5);
    vec4 tap=texelFetch(noisy,ivec2(uv),0);
    // Never borrow visibility from another receiver across the paper edge.
    if(tap.w>2.||(tap.w< -2.)!=paper)continue;
    float dz=paper?0.:tap.z-center.z;
    float dc=(tap.w-center.w);
    float edge=dz*dz*6600./stride+dc*dc*16.;
    float distanceAcross=dot(d,across);
    float spatial=exp2(-dot(d,d)*sharpness-distanceAcross*distanceAcross);
    vec2 w=vec2(spatial/(1.+edge));
    if(stride==1.){
      // A negative sample encodes the proximity of the blocker.
      if(paper&&tap.x<=0.)contact+=vec2(-tap.x,1.)*tap.y*w.x;
      tap.x=max(0.,tap.x);
    }else{
      float dv=tap.x-center.x;
      // Protect both sides of a contact. A lit point has no blocker
      // distance of its own and would otherwise pull in a dark fringe.
      float rejection=mix(22.,5.,softness)+(paper?44.*max(center.z,tap.z):0.);
      w.x/=1.+dv*dv*rejection;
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
    if(paper)center.z=contact.x/max(contact.y,1.e-8);
  }else if(paper){
    value.x=mix(value.x,center.x,.94*center.z);
    // The sweep uses room spill instead of a diffuse gather. Send the
    // contact weight through the same two-channel lookup as the model.
    value.y=center.z;
  }else if(stride>2. && center.z>-.5){
    value.x=mix(center.x,value.x,.42*softness);
  }
  gl_FragColor=vec4(value,center.ba);
}

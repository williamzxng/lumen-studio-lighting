uniform mat4 lightMatrix[6];
uniform sampler2D depthAtlas;
// Percentage-closer soft shadows. Estimate blocker distance, then widen the
// filter by the angle subtended by this modifier at that distance.
float readDepth(vec2 origin,vec2 samplePoint){
  vec2 uv=(origin+clamp(samplePoint,.001,.999))/vec2(3.,2.);
  float z=texture2D(depthAtlas,uv).r;
  return 1.2/(24.-z*23.95); // light camera near/far are 0.05 and 24 metres
}
float visibility(int i,vec3 p,float nl){
  vec4 ndc=lightMatrix[i]*vec4(p,1.);
  vec3 q=ndc.xyz/ndc.w*.5+.5;
  if(ndc.w<=0.||any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
  vec2 tile=vec2(float(i%3),float(i/3));
  float z=ndc.w;
  vec2 extent=vec2(length(lamps[i].side),length(lamps[i].up))*.4/z;
  float searchRadius=clamp(.085/z,.04,.14);
  float blocked=0.,blockerZ=0.;
  float angle=hash(gl_FragCoord.xy)*6.283185;
  vec2 d=vec2(cos(angle),sin(angle));
  mat2 rotate=mat2(-.73737,.67549,-.67549,-.73737);
  for(int j=0;j<9;j++){
    vec2 radius=d*sqrt(float(j)/9.)*extent*searchRadius;
    float depth=readDepth(tile,q.xy+radius);
    float found=step(depth+.003+length(radius)*z*(1.-nl),z);
    blocked+=found;
    blockerZ+=found*depth;
    d=rotate*d;
  }
  if(blocked==0.)return 1.;
  float separation=clamp(z*blocked/max(.001,blockerZ)-1.,.0,.55);
  vec2 blur=clamp(extent*separation,.0018,.092);
  float total=0.;
  for(int j=0;j<20;j++){
    vec2 delta=d*sqrt((float(j)+.2)*.05)*blur;
    float bias=.0005+z*length(delta)*min(2.,sqrt(max(0.,1.-nl*nl))/max(nl,.02));
    total+=step(z-bias,readDepth(tile,q.xy+delta));
    d=rotate*d;
  }
  return total*.05;
}

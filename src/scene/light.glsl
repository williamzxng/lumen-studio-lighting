struct Emitter {
  vec3 origin;
  vec3 normal;
  vec3 side;
  vec3 up;
  vec3 radiance;
  float cutoff;
  float shape;
};
uniform Emitter lamps[6];
uniform int lampCount;
struct Board { vec3 origin; vec3 normal; vec3 side; vec3 up; };
uniform Board boards[6];
uniform int boardCount;
uniform float sampleIndex;
uniform mat3 inverseTurn;
uniform mat3 inverseSet;
uniform float paperSpread;
uniform float plinthRadius;
uniform vec2 podiumScale;
uniform float podiumTrim;
uniform bool hasPodium;
uniform float modelScale;
uniform vec3 modelOrigin,modelCentre;

uniform vec3 basePaint;
#ifndef PI
const float PI=3.14159265;
#endif

float emission(Emitter light,vec3 L) {
  float f=light.shape>1.5?1.:max(0.,dot(-L,light.normal));
  if(light.cutoff>0.)f*=smoothstep(light.cutoff,mix(light.cutoff,1.,.87),f);
  return f;
}

// A finite source illuminates the small slopes together. Soften the response
// at a light's horizon instead of dividing by a vanishing cosine.
vec3 reliefDirection(Emitter light,vec3 p,vec3 n){
  vec3 ray=light.origin-p;
  float d2=max(.002,dot(ray,ray));
  float nl=max(.0,dot(n,ray));
  float area=dot(light.side,light.side)+dot(light.up,light.up);
  return ray*(nl/(nl*nl+.029*d2+.042*area));
}

#ifndef SCULPTURE_VERTEX
uniform mat3 roomPositive;
uniform mat3 roomNegative;
vec3 paperReturn(vec3 n){
  vec3 axis=inverseSet*n;
  vec3 up=max(axis,vec3(0.)), down=min(axis,vec3(0.));
  return roomPositive*(up*up)+roomNegative*(down*down);
}

// Account for the open part of the room seen by the surface. The small
// diffuse remainder approximates light scattered back into the recesses.
// The full path trace already samples the actual floor and walls.
vec3 castRoom(vec3 n,float ao,vec3 ambient,vec3 spill){
  return ambient*(.34+.66*ao)+paperReturn(n)*(.16+.57*ao)+spill*.1;
}

// Rough diffuse plaster, adapted from the EON model (Portsmouth, Kutz &
// Hill, JCGT 14:1, 2025). This is a multiplier on incident irradiance. Fit
// the directional integral over the hemisphere to a cubic in 1 - cosine.
// The constants specialize the response to the cast's mean albedo (.655)
// and a moderate diffuse roughness (.32). The specular lobe stays separate.
vec4 plasterLoss(vec4 cosine){
  vec4 x=1.-clamp(cosine,0.,1.);
  vec4 angular=x*(.0698784+x*(.415287-.198183*x));
  return .293015*(.2877934-angular);
}
vec4 plasterResponse(vec4 nl,float nv,vec4 lv){
  vec4 aligned=lv-nv*nl;
  // Limit the grazing lobe to the footprint of the source. This also avoids
  // bright extrapolation from a single nearly tangent mesh vertex.
  vec4 angular=aligned/max(nl,vec4(max(.125,nv)));
  vec4 projected=mix(aligned,angular,greaterThan(aligned,vec4(0.)));
  float scatter=10.14666*plasterLoss(vec4(nv)).x;
  return .915672+.293015*projected+scatter*plasterLoss(nl);
}
float plasterResponse(float nl,float nv,float lv){
  return plasterResponse(vec4(nl),nv,vec4(lv)).x;
}

float hash(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}

// Intersect finite boards between a surface and a sampled emitter point.
// A ray ending ON the reflector is a sample from that card, not an occlusion.
float transmission(vec3 p,vec3 delta,Emitter light){
  float visibility=1.;
  for(int j=0;j<6;j++){
    if(j>=boardCount)break;
    Board b=boards[j];
    float denom=dot(delta,b.normal);
    if(abs(denom)<.00001)continue;
    float t=dot(b.origin-p,b.normal)/denom;
    if(t<=.001||t>=.999)continue;
    vec3 q=p+t*delta-b.origin;
    vec2 extent=vec2(length(b.side),length(b.up));
    vec2 edge=abs(vec2(dot(q,b.side),dot(q,b.up)))/extent-.5*extent;
    #ifdef TRACE
      if(max(edge.x,edge.y)<=0.)return 0.;
    #else
      // Estimate how much of the emitter is visible in the moving preview.
      vec2 penumbra=max(vec2(.0001),.45*t*vec2(length(light.side),length(light.up)));
      vec2 covered=1.-smoothstep(-penumbra,penumbra,edge);
      visibility*=1.-covered.x*covered.y;
    #endif
  }
  return visibility;
}

float mineral(vec3 v){
  vec3 q=floor(v),f=fract(v);
  f=f*f*(3.-2.*f);
  vec2 xy=q.xy+q.z*vec2(31.,53.);
  vec2 d=vec2(31.,53.);
  return mix(mix(mix(hash(xy),hash(xy+vec2(1.,0.)),f.x),mix(hash(xy+vec2(0.,1.)),hash(xy+1.),f.x),f.y),
             mix(mix(hash(xy+d),hash(xy+d+vec2(1.,0.)),f.x),mix(hash(xy+d+vec2(0.,1.)),hash(xy+d+1.),f.x),f.y),f.z);
}

// Honed grey marble. Sample in the column's frame so that veins continue
// through the flutes and over the rolled edge, even during a camera move.
void honedMarble(vec3 local,inout vec3 rho,out float a2){
  float pixel=max(length(dFdx(local)),length(dFdy(local)));
  vec3 q=local+vec3(.73,.29,.81);
  // The foot, shaft and capital are cut from different pieces of stone.
  q.x+=local.y>.976?.06:(local.y<.075?.84:0.);
  // Irregular sediment layers and fine mineral inclusions. Stretch the
  // bedding along the grain, retaining only resolved detail in the wide view.
  vec3 grainSpace=vec3(.526*q.x+.85*q.y,-.85*q.x+.526*q.y,q.z);
  float bed=mineral(grainSpace*vec3(4.3,8.5,5.7))-.5;
  float cloud=mineral(grainSpace*vec3(12.,34.,21.)+bed*1.7)-.5;
  float fleck=(mineral(q*94.)-.5)*(1.-smoothstep(.003,.012,pixel));
  float dirt=mineral(q*vec3(55.,83.,49.)+cloud)-.5;
  float seam=dot(q,vec3(-3.48,2.14,.85))+bed*.39+cloud*.104+fleck*.033+dirt*.025;
  float fault=fract(seam)-.5;
  float line=abs(fault);
  float width=max(.003,pixel*3.45);
  float vein=1.-smoothstep(0.,.034+width,line);
  float thread=(1.-smoothstep(0.,.006+width,line))*.009/(.006+width);
  float wisp=abs(fault+.18*bed+.13*cloud+.017*fleck);
  float branch=(1.-smoothstep(0.,.014+width,wisp))*.017/(.014+width);
  float grain=(mineral(q*425.)-.5)*(1.-smoothstep(.0007,.0024,pixel));
  float colour=.87+bed*.38+cloud*.21+fleck*.11+grain*.13;
  float quartz=(.082*vein+.43*thread+.11*branch)*smoothstep(-.32,.18,cloud+bed*.52);
  rho*=vec3(1.01,.991,.967)*colour+vec3(1.,.97,.92)*quartz;
  float rough=.426+.072*cloud-.046*quartz+.036*grain;
  a2=rough*rough*rough*rough;
}

// Only the cast's footprint rotates with David. The recesses and the
// resulting contact shadows on the column stay attached to the stone.
uniform bool customSubject;
vec3 modelPoint(vec3 p){return inverseTurn*(p-modelOrigin)/modelScale;}
// Invert the three sections in PedestalGeometry.setTrim so the carved stone,
// contact shadows and lighting all use the same original profile.
float pedestalProfile(float y){
  if(podiumTrim==1.)return y;
  float foot=.102*podiumTrim, crown=1.04-.108*podiumTrim;
  if(y<=foot)return y/podiumTrim;
  if(y>=crown)return 1.04-(1.04-y)/podiumTrim;
  return .102+.830*(y-foot)/(crown-foot);
}
float pedestalOcclusion(vec3 p){
  float h=pedestalProfile(p.y/podiumScale.y);
  vec2 s=modelPoint(p).xz;
  float outline=min(length(s)-.096,
    min(length(s+vec2(.063,.064))-.032,length(s+vec2(.075,-.06))-.023));
  float joint=customSubject?0.:(1.-smoothstep(-.012,.042,outline))*exp(-46.*max(0.,1.04-h));
  float reveal=smoothstep(.962,.977,h)*(1.-smoothstep(.984,.992,h));
  float neck=smoothstep(.881,.933,h)*(1.-smoothstep(.938,.967,h));
  float foot=1.-smoothstep(.01,.075,h);
  return 1.-.64*joint-.29*reveal-.17*neck-.225*foot;
}

// Project the area of the source onto the lip of the stone. Only the part
// of the diffuser outside that disk can illuminate the mouldings below it.
float rimVisibility(vec3 p,vec3 ray,Emitter lamp){
  float lip=(1.04-.054*podiumTrim)*podiumScale.y;
  if(!hasPodium || p.y>=lip||ray.y<=lip-p.y)return 1.;
  float t=(lip-p.y)/ray.y;
  vec2 hit=p.xz+t*ray.xz;
  float r=length(hit);
  vec3 slope=vec3(hit.x,-dot(hit,ray.xz)/ray.y,hit.y)/max(.001,r);
  float penumbra=.55*t*length(vec2(dot(slope,lamp.side),dot(slope,lamp.up)));
  float w=max(.0015,penumbra);
  return smoothstep(-w,w,r-(plinthRadius-.003)*podiumScale.x);
}

// Cast plaster. Break up the specular lobe on worn ridges with a
// stationary grain field in sculpture space, independent of the camera.
void plasterSurface(vec3 pos,float form,inout vec3 n,inout vec3 rho,out float alpha2,out float f0){
  if(customSubject){alpha2=.13;f0=.025;return;}
  vec3 grain=pos*405.;
  vec3 micro=vec3(mineral(grain),mineral(grain.yzx),mineral(grain.zxy))-.5;
  vec3 pores=vec3(mineral(pos*1180.),mineral(pos.yzx*1180.),mineral(pos.zxy*1180.))-.5;
  float footprint=max(length(dFdx(pos)),length(dFdy(pos)));
  float detail=1.-smoothstep(.00055,.0019,footprint);
  float cloudy=mineral(pos*56.)-.5;
  float relief=clamp(form-.89,-.6,.48);
  n=normalize(n+transpose(inverseTurn)*(.034*micro+.033*pores*detail));
  float dust=smoothstep(.30,.49,pores.x)*detail;
  rho*=1.+.06*micro.x+.045*cloudy+.047*pores.y*detail+.16*relief-.06*dust;
  float rough=clamp(.485+.065*cloudy-.125*relief+.028*micro.y,.385,.61);
  alpha2=rough*rough*rough*rough;
  f0=.036+.008*relief;
}

// Soft spill on the sweep from the finite pool of light above the subject.
// Only the ambient term falls away. Deliberate background beams stay intact.
vec3 roomSpill(vec3 p,vec3 skyLight,vec3 room){
  // Keep the broad room return proportional to the wall setback. A lens
  // change alone never changes the physical illumination of the paper.
  vec2 offset=(p.xy-vec2(.14,1.39))/paperSpread;
  float pool=exp(-1.95*dot(offset,offset))*(1.-smoothstep(-2.55,-.5,p.z/paperSpread));
  return skyLight*(.32+1.36*pool)+room*(.34+.86*pool);
}

#endif

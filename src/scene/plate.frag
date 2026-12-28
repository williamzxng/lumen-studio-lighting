varying vec3 vPosition;
varying vec3 vNormal;
uniform int surface;
uniform vec3 backdrop;
uniform vec3 ambientRoom;
uniform vec3 sky;
// For broad lights the cone can be almost a metre across when it reaches
// David. Integrate the projected solid angle of the cast and column in
// strips instead of clamping the cone to the fine distance volume.
// Centres and half-widths follow horizontal sections of the scan in metres.
float band(vec3 start,vec3 d,vec3 x,vec3 y,float endT,vec2 footprint,vec3 centre,vec2 halfSize){
  vec3 delta=centre-start;
  float t=dot(delta,d);
  vec2 uv=vec2(dot(x,delta),dot(y,delta));
  float span=halfSize.x;
  halfSize.y*=max(.1,y.y);
  vec2 width=max(vec2(.008),footprint*max(0.,t));
  width.y=length(vec2(width.y,span*d.y));
  vec2 upper=smoothstep(-width,width,uv+halfSize);
  vec2 lower=smoothstep(-width,width,uv-halfSize);
  vec2 w=upper-lower;
  return w.x*w.y*smoothstep(-span,span,min(t,endT-t));
}
float paperShadow(vec3 start,vec3 d,Emitter light,float endT,float slope){
  vec3 point=(start-modelOrigin)/modelScale;
  float footprint=slope*max(0.,dot(vec3(-.07,1.38,.02)-point,d));
  float broad=smoothstep(.030,.080,footprint);
  float fine=1.;
  if(broad<1.){
    fine=softCone(point,d,endT/modelScale,slope)*baseShadow(start,d,endT,slope);
    if(broad==0.)return fine;
  }
  vec3 x=normalize(vec3(d.z,0.,-d.x));
  vec3 y=cross(d,x);
  vec3 a=inverseTurn*light.side,b=inverseTurn*light.up;
  vec2 width=vec2(length(vec2(dot(a,x),dot(b,x))),length(vec2(dot(a,y),dot(b,y))));
  width=max(width*.59/endT,vec2(.55*slope));
  float shade=0.;
  if(hasPodium){
    float foot=.08*podiumTrim, cap=1.04-.07*podiumTrim;
    shade+=band(start,d,x,y,endT,width,vec3(0.,foot*.5*podiumScale.y,0.),vec2(plinthRadius,foot*.5)*podiumScale);
    shade+=band(start,d,x,y,endT,width,vec3(0.,(foot+cap)*.5*podiumScale.y,0.),vec2(.162,(cap-foot)*.5)*podiumScale);
    shade+=band(start,d,x,y,endT,width,vec3(0.,(cap+1.04)*.5*podiumScale.y,0.),vec2(plinthRadius,(1.04-cap)*.5)*podiumScale);
  }
  start=point;
  endT/=modelScale;
  shade+=band(start,d,x,y,endT,width,vec3(-.02,1.095,.005),vec2(.115,.055));
  shade+=band(start,d,x,y,endT,width,vec3(.015,1.20,.015),vec2(.162,.05));
  shade+=band(start,d,x,y,endT,width,vec3(-.02,1.30,.02),vec2(.134,.05));
  shade+=band(start,d,x,y,endT,width,vec3(-.052,1.42,.01),vec2(.161,.07));
  shade+=band(start,d,x,y,endT,width,vec3(-.094,1.56,.032),vec2(.193,.07));
  shade+=band(start,d,x,y,endT,width,vec3(-.099,1.668,.04),vec2(.132,.038));
  return mix(fine,1.-min(1.,shade),broad);
}
void main(){
  vec3 p=vPosition,n=normalize(vNormal);
  vec3 v=normalize(cameraPosition-p);
  bool sweep=surface==1;
  vec3 rho=sweep?backdrop:basePaint;
  float alpha2=.12;
  if(!sweep)honedMarble(inverseSet*p,rho,alpha2);
  vec3 direct=vec3(0.);
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    Emitter light=lamps[i];
    vec3 delta=light.origin-p;
    float dd=max(.001,dot(delta,delta));
    float rd=inversesqrt(dd);
    vec3 L=delta*rd;
    float nl=max(0.,dot(L,n));
    float amount=emission(light,L)*nl/dd;
    if(amount<=.00001)continue;
    float slope=.55*sqrt(length(light.side)*length(light.up))*rd;
    vec3 start=p+n*.001;
    float vis=sweep
      ? paperShadow(inverseTurn*start,inverseTurn*L,light,dd*rd,slope)
      : softCone(modelPoint(start),inverseTurn*L,dd*rd/modelScale,slope)*rimVisibility(start,delta,light);
    if(boardCount>0)vis*=transmission(p,delta,light);
    vec3 h=normalize(v+L);
    float nh=max(.0,dot(n,h)),nv=max(.01,dot(n,v));
    float d=nh*nh*(alpha2-1.)+1.;
    float g=2.*(nv*sqrt(alpha2+(1.-alpha2)*nl*nl)+nl*sqrt(alpha2+(1.-alpha2)*nv*nv));
    float f=.033+.967*pow(max(0.,1.-dot(v,h)),5.);
    float spec=min(.65,alpha2*f/max(.0001,d*d*g));
    direct+=(rho*.972+spec)*light.radiance*(amount*vis);
  }
  if(sweep){
    direct+=rho*roomSpill(inverseSet*p,sky,ambientRoom);
    direct*=1.-.33*exp(-2.*length(p.xz));
  }else{
    direct+=rho*(sky*1.14+ambientRoom);
    direct*=pedestalOcclusion(p);
  }
  gl_FragColor=vec4(direct,1.);
}

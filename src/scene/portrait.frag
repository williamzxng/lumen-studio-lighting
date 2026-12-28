varying vec3 vPosition;
varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
#ifdef ORIGINAL
vec4 cm,gr;
#endif
float alpha2;
float dielectric;
vec3 surfaceColour;

uniform int surface;
uniform vec3 albedo;
uniform float weight;
uniform vec3 backdrop;
uniform vec3 sky;
uniform vec3 ambientRoom;
uniform float bounceWeight;
#ifdef TRACE
layout(location=1) out highp vec4 bounceOut;
#endif

// Uniform samples of a rectangular diffuser or disk. Power stays constant when size changes.
vec3 incoming(int i,vec3 p,vec3 n,vec3 v,vec2 xi,bool secondary){
  Emitter l=lamps[i];
  vec2 uv=xi-.5;
  if(l.shape>.5)uv=.5*sqrt(xi.x)*vec2(cos(2.*PI*xi.y),sin(2.*PI*xi.y));
  #ifndef TRACE
  uv=vec2(0.);
  #endif
  vec3 delta=l.origin+uv.x*l.side+uv.y*l.up-p;
  float d2=max(.002,dot(delta,delta));
  vec3 L=delta*inversesqrt(d2);
  float nl=dot(n,L);
  float emission=l.shape>1.5?1.:max(0.,dot(-L,l.normal));
  if(l.cutoff>0.)emission*=smoothstep(l.cutoff,mix(l.cutoff,1.,.87),emission);
  #ifndef TRACE
    float radius=length(l.up)*.36*inversesqrt(d2);
    if(nl<radius)nl=pow(max(0.,nl+radius),2.)/(4.*radius);
    nl/=(1.+radius*radius*.64);
  #endif
  if(emission<=0.||nl<=0.)return vec3(0.);
  float vis=boardCount>0?transmission(p,delta,l):1.;
  if(vis<=0.)return vec3(0.);
  #ifdef TRACE
    vec3 tmp;
    vec3 start=p+n*.00068;
    float limit=sqrt(d2)-.0005;
    if(plinth(start,L,tmp)<limit)return vec3(0.);
    if(!missesSubject(start,L,limit,.23)&&castRay(start,L,tmp)<limit)return vec3(0.);
  #else
    vis*=visibility(i,p+n*.002,nl);
  #endif
  #ifdef ORIGINAL
    if(!secondary){
      float spread=0.;
      #ifndef TRACE
        spread=lampSpread(l,d2);
      #endif
      return l.radiance*(emission*nl*vis/d2)*materialLight(cm,gr.w,n,v,L,spread);
    }
  #endif
  float spec=0.;
  if(!secondary){
    vec3 h=normalize(v+L);
    float nh=max(0.,dot(h,n)), nv=max(.02,dot(n,v));
    // GGX with correlated Smith masking. Rough plaster, low dielectric F0.
    float a2=alpha2, d=nh*nh*(a2-1.)+1.;
    float f0=dielectric;
    float f=f0+(1.-f0)*pow(1.-max(0.,dot(v,h)),5.);
    float mask=2.*(nv*sqrt(a2+(1.-a2)*nl*nl)+nl*sqrt(a2+(1.-a2)*nv*nv));
    spec=a2*f/max(.0001,d*d*mask);
  }
  // The clear reflection keeps the colour of the light, even on dark paint.
  vec3 specular=vec3(min(spec,1.5))/max(surfaceColour,vec3(.012));
  float matte=surface==0 && !secondary?plasterResponse(nl,dot(n,v),dot(v,L)):1.;
  return l.radiance*(emission*nl*vis/d2)*(.972*matte+specular);
}
vec3 illuminate(vec3 p,vec3 n,vec3 v,vec2 xi,bool secondary){
  vec3 result=vec3(0.);
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    result+=incoming(i,p,n,v,fract(xi+vec2(.137,.37)*float(i)),secondary);
  }
  return result;
}

#ifdef TRACE
// With cosine-weighted hemisphere sampling the Lambert cosine / pi term
// cancels the sampling density. Stop after the second diffuse reflection.
vec3 indirect(vec3 p,vec3 n,vec2 pixel,vec2 xi){
  vec3 throughput=vec3(1.),sum=vec3(0.);
  for(int depth=0;depth<2;depth++){
    vec2 offset=pixel+float(depth)*131.;
    vec2 r=fract(vec2(.41421356,.81917251)*(sampleIndex/2.)+vec2(hash(offset+90.),hash(offset-28.)));
    vec3 wi=hemisphere(n,r);
    vec3 hitN,baseN;
    vec3 start=p+n*.0008;
    float distance=castRay(start,wi,hitN);
    float base=plinth(start,wi,baseN);
    bool stone=distance<min(max(1.,modelScale),base);
    if(stone){
      throughput*=albedo;
    }else if(base<10.){
      distance=base;
      hitN=baseN;
      throughput*=basePaint*.87;
    }else{
      distance=sweepHit(start,wi,hitN);
      if(distance>50.)break;
      throughput*=backdrop;
    }
    p=start+wi*distance;
    n=hitN;
    xi=fract(xi.yx+vec2(.191,.737)+float(depth)*.247);
    vec3 radiance=illuminate(p,n,-wi,xi,true);
    sum+=min(throughput*radiance,vec3(1.2));
    if(!stone)break;
  }
  return sum;
}
#endif

void main(){
  vec3 n=normalize(vNormal), p=vPosition, v=normalize(cameraPosition-p);
  vec3 rho=albedo;
  alpha2=surface==1?.12:.046;
  dielectric=.033;
  #ifdef ORIGINAL
    vec3 geometric=n;
    float occlusion=readMaterial(p,n,cm,gr);
    #ifndef TRACE
      occlusion=previewOcclusion(occlusion,vAO,cm.a);
    #endif
  #else
  if(surface==0){
    vec3 stone=modelPoint(p)-vec3(0.,1.38,0.);
    #ifdef TRACE
      // Trace the untextured plaster. Its fine pigment is recombined only
      // after filtering the illumination, so noise reduction cannot wipe it.
      float rough=clamp(.49-.085*vRelief.x,.38,.59);
      alpha2=rough*rough*rough*rough;
      dielectric=.036;
    #else
      plasterSurface(stone,vAO,n,rho,alpha2,dielectric);
    #endif
  }else if(surface==2)honedMarble(inverseSet*p,rho,alpha2);
  surfaceColour=surface==2?rho:albedo;
  #endif
  vec2 xy=gl_FragCoord.xy;
  vec2 random=vec2(hash(xy),hash(xy.yx+239.));
  vec2 sampleUV=fract(vec2(.754877666,.569840296)*sampleIndex+random);
  vec3 result=illuminate(p,n,v,sampleUV,false);
  #ifdef TRACE
    bounceOut=vec4(0.,0.,0.,bounceWeight);
  #endif
  #ifdef ORIGINAL
    result+=materialRoom(cm,gr,n,v,occlusion,ambientRoom,sky);
    #ifdef TRACE
      if(bounceWeight>0.)bounceOut.rgb=indirect(p,geometric,xy,sampleUV)*cm.rgb*(1.-cm.a)*occlusion;
    #endif
    gl_FragColor=vec4(result,weight);
    return;
  #endif
  if(surface==0) {
    float ao=clamp(vAO,0.,1.);
    #ifdef TRACE
      if(bounceWeight>0.)bounceOut.rgb=indirect(p,n,xy,sampleUV)*albedo*(.84+.16*ao);
      result+=ambientRoom*(.34+.66*ao);
    #else
      result+=castRoom(n,ao,ambientRoom,sky);
    #endif
    result*=(.82+.18*ao);
  } else if(surface==1) {
    result+=roomSpill(inverseSet*p,sky,ambientRoom);
    result*=1.-.33*exp(-2.*length(p.xz));
  } else {
    result+=sky*1.14+ambientRoom;
    result*=pedestalOcclusion(p);
  }
  gl_FragColor=vec4(result*rho,weight);
}

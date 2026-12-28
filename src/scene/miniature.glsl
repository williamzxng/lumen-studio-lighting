// The set view shades a 65k-triangle cast and its sweep directly, with no
// additional history buffers or progressive passes. Area lights soften
// the terminator according to their projected width in the normal direction.
uniform vec3 ambientRoom;
uniform vec3 sky;
uniform vec3 backdrop;
varying vec3 setPoint;
varying vec3 setNormal;
varying float setAO;
vec3 studioExposure(){
  vec3 p=setPoint, n=normalize(setNormal);
  vec3 v=normalize(cameraPosition-p);
  vec3 local=inverseSet*p;
  float ao=clamp(setAO,0.,1.);
  #ifdef ORIGINAL
    vec4 cm,gr;
    ao=readMaterial(p,n,cm,gr);
    ao=previewOcclusion(ao,setAO,cm.a);
    vec3 colour=materialRoom(cm,gr,n,v,ao,ambientRoom,sky);
    for(int i=0;i<6;i++){
      if(i>=lampCount)break;
      Emitter lamp=lamps[i];
      vec3 delta=lamp.origin-p;
      float dd=max(.002,dot(delta,delta));
      vec3 L=delta*inversesqrt(dd);
      float intensity=emission(lamp,L)*max(0.,dot(n,L))/dd;
      if(boardCount>0)intensity*=transmission(p,delta,lamp);
      colour+=lamp.radiance*intensity*materialLight(cm,gr.w,n,v,L,lampSpread(lamp,dd));
    }
    return displayColour(colour);
  #endif
  #ifdef MINI_CAST
    vec3 rho=vec3(.68,.655,.62);
    vec3 room=castRoom(n,ao,ambientRoom,sky);
  #elif defined(MINI_BASE)
    vec3 rho=basePaint;
    float stoneRoughness;
    honedMarble(local,rho,stoneRoughness);
    vec3 room=sky*1.14+ambientRoom;
  #else
    vec3 rho=backdrop;
    vec3 room=roomSpill(local,sky,ambientRoom);
  #endif
  vec3 result=rho*room;
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    Emitter light=lamps[i];
    vec3 delta=light.origin-p;
    float dd=max(.003,dot(delta,delta));
    float rd=inversesqrt(dd);
    vec3 L=delta*rd;
    float nl=dot(n,L);
    float w=.38*rd*length(vec2(dot(n,light.side),dot(n,light.up)));
    nl=nl<w?pow(max(0.,nl+w),2.)/max(.0001,4.*w):nl;
    float intensity=emission(light,L)*nl/dd;
    if(intensity<=.00001)continue;
    #ifdef MINI_BASE
      intensity*=rimVisibility(p+n*.001,delta,light);
    #endif
    if(boardCount>0)intensity*=transmission(p,delta,light);
    vec3 surface=rho*.972;
    #ifdef MINI_CAST
      surface*=plasterResponse(nl,dot(n,v),dot(v,L));
    #endif
    #if defined(MINI_CAST) || defined(MINI_BASE)
      vec3 h=normalize(v+L);
      float nh=max(0.,dot(n,h));
      #ifdef MINI_BASE
        float alpha=stoneRoughness+.15*min(1.,w);
      #else
        float alpha=(customSubject?.13:.058)+.15*min(1.,w);
      #endif
      float d=nh*nh*(alpha-1.)+1.;
      float nv=max(.01,dot(n,v));
      float g=2.*(nv*sqrt(alpha+(1.-alpha)*nl*nl)+nl*sqrt(alpha+(1.-alpha)*nv*nv));
      float f=.036+.964*pow(max(0.,1.-dot(v,h)),5.);
      surface+=min(.66,alpha*f/max(.0001,d*d*g));
      intensity*=mix(.22,1.,smoothstep(.08,.95,ao));
    #endif
    result+=surface*light.radiance*intensity;
  }
  #ifdef MINI_BASE
    result*=pedestalOcclusion(p);
  #endif
  return displayColour(result);
}

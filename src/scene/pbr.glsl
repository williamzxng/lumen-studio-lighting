#if defined(ORIGINAL) || defined(MAPPED)
// Linear metallic-roughness response for Lumen's finite studio emitters.
// Widen the GGX lobe by the source's angular extent in preview. During
// export the ray tracer integrates individual points on the emitter.
vec3 materialLight(vec4 cm,float rough,vec3 n,vec3 v,vec3 l,float spread){
  float nv=max(.02,dot(n,v)),nl=max(0.,dot(n,l));
  vec3 h=normalize(v+l);
  float nh=max(0.,dot(n,h));
  float a=max(.035,rough*rough);
  float a2=min(1.,a*a+spread*spread);
  float d=nh*nh*(a2-1.)+1.;
  float mask=2.*(nv*sqrt(a2+(1.-a2)*nl*nl)+nl*sqrt(a2+(1.-a2)*nv*nv));
  vec3 f0=mix(vec3(.04),cm.rgb,cm.a);
  vec3 f=f0+(1.-f0)*pow(clamp(1.-dot(v,h),0.,1.),5.);
  vec3 diffuse=(1.-f)*(1.-cm.a)*cm.rgb;
  return diffuse+min(vec3(60.),f*a2/max(1.e-7,d*d*mask));
}
float lampSpread(Emitter lamp,float distance2){
  return .17*sqrt((dot(lamp.side,lamp.side)+dot(lamp.up,lamp.up))/distance2);
}
vec3 materialRoom(vec4 cm,vec4 gr,vec3 n,vec3 v,float ao,vec3 ambient,vec3 spill){
  vec3 r=reflect(-v,n);
  vec3 diffuse=cm.rgb*(1.-cm.a)*castRoom(n,ao,ambient,spill);
  vec3 f0=mix(vec3(.04),cm.rgb,cm.a);
  vec3 fresnel=f0+(max(vec3(1.-gr.w),f0)-f0)*pow(1.-clamp(dot(n,v),0.,1.),5.);
  vec3 reflected=ambient+paperReturn(r)*.67+spill*(.5+.5*r.y);
  return gr.rgb+ao*(diffuse+reflected*fresnel);
}
vec3 materialDirect(Emitter light,vec4 cm,float rough,vec3 n,vec3 v,vec3 delta){
  float dd=max(.002,dot(delta,delta));
  vec3 L=delta*inversesqrt(dd);
  float nl=dot(n,L);
  vec3 response=vec3(0.);
  vec2 extent=abs(vec2(dot(n,light.side),dot(n,light.up)));
  // Only integrate visible highlights above the tangent plane. For
  // rough surfaces a single broadened lobe covers the source.
  if(dot(n,delta)>-.5*(extent.x+extent.y)){
    float w=lampSpread(light,dd);
    if(w<.28*rough*rough){
      float cosine=nl<w?pow(max(0.,nl+w),2.)/max(.0001,4.*w):nl;
      response=materialLight(cm,rough,n,v,L,w)*emission(light,L)*cosine/dd;
    }else{
      // Centre plus four symmetric samples, with the same second
      // moments as a uniform disk or rectangular emitter.
      for(int j=0;j<5;j++){
        vec2 st=j==4?vec2(0.):vec2((j&1)==0?-1.:1.,j<2?-1.:1.);
        st*=light.shape>.5?.2795085:.3227486;
        vec3 ray=delta+light.side*st.x+light.up*st.y;
        float d2=max(.002,dot(ray,ray));
        vec3 dir=ray*inversesqrt(d2);
        float cosine=max(0.,dot(n,dir));
        response+=materialLight(cm,rough,n,v,dir,w*.18)*(.2*emission(light,dir)*cosine/d2);
      }
    }
  }
  return response;
}
#endif

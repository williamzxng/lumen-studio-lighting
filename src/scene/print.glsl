uniform sampler2D formGuide;
float agreement(vec4 key,vec4 sampleForm,float normalStrength,float depthStrength){
  float plane=abs(sampleForm.w-key.w)*depthStrength;
  vec3 delta=normalize(sampleForm.xyz)-key.xyz;
  return exp2(-dot(delta,delta)*normalStrength-plane*plane);
}
vec3 printColour(vec3 center){
  vec2 pixel=1./vec2(textureSize(film,0));
  vec4 form=texture(formGuide,uvFilm);
  float pigment=max(.001,length(form.xyz));
  form.xyz/=pigment;
  // A short-range filter for primary penumbrae. Reject taps behind a
  // silhouette, on a different plane or beyond a strong shadow boundary.
  vec3 sum=vec3(0.);
  vec3 local=vec3(0.);
  float localWeight=0.;
  float total=0.;
  float brightness=luma(center);
  float border=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    vec2 uv=uvFilm+vec2(i,j)*pixel;
    vec3 tap=texture(film,uv).rgb;
    vec4 surface=texture(formGuide,uv);
    float distance2=float(i*i+j*j);
    // The path tracer has already integrated partial pixel coverage.
    // Never replace a primary edge with the guide's single centre sample.
    if(distance2<1.5){
      float slope=1.-clamp(dot(form.xyz,normalize(surface.xyz)),0.,1.);
      float dz=abs(form.w-surface.w);
      border=max(border,max(smoothstep(.0016,.004,dz),smoothstep(.045,.22,slope)));
    }
    float residual=(luma(tap)-brightness)/(.025+.39*(brightness+luma(tap)));
    // Estimate the low-frequency return at a subpixel boundary.
    // Adjacent samples there may belong to two different triangles.
    float edgeWeight=exp2(-.65*distance2-.72*residual*residual);
    local+=edgeWeight*texture(indirectPass,uv).rgb;
    localWeight+=edgeWeight;
    float w=agreement(form,surface,115.,460.)*exp2(-.41*distance2-1.3*residual*residual);
    sum+=w*tap;
    total+=w;
  }
  vec3 direct=sum/max(total,.0001);
  // Returning light varies over a larger patch of plaster. Keep the
  // direction of the surface and actual occluding edges as the guide.
  sum=vec3(0.);
  total=0.;
  for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){
    vec2 uv=uvFilm+vec2(i,j)*pixel*1.55;
    vec4 surface=texture(formGuide,uv);
    float w=agreement(form,surface,16.,146.)*exp2(-.19*float(i*i+j*j));
    sum+=texture(indirectPass,uv).rgb*w;
    total+=w;
  }
  vec3 bounce=sum/max(total,.0001);
  direct=mix(direct,center,border*.93);
  bounce=mix(bounce,local/max(localWeight,.0001),border*.64);
  return (direct+bounce)*mix(pigment,1.,border*.5);
}

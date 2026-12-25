uniform sampler2D transport;
uniform vec3 sky;

// Gather visibility in the local depth and cosine neighbourhood.
// Direct illumination and fine material detail remain unfiltered.
vec2 lookup(int i, float z, float cosine){
  vec2 offset=tileSize*vec2(i%3,i/3);
  vec2 pixel=uvFilm*tileSize;
  vec2 sum=vec2(0.);
  float weight=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 tap=clamp(floor(pixel)+vec2(x,y)+.5,vec2(.5),tileSize-.5);
    vec4 sampleData=texelFetch(transport,ivec2(offset+tap),0);
    // Quadratic B-spline. Taps reach zero at the exact point at which
    // they leave the kernel, eliminating the square seams between cells.
    vec2 d=abs(pixel-tap);
    vec2 tail=1.5-d;
    vec2 kernel=mix(.75-d*d,.5*tail*tail,step(vec2(.5),d));
    float dz=(sampleData.z-z)*130.;
    float dc=(sampleData.w-cosine)*7.;
    float edge=1./(1.+dz*dz+dc*dc);
    if(abs(dz)>10.)edge*=.0001;
    float w=edge*kernel.x*kernel.y;
    sum+=sampleData.xy*w;
    weight+=w;
  }
  return weight>1.e-6?sum/weight:vec2(1.,0.);
}

// Deterministic quadrature of the area integral with the visibility
// factor estimated by the independently traced emitter samples.
vec3 lightAt(int i,vec3 p,vec3 n,vec3 v,vec3 geom,vec3 rho,float alpha2,float f0,float ao,bool isStone){
  Emitter light=lamps[i];
  vec3 ray=light.origin-p;
  float cosine=dot(geom,normalize(ray));
  vec2 transfer=lookup(i,p.z,cosine);
  float bounce=transfer.y*(.033+.34*(1.-ao));
  // At grazing incidence a tiny normal perturbation can flip the sign
  // of N.L. Let the scan define that boundary and keep fine roughness
  // for highlights, without stamping the plaster grain into the shadow.
  vec3 diffuseN=normalize(mix(geom,n,.72*smoothstep(.025,.44,cosine)));
  // A source entirely below the tangent plane contributes only bounce.
  vec2 extent=abs(vec2(dot(diffuseN,light.side),dot(diffuseN,light.up)));
  if(dot(diffuseN,ray)+.43*(extent.x+extent.y)<=0.)return light.radiance*rho*bounce;
  float smoothing=.135*length(extent);
  vec2 result=vec2(0.);
  float nv=max(.015,dot(n,v));
  float gv=sqrt(alpha2+(1.-alpha2)*nv*nv);
  for(int j=0;j<4;j++){
    vec2 uv=vec2((j&1)==0?-1.:1.,j<2?-1.:1.)*(light.shape>.5?.25:.2886751);
    vec3 dir=ray+light.side*uv.x+light.up*uv.y;
    float d2=max(dot(dir,dir),.001);
    vec3 L=dir*inversesqrt(d2);
    float nl=dot(diffuseN,L);
    float halfWidth=smoothing*inversesqrt(d2);
    if(nl<halfWidth)nl=pow(max(0.,nl+halfWidth),2.)/max(.00001,4.*halfWidth);
    if(nl<=0.)continue;
    float base=falloff(light,L)*nl/d2;
    vec3 h=normalize(v+L);
    float nh=max(dot(n,h),0.);
    float d=nh*nh*(alpha2-1.)+1.;
    float g=2.*(nv*sqrt(alpha2+(1.-alpha2)*nl*nl)+nl*gv);
    float f=f0+(1.-f0)*pow(max(0.,1.-dot(v,h)),5.);
    float matte=isStone?plasterResponse(nl,nv,dot(v,L)):1.;
    result+=base*vec2(matte,min(2.5,alpha2*f/max(.0001,d*d*g)));
  }
  return light.radiance*((rho*.972*result.x+result.y)*(.25*transfer.x)+rho*bounce);
}

void main(){
  vec4 g=texture2D(surfaceData,uvFilm);
  vec3 p=pointAt(uvFilm);
  vec3 geom=normalize(g.xyz),n=geom,v=normalize(cameraPosition-p);
  bool isStone=g.a<1.5;
  bool sweep=g.a>1.5&&g.a<2.5;
  vec3 rho=isStone?plaster:(sweep?backdrop:basePaint);
  float alpha2=sweep?.12:.046;
  float f0=.033;
  float ao=clamp(g.a,0.,1.);
  if(isStone){
    vec3 objectPos=inverseTurn*p-vec3(0.,1.38,0.);
    plasterSurface(objectPos,g.a,n,rho,alpha2,f0);
  }else if(!sweep)honedMarble(inverseSet*p,rho,alpha2);
  vec3 radiance=vec3(0.);
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    radiance+=lightAt(i,p,n,v,geom,rho,alpha2,f0,ao,isStone);
  }
  if(isStone){
    // The scan carries baked ambient visibility for the room contribution.
    radiance+=rho*castRoom(geom,ao,ambientRoom,sky);
    radiance*=.82+.18*ao;
  }else if(sweep){
    radiance+=rho*roomSpill(inverseSet*p,sky,ambientRoom);
    radiance*=1.-.33*exp(-2.*length(p.xz));
  }else{
    radiance+=rho*(sky*1.14+ambientRoom);
    radiance*=pedestalOcclusion(p);
  }
  gl_FragColor=vec4(radiance,1.);
}

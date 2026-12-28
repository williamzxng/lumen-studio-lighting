uniform sampler2D transport;
#ifdef MAPPED
uniform bool useMaterials;
uniform sampler2D materialColour,materialGlow;
#endif
uniform vec3 sky;
#ifdef IMPORT_BOUNCE
uniform sampler2D bounceData;
vec4 indirect;
void readBounce(){
  vec4 b=texture2D(bounceData,uvFilm);
  vec3 moment=(b.xyz*255.-128.)/127.;
  indirect=vec4(moment*abs(moment)*.255,b.w*b.w*.155);
}
float bouncedLight(Emitter light,vec3 ray,vec3 p){
  if(indirect.w<=0.)return 0.;
  float d2=max(.001,dot(ray,ray));
  vec3 L=ray*inversesqrt(d2);
  // Rotate the lamp into the mesh's bake, just as for the shadow BVH.
  // Estimate the quadratic lobe from the first moment. A narrow opening
  // needs less side spill than a broad, diffuse return.
  vec3 axis=indirect.xyz;
  float q=dot(axis,inverseTurn*L);
  float curve=.10*(3.*q*q-dot(axis,axis))/indirect.w;
  float fill=max(0.,indirect.w+q+curve);
  if(boardCount>0)fill*=transmission(p,ray,light);
  return fill*falloff(light,L)/d2;
}
#endif

// Restore narrow edges after interpolation only for nearby blockers.
// As in the path tracer, roomSpill supplies the sweep's indirect light.
vec2 paperVisibility(vec2 data){
  float contact=smoothstep(.4,.95,data.y);
  return vec2(mix(data.x,smoothstep(.16,.84,data.x),contact),0.);
}

// Gather visibility in the local depth and cosine neighbourhood.
// Direct illumination and fine material detail remain unfiltered.
vec2 lookup(int i, float z, float cosine){
  bool paper=cosine< -2.;
  vec2 offset=tileSize*vec2(i%3,i/3);
  vec2 pixel=uvFilm*tileSize;
  vec2 sum=vec2(0.);
  float weight=0.;
  // Separable quadratic B-spline. Compute the three weights per axis
  // once, before the nine taps. The outer weights vanish at cell edges.
  vec2 f=fract(pixel);
  #ifdef STAGE
    // With the subject on its own layer and the podium hidden, the
    // entire tile is continuous paper. Pair each outer tap with the
    // centre using hardware interpolation, clamped to this lamp's tile.
    if(!hasPodium){
      vec2 size=vec2(textureSize(transport,0));
      vec2 center=floor(pixel)+.5;
      vec2 lo=(offset+max(vec2(.5),center-(1.-f)*(1.-f)))/size;
      vec2 hi=(offset+min(tileSize-.5,center+f*f))/size;
      vec2 data=texture2D(transport,lo).xy+texture2D(transport,hi).xy
               +texture2D(transport,vec2(lo.x,hi.y)).xy+texture2D(transport,vec2(hi.x,lo.y)).xy;
      return paperVisibility(.25*data);
    }
  #endif
  vec2 kernel[3];
  kernel[0]=.5*(1.-f)*(1.-f);
  kernel[1]=.75-(f-.5)*(f-.5);
  kernel[2]=.5*f*f;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 tap=clamp(floor(pixel)+vec2(x,y)+.5,vec2(.5),tileSize-.5);
    vec4 sampleData=texelFetch(transport,ivec2(offset+tap),0);
    if(sampleData.w>2.||(sampleData.w< -2.)!=paper)continue;
    float dz=paper?0.:(sampleData.z-z)*130.;
    float dc=(sampleData.w-cosine)*7.;
    float edge=1./(1.+dz*dz+dc*dc);
    if(abs(dz)>10.)edge*=.0001;
    float w=edge*kernel[x+1].x*kernel[y+1].y;
    sum+=sampleData.xy*w;
    weight+=w;
  }
  if(weight<=1.e-6)return vec2(1.,0.);
  sum/=weight;
  return paper?paperVisibility(sum):sum;
}

#ifdef PODIUM_SHADOW
uniform sampler2D seatMap;
float seatVisibility(int i,vec3 p){
  vec2 pixel=(p.xz/seatSpan()+.5)*seatSize;
  vec2 tile=vec2(i%3,i/3)*seatSize;
  vec2 size=vec2(textureSize(seatMap,0));
  vec3 center=texture2D(seatMap,(tile+pixel)/size).xyz;
  float radius=2.25*(1.-.78*center.z);
  vec2 sum=vec2(0.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 delta=vec2(x,y);
    vec2 uv=clamp(pixel+radius*delta,vec2(.5),vec2(seatSize-.5));
    sum+=texture2D(seatMap,(tile+uv)/size).xy*exp2(-.7*dot(delta,delta));
  }
  return sum.y>1.e-6?clamp(sum.x/sum.y,0.,1.):1.;
}
#endif

// Deterministic quadrature of the area integral with the visibility
// factor estimated by the independently traced emitter samples.
vec3 lightAt(int i,vec3 p,vec3 n,vec3 v,vec3 geom,vec3 rho,float alpha2,float f0,float ao,bool isStone,float seat,bool sweep){
  Emitter light=lamps[i];
  vec3 ray=light.origin-p;
  float cosine=dot(geom,normalize(ray));
  vec2 transfer=vec2(0.);
  if(seat<1.)transfer=lookup(i,p.z,shadowGuide(cosine,sweep));
  #ifdef PODIUM_SHADOW
    // Room fill is added once below. No screen-space bounce from the
    // helmet or the bright rim should spill across the flat surface.
    if(seat>0.)transfer=mix(transfer,vec2(seatVisibility(i,p),0.),seat);
  #endif
  float bounce=transfer.y*(.033+.34*(1.-ao));
  #ifdef IMPORT_BOUNCE
    if(isStone)bounce=.033*transfer.y+bouncedLight(light,ray,p)*mix(.60,.98,smoothstep(.08,.6,ao));
  #endif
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
  #ifdef STAGE
    vec4 g=vec4(vNormal,float(surface+1));
    vec3 p=vPosition;
  #else
    vec4 g=texture2D(surfaceData,uvFilm);
    vec3 p=pointAt(uvFilm);
  #endif
  vec3 geom=normalize(g.xyz),n=geom,v=normalize(cameraPosition-p);
  bool isStone=g.a<1.5;
  #ifdef IMPORT_BOUNCE
    if(isStone)readBounce();
  #endif
  #ifdef MAPPED
    if(isStone && useMaterials){
      vec4 cm=texture2D(materialColour,uvFilm),gr=texture2D(materialGlow,uvFilm);
      vec3 colour=materialRoom(cm,gr,n,v,g.a,ambientRoom,sky);
      for(int i=0;i<6;i++){
        if(i>=lampCount)break;
        Emitter light=lamps[i];
        vec3 delta=light.origin-p;
        float dd=max(.002,dot(delta,delta));
        vec3 L=delta*inversesqrt(dd);
        float nl=dot(n,L);
        vec2 vis=lookup(i,p.z,nl);
        vec3 response=vis.x>0.?materialDirect(light,cm,gr.w,n,v,delta):vec3(0.);
        float bounce=vis.y*.033;
        #ifdef IMPORT_BOUNCE
          bounce+=bouncedLight(light,delta,p)*g.a;
        #endif
        colour+=light.radiance*(response*vis.x+cm.rgb*(1.-cm.a)*bounce);
      }
      gl_FragColor=vec4(colour,1.);
      return;
    }
  #endif
  bool sweep=g.a>1.5&&g.a<2.5;
  vec3 rho=isStone?plaster:(sweep?backdrop:basePaint);
  float alpha2=sweep?.12:.046;
  float f0=.033;
  float ao=clamp(g.a,0.,1.);
  if(isStone){
    vec3 objectPos=modelPoint(p)-vec3(0.,1.38,0.);
    plasterSurface(objectPos,g.a,n,rho,alpha2,f0);
  }else if(!sweep)honedMarble(inverseSet*p,rho,alpha2);
  float seat=0.;
  #ifdef PODIUM_SHADOW
    if(g.a>2.5)seat=seatWeight(p,geom);
  #endif
  vec3 radiance=vec3(0.);
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    radiance+=lightAt(i,p,n,v,geom,rho,alpha2,f0,ao,isStone,seat,sweep);
  }
  if(isStone){
    #ifdef IMPORT_BOUNCE
      // Geometry visibility modulates the broad room light. The direct
      // term already sees its own occlusion from the BVH.
      radiance+=rho*castRoom(geom,mix(.55,1.,ao),ambientRoom,sky);
      radiance*=.91+.09*ao;
    #else
      radiance+=rho*castRoom(geom,ao,ambientRoom,sky);
      radiance*=.82+.18*ao;
    #endif
  }else if(sweep){
    radiance+=rho*roomSpill(inverseSet*p,sky,ambientRoom);
    radiance*=1.-.33*exp(-2.*length(p.xz));
  }else{
    radiance+=rho*(sky*1.14+ambientRoom);
    radiance*=pedestalOcclusion(p);
  }
  gl_FragColor=vec4(radiance,1.);
}

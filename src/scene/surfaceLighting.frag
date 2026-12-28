// Shade in the sculpture's own coordinates, one entry per mesh vertex.
// Diffuse and Fresnel response remain separate so changing power, tint or
// colour temperature is an exact linear combination of the cached results.
uniform sampler2D bounceGrid;
uniform sampler2D positionGrid;
uniform sampler2D visibleGrid;
uniform sampler2D normalGrid;
uniform int sourceIndex;
uniform vec2 tileOffset;
uniform vec2 tileSize;
// Four independent cones in flight. Keep the texture units busy while
// waiting for a distance lookup. Each ray retains its original step size.
float exitDistance(vec3 p,vec3 d){
  vec3 signD=mix(vec3(-1.),vec3(1.),step(vec3(0.),d));
  vec3 inv=signD/max(abs(d),vec3(1.e-7));
  vec3 farT=max((volumeMin-p)*inv,(volumeMin+extent-p)*inv);
  return min(farT.x,min(farT.y,farT.z));
}
vec4 groupVisibility(vec3 start,vec3 a,vec3 b,vec3 c,vec3 d,vec4 limit,vec4 slope){
  limit=min(limit,vec4(exitDistance(start,a),exitDistance(start,b),exitDistance(start,c),exitDistance(start,d)));
  vec4 gap=vec4(1.14);
  vec4 hard=1.-smoothstep(.038,.082,slope);
  // Keep the full footprint from crossing a grazing blocker in a single
  // step. Advance quickly through empty space, then sample the partial
  // shadow more closely, including when the cone centre is inside the cast.
  vec4 pitch=.00082-.00016*hard;
  vec4 rate=.17+.17*hard;
  vec4 block=-1.+.16*hard;
  vec4 t=vec4(.0018);
  // Work directly in texture coordinates for all four directions. The
  // distances and marching tolerances remain in metres.
  vec3 origin=(start-volumeMin)/extent;
  a/=extent; b/=extent; c/=extent; d/=extent;
  vec4 minRadius=.0012-hard*.00025;
  // Reserve half the cone radius, including its growth over the next
  // step. Narrow beams use a shorter stride to catch thin edges.
  vec4 margin=.5*(1.-hard);
  vec4 stride=mix(1./(1.+margin*slope),vec4(.76),hard);
  // A smooth minimum joins adjacent samples. A narrow cone still needs
  // a sharper edge than a large panel.
  vec4 softness=.21-.055*hard;
  vec4 scale=.25/softness;
  for(int i=0;i<160;i++){
    bvec4 activeRay=lessThan(t,limit);
    if(!any(activeRay))break;
    vec4 radius=max(minRadius,t*slope);
    // Different samples finish at different depths. Finished lanes have
    // a frozen gap and can skip the 3D lookup while their neighbours march.
    vec4 code=vec4(activeRay.x?textureLod(volume,origin+t.x*a,0.).x:0.,
                   activeRay.y?textureLod(volume,origin+t.y*b,0.).x:0.,
                   activeRay.z?textureLod(volume,origin+t.z*c,0.).x:0.,
                   activeRay.w?textureLod(volume,origin+t.w*d,0.).x:0.)*255.-128.;
    vec4 dist=sign(code)*.006*(exp2(abs(code)/31.75)-1.);
    vec4 separation=dist/radius+smoothstep(.062,.088,dist);
    vec4 blend=max(vec4(0.),softness-abs(gap-separation));
    gap=mix(gap,min(gap,separation)-scale*blend*blend,activeRay);
    t+=max((abs(dist)-margin*radius)*stride,pitch+radius*rate);
    limit=mix(limit,vec4(0.),lessThanEqual(gap,block));
  }
  return smoothstep(block,vec4(1.),gap);
}

vec3 pointOnLamp(Emitter light,vec3 center,bool spot,bool strip,int j){
  vec2 st=vec2((j&1)==0?-1.:1.,j<2?-1.:1.)*(light.shape>.5?.225:.268);
  if(spot){
    // These seven deterministic samples cover a disk. Slot 7 is unused.
    const vec2 ring[8]=vec2[8](
      vec2(0.), vec2(.5,.8660254), vec2(-.5,.8660254), vec2(-1.,0.),
      vec2(-.5,-.8660254), vec2(.5,-.8660254), vec2(1.,0.), vec2(0.));
    st=.368*ring[j];
  }
  if(strip)st=vec2(0.,(float(j)-1.5)*.25);
  return center+light.side*st.x+light.up*st.y;
}
void main(){
  ivec2 texel=ivec2(gl_FragCoord.xy-tileOffset);
  if(texelFetch(visibleGrid,texel,0).x<.5){gl_FragColor=vec4(0.);return;}
  vec4 pos=texelFetch(positionGrid,texel,0);
  vec4 normal=texelFetch(normalGrid,texel,0);
  vec3 p=(transpose(inverseTurn)*pos.xyz)*modelScale+modelOrigin;
  vec3 n=transpose(inverseTurn)*normal.xyz;
  vec3 view=normalize(cameraPosition-p);
  Emitter light=lamps[sourceIndex];
  vec3 center=light.origin-p;
  float distance2=max(.001,dot(center,center));
  float inv=inversesqrt(distance2);
  vec3 direction=center*inv;
  // Directional irradiance baked from two actual diffuse reflections.
  vec4 encoded=texelFetch(bounceGrid,texel,0);
  vec3 moment=(encoded.xyz*255.-128.)/127.;
  moment*=abs(moment)*.255;
  float average=encoded.w*encoded.w*.155;
  vec3 w=inverseTurn*direction;
  float wide=length(light.side),high=length(light.up);
  float spread=sqrt(wide*high)*inv;
  // The five independent coefficients form a symmetric, traceless
  // matrix. Evaluate this directly for the light direction. Dampen the
  // high band as a larger emitter averages a wider range of directions.
  vec4 q=(texelFetch(bounceGrid,texel+ivec2(0,int(tileSize.y)),0)*255.-128.)/127.;
  q*=abs(q)*.16;
  float highByte=floor(normal.w*.5);
  normal.w-=2.*highByte;
  float xx=(highByte-128.)/127.;
  xx*=abs(xx)*.18;
  vec3 diagonal=vec3(xx,q.x,-xx-q.x);
  float l2=dot(diagonal,w*w)+2.*dot(q.yzw,w.xxy*w.yzz);
  float softness=smoothstep(.08,.9,spread);
  float bounce=max(0.,average+dot(moment,w)*(.995-.046*softness)+l2*(.96-.13*softness));
  // A low-order projection can leak light into very narrow openings.
  // Guard the deepest recesses under small sources without reducing the
  // broad, warm reflected light on the jaw and shoulders.
  float cavity=1.-smoothstep(.26,.82,pos.w);
  float leak=mix(.245,.065,smoothstep(.10,.38,spread));
  bounce*=.91*(1.-cavity*leak)*emission(light,direction)/distance2;
  vec2 aperture=vec2(dot(n,light.side),dot(n,light.up));
  float reach=.5*(abs(aperture.x)+abs(aperture.y));
  if(dot(n,center)+reach<=0. || dot(view,n)<-.12){
    gl_FragColor=vec4(bounce,0.,0.,bounce);return;
  }
  vec3 start=pos.xyz+normal.xyz*.00072;
  float nv=max(.015,dot(n,view));
  float rough=clamp(.49-.085*(normal.w*2.-1.),.38,.59);
  float alpha2=rough*rough*rough*rough;
  float gv=sqrt(alpha2+(1.-alpha2)*nv*nv);
  float smoothNL=.132*length(aperture);
  vec2 energy=vec2(0.);
  #ifdef MATERIAL_VISIBILITY
    float available=0.,visible=0.;
  #endif
  bool strip=high>wide*2.25;
  float coneRadius=(light.shape>.5?.292:.352)*sqrt(wide*high);
  if(strip)coneRadius=.5*sqrt(wide*high*.25);
  // The small circular emitter on a Fresnel resolves narrow openings in
  // the hair. Sample its centre and a ring with a smooth overlapping footprint.
  bool spot=light.cutoff>0.;
  int patches=spot?7:4;
  if(spot)coneRadius=.227*sqrt(wide*high);
  float boardsVisibility=boardCount>0?transmission(p,center,light):1.;
  for(int j=0;j<8;j+=4){
    if(j>=patches)break;
    vec3 a=pointOnLamp(light,center,spot,strip,j);
    vec3 b=pointOnLamp(light,center,spot,strip,j+1);
    vec3 c=pointOnLamp(light,center,spot,strip,j+2);
    vec3 d=pointOnLamp(light,center,spot,strip,j+3);
    vec4 dd=max(vec4(.001),vec4(dot(a,a),dot(b,b),dot(c,c),dot(d,d)));
    vec4 rd=inversesqrt(dd);
    a*=rd.x; b*=rd.y; c*=rd.z; d*=rd.w;
    vec4 nl=vec4(dot(n,a),dot(n,b),dot(n,c),dot(n,d));
    vec4 halfWidth=smoothNL*rd;
    vec4 cone=max(vec4(0.),nl+halfWidth);
    nl=mix(nl,cone*cone/max(vec4(.00001),4.*halfWidth),lessThan(nl,halfWidth));
    vec4 irradiance=vec4(emission(light,a),emission(light,b),emission(light,c),emission(light,d))*nl/dd;
    if(j==4)irradiance.w=0.;
    if(max(max(irradiance.x,irradiance.y),max(irradiance.z,irradiance.w))<=.000001)continue;
    vec4 lengthT=dd*rd;
    vec4 slope=coneRadius*rd;
    vec4 limit=lengthT*step(vec4(.000001),irradiance);
    vec4 vis=groupVisibility(start,inverseTurn*a,inverseTurn*b,inverseTurn*c,inverseTurn*d,limit/modelScale,slope);
    #ifdef IMPORT_FIELD
      // Unpaired walls and layers thinner than a voxel can touch zero
      // distance without going negative. In a recess, a grazing cone is
      // more likely to hit that thin wall than to reach the diffuser.
      float guard=1.-smoothstep(.12,.62,pos.w);
      vis*=mix(vec4(1.),smoothstep(vec4(.42),vec4(.94),vis),guard);
    #endif
    if(a.y<0.)vis.x*=baseShadow(p+n*.00072,a,lengthT.x,slope.x);
    if(b.y<0.)vis.y*=baseShadow(p+n*.00072,b,lengthT.y,slope.y);
    if(c.y<0.)vis.z*=baseShadow(p+n*.00072,c,lengthT.z,slope.z);
    if(d.y<0.)vis.w*=baseShadow(p+n*.00072,d,lengthT.w,slope.w);
    vec4 base=irradiance*vis;
    #ifdef MATERIAL_VISIBILITY
      available+=dot(irradiance,vec4(1.));
      visible+=dot(base,vec4(1.));
    #endif
    vec3 ha=normalize(view+a),hb=normalize(view+b),hc=normalize(view+c),hd=normalize(view+d);
    vec4 nh=max(vec4(0.),vec4(dot(n,ha),dot(n,hb),dot(n,hc),dot(n,hd)));
    vec4 denom=nh*nh*(alpha2-1.)+1.;
    vec4 g=2.*(nv*sqrt(alpha2+(1.-alpha2)*nl*nl)+nl*gv);
    vec4 grazing=max(vec4(0.),1.-vec4(dot(view,ha),dot(view,hb),dot(view,hc),dot(view,hd)));
    vec4 square=grazing*grazing;
    vec4 f=.036+.964*square*square*grazing;
    vec4 response=plasterResponse(nl,nv,vec4(dot(view,a),dot(view,b),dot(view,c),dot(view,d)));
    energy+=vec2(.972*dot(base,response),dot(base,min(vec4(2.5),alpha2*f/max(vec4(.0001),denom*denom*g))));
  }

  energy*=boardsVisibility/float(patches);
  energy.x+=bounce*(.35+.65*boardsVisibility);
  #ifdef MATERIAL_VISIBILITY
    // Keep visibility and diffuse return independent of the surface finish.
    // Metallic highlights and normal maps are evaluated at the actual pixel.
    float visibility=available>1.e-7?visible/available:0.;
    gl_FragColor=vec4(energy,visibility*boardsVisibility,bounce*(.35+.65*boardsVisibility));
  #else
    gl_FragColor=vec4(energy,0.,1.);
  #endif
}

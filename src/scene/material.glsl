#ifdef ORIGINAL
varying vec4 materialUV;
varying vec3 materialTint;
uniform vec3 glbBase,glbGlow;
uniform float glbMetal,glbRough,glbNormalScale,glbOcclusionStrength;
uniform sampler2D baseTex,metalTex,bumpTex,glowTex,aoTex;
uniform mat3 baseTexUV,metalTexUV,bumpTexUV,glowTexUV,aoTexUV;
uniform int baseTexSet,metalTexSet,bumpTexSet,glowTexSet,aoTexSet;

// An authored occlusion map already encodes cavities. The automatic
// estimate is diffuse visibility, so preserve metallic room reflections.
float previewOcclusion(float authored,float visibility,float metallic){
  return aoTexSet>=0?authored:mix(1.,clamp(visibility,0.,1.),.45*(1.-metallic));
}

vec2 coords(mat3 transform,int channel){
  return (transform*vec3(channel==0?materialUV.xy:materialUV.zw,1.)).xy;
}

// The two colour textures are decoded from sRGB by the GPU. The remaining
// channels are linear. Derive a cotangent frame even on mirrored UV islands.
float readMaterial(vec3 p,inout vec3 n,out vec4 colourMetal,out vec4 glowRough){
  vec3 base=glbBase*materialTint;
  if(baseTexSet>=0)base*=texture2D(baseTex,coords(baseTexUV,baseTexSet)).rgb;
  vec2 mr=vec2(glbMetal,glbRough);
  if(metalTexSet>=0)mr*=texture2D(metalTex,coords(metalTexUV,metalTexSet)).bg;
  vec3 glow=glbGlow;
  if(glowTexSet>=0)glow*=texture2D(glowTex,coords(glowTexUV,glowTexSet)).rgb;
  float ao=1.;
  if(aoTexSet>=0)ao=mix(1.,texture2D(aoTex,coords(aoTexUV,aoTexSet)).r,glbOcclusionStrength);
  if(bumpTexSet>=0){
    vec2 uv=coords(bumpTexUV,bumpTexSet);
    vec3 local=texture2D(bumpTex,uv).xyz*2.-1.;
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec3 a=cross(dFdy(p),n),b=cross(n,dFdx(p));
    vec3 t=a*dx.x+b*dy.x, bit=a*dx.y+b*dy.y;
    float span=max(dot(t,t),dot(bit,bit));
    if(span>1e-24){
      vec3 offset=(t*local.x+bit*local.y)*(glbNormalScale*inversesqrt(span));
      n=normalize(n*max(.001,local.z)+offset);
    }
  }
  colourMetal=vec4(base,mr.x);
  glowRough=vec4(glow,mr.y);
  return ao;
}
#endif

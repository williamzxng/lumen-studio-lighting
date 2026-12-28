varying vec3 vPosition;
varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
uniform int surface;
#ifdef BOUNCE_SLOT
layout(location=BOUNCE_SLOT) out highp vec4 bounce;
#endif
#ifdef IMPORT_BOUNCE
varying vec4 vBounce;
#endif
#ifdef MAPPED
layout(location=1) out highp vec4 colourMetal;
layout(location=2) out highp vec4 glowRough;
#endif
void main(){
  #ifdef IMPORT_BOUNCE
    bounce=vBounce;
  #elif defined(BOUNCE_SLOT)
    bounce=vec4(0.);
  #endif
  vec3 n=normalize(vNormal);
  float form=clamp(vAO+.23*vRelief.x+.28*vRelief.y,0.,1.36);
  #ifdef ORIGINAL
    form=readMaterial(vPosition,n,colourMetal,glowRough);
    form=previewOcclusion(form,vAO,colourMetal.a);
  #elif defined(MAPPED)
    colourMetal=vec4(0.);
    glowRough=vec4(0.);
  #endif
  gl_FragColor=vec4(n,surface==0?form:float(surface+1));
}

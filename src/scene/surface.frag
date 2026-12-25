varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
uniform int surface;
void main(){
  float form=clamp(vAO+.23*vRelief.x+.28*vRelief.y,0.,1.36);
  gl_FragColor=vec4(normalize(vNormal),surface==0?form:float(surface+1));
}

varying vec3 vPosition;
varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
attribute vec3 color;
void main(){
  vPosition=(modelMatrix*vec4(position,1.)).xyz;
  vNormal=mat3(modelMatrix)*normal;
  vAO=color.x;
  vRelief=color.yz*2.-1.;
  gl_Position=projectionMatrix*viewMatrix*vec4(vPosition,1.);
}

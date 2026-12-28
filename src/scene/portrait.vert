varying vec3 vPosition;
varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
attribute vec3 color;
#ifdef IMPORT_BOUNCE
attribute vec4 importBounce;
varying vec4 vBounce;
#endif
void main(){
  #ifdef ORIGINAL
    materialVertex();
  #endif
  vPosition=(modelMatrix*vec4(position,1.)).xyz;
  vNormal=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));
  #ifdef IMPORT_BOUNCE
    vBounce=importBounce;
  #endif
  vAO=color.x;
  vRelief=color.yz*2.-1.;
  gl_Position=projectionMatrix*viewMatrix*vec4(vPosition,1.);
}

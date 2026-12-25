centroid varying vec3 vPosition;
centroid varying vec3 vNormal;
centroid varying float vAO;
centroid varying vec2 vRelief;
centroid varying vec3 diffuse;
centroid varying vec3 specular;
centroid varying mat3 irradiationSlope;
uniform vec3 plaster;
uniform vec3 ambientRoom;
uniform vec3 sky;
void main(){
  vec3 n=normalize(vNormal),rho=plaster;
  vec3 pos=inverseTurn*vPosition-vec3(0.,1.38,0.);

  float ao=clamp(vAO,0.,1.);
  CastFinish finish=castFinish(pos,n,normalize(cameraPosition-vPosition),ao,vRelief);
  rho*=finish.pigment;
  vec3 relief=clamp(irradiationSlope*finish.slope,-.19*diffuse,.19*diffuse);
  vec3 room=castRoom(n,ao,ambientRoom,sky);
  vec3 lit=(rho*(diffuse+relief+room)+specular*finish.gloss)*(.82+.18*ao);
  gl_FragColor=vec4(lit,1.);
}

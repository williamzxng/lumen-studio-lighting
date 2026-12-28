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
#ifdef ORIGINAL
centroid varying vec3 sourceVis[2];
centroid varying vec3 reflected;
#endif
void main(){
  vec3 n=normalize(vNormal),rho=plaster;
  #ifdef ORIGINAL
    vec4 cm,gr;
    float authored=readMaterial(vPosition,n,cm,gr);
    // The surface grid already includes diffuse occlusion in its two
    // gathers. Only authored occlusion should dim the room reflections,
    // matching the material path in the PNG integrator.
    vec3 view=normalize(cameraPosition-vPosition);
    vec3 colour=materialRoom(cm,gr,n,view,authored,ambientRoom,sky);
    // The baked gathers stop at the model. Rays escaping the mesh can
    // still collect diffuse illumination from the studio sweep.
    colour+=(reflected+paperReturn(n)*vAO)*cm.rgb*(1.-cm.a)*authored;
    for(int i=0;i<6;i++){
      if(i>=lampCount)break;
      float vis=sourceVis[i/3][i%3];
      if(vis>0.)colour+=lamps[i].radiance*vis*materialDirect(lamps[i],cm,gr.w,n,view,lamps[i].origin-vPosition);
    }
    gl_FragColor=vec4(colour,1.);
  #else
  vec3 pos=modelPoint(vPosition)-vec3(0.,1.38,0.);

  float ao=clamp(vAO,0.,1.);
  CastFinish finish=castFinish(pos,n,normalize(cameraPosition-vPosition),ao,vRelief);
  rho*=finish.pigment;
  vec3 relief=clamp(irradiationSlope*finish.slope,-.19*diffuse,.19*diffuse);
  vec3 room=castRoom(n,ao,ambientRoom,sky);
  vec3 lit=(rho*(diffuse+relief+room)+specular*finish.gloss)*(.82+.18*ao);
  gl_FragColor=vec4(lit,1.);
  #endif
}

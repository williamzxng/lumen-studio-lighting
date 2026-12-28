varying vec3 vPosition;
varying vec3 vNormal;
varying float vAO;
varying vec2 vRelief;
uniform bool isCast,useMaterials;
// Direction encodes the surface normal, length the undisturbed pigment.
// Depth in camera-facing world coordinates is precise around z = 0.
void main(){
  vec3 normal=normalize(vNormal);
  if(isCast&&!(customSubject&&useMaterials)){
    vec3 p=modelPoint(vPosition)-vec3(0.,1.38,0.);
    CastFinish finish=castFinish(p,normal,normalize(cameraPosition-vPosition),clamp(vAO,0.,1.),vRelief);
    // Restore high-frequency relief once after denoising. The guide stores
    // a scalar so a coloured bounce never gets an artificial gel fringe.
    float weight=.02, slope=0.;
    for(int i=0;i<6;i++){
      if(i>=lampCount)break;
      Emitter light=lamps[i];
      vec3 toLamp=light.origin-vPosition;
      float range=max(.002,dot(toLamp,toLamp));
      vec3 l=toLamp*inversesqrt(range);
      float y=dot(light.radiance,vec3(.2126,.7152,.0722));
      float incident=emission(light,l)*y*max(0.,dot(normal,l))/range;
      slope+=incident*dot(finish.slope,reliefDirection(light,vPosition,normal));
      weight+=incident;
    }
    normal*=finish.pigment*(1.+clamp(slope/weight,-.17,.17));
  }
  gl_FragColor=vec4(normal,vPosition.z);
}

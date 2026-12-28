// A witness well inside the plaster between a point and the camera
// excludes that point from all light work. Missing a hidden vertex costs
// a few more samples, but a false occlusion can make a silhouette pop.
// -7 mm is over 3x the longest final edge and >4 field voxels deep.
uniform sampler2D positionGrid;
float witness(vec3 origin, vec3 direction, float distance, float endT) {
  // Macro shots may put the lens closer than the last sample. Geometry
  // behind the lens cannot occlude a vertex in front of it.
  if(distance>=endT)return 1.;
  vec3 uvw=(origin+distance*direction-volumeMin)/extent;
  if(any(lessThan(uvw,vec3(0.)))||any(greaterThan(uvw,vec3(1.))))return 1.;
  return textureLod(volume,uvw,0.).r;
}
void main() {
  vec3 p=texelFetch(positionGrid,ivec2(gl_FragCoord.xy),0).xyz;
  vec3 ray=modelPoint(cameraPosition)-p;
  float endT=length(ray);
  vec3 d=ray/max(endT,1.e-7);
  float nearPair=min(witness(p,d,.014,endT),witness(p,d,.034,endT));
  float farPair=min(witness(p,d,.080,endT),witness(p,d,.16,endT));
  gl_FragColor=vec4(step(92./255.,min(nearPair,farPair)));
}

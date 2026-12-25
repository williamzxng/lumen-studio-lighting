// A witness well inside the plaster between a point and the camera
// excludes that point from all light work. Missing a hidden vertex costs
// a few more samples, but a false occlusion can make a silhouette pop.
// -7 mm is over 3x the longest final edge and >4 field voxels deep.
uniform sampler2D positionGrid;
float witness(vec3 origin, vec3 direction, float distance) {
  return textureLod(volume,(origin+distance*direction-volumeMin)/extent,0.).r;
}
void main() {
  vec3 p=texelFetch(positionGrid,ivec2(gl_FragCoord.xy),0).xyz;
  vec3 d=normalize(inverseTurn*cameraPosition-p);
  float nearPair=min(witness(p,d,.014),witness(p,d,.034));
  float farPair=min(witness(p,d,.080),witness(p,d,.16));
  gl_FragColor=vec4(step(92./255.,min(nearPair,farPair)));
}

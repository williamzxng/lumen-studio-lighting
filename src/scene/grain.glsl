// Surface relief for live and final images. Project a volumetric height
// gradient onto the actual tangent plane (surface-gradient bump mapping).
// The origin, scale and orientation live with the cast, not the camera.
precision highp sampler3D;
uniform sampler3D grainField;
uniform float pixelCone;
struct CastFinish {
  vec3 slope;
  float pigment;
  float gloss;
};
CastFinish castFinish(vec3 p,vec3 normal,vec3 view,float ao,vec2 reliefBands){
  // Project the pixel cone onto the tangent plane. The interpolants use
  // MSAA centroids, so screen derivatives fluctuate near tiny triangle edges.
  // A continuous footprint keeps the grain still as these edges cross a pixel.
  float footprint=pixelCone/(gl_FragCoord.w*max(.055,abs(dot(normal,view))));
  float medium=1.-smoothstep(.0011,.0033,footprint);
  float fine=1.-smoothstep(.00034,.00104,footprint);
  float closeUp=1.-smoothstep(.00016,.00057,footprint);
  vec4 chalk=texture(grainField,p*6.34)-.5;
  // Rotate the sampling lattice between scales, then rotate the derivatives
  // back. This avoids long rows of pores on a nearly planar cheek.
  const mat3 turn=mat3(.36,.8,.48, -.48,.6,-.64, -.8,0.,.6);
  vec4 pore=texture(grainField,turn*p*18.57+vec3(.64,.09,.71))-.5;
  vec4 crystal=texture(grainField,transpose(turn)*p*39.61+vec3(.51,.73,.32))-.5;
  float cloud=texture(grainField,p*.876).w-.5;
  // Moulded ridges have a slightly smoother finish than the protected hollows.
  float relief=clamp(ao+.23*reliefBands.x+.28*reliefBands.y-.89,-.6,.48);
  float wear=smoothstep(-.04,.45,relief);
  float pits=smoothstep(.293,.465,-pore.a)*fine;
  vec3 slope=.077*chalk.xyz*medium+.142*(transpose(turn)*pore.xyz)*fine
             +.122*(turn*crystal.xyz)*closeUp;
  slope=transpose(inverseTurn)*slope;
  slope=(dot(normal,slope)*normal-slope)*(1.14-.32*wear+.48*pits);
  float tooth=.045*chalk.w*medium+.062*cloud+.041*pore.w*fine+.043*crystal.w*closeUp;
  float colour=1.+tooth+.174*relief-.069*pits;
  float lustre=1.+.23*chalk.w*medium+.20*pore.w*fine+.15*wear-.15*pits;
  return CastFinish(slope,colour,lustre);
}

precision highp sampler3D;
uniform sampler3D displayLut;
uniform float exposure;
uniform float monochrome;
float luma(vec3 v){return dot(v,vec3(.2126,.7152,.0722));}
vec3 displayColour(vec3 c){
  // Log shaper, half-texel offset, then Blender AgX and its contrast look.
  vec3 logRGB=clamp(log2(1.+max(vec3(0.),c)*exp2(8.+.55+exposure))/14.,0.,1.);
  vec3 display=texture(displayLut,(logRGB*47.+.5)/48.).rgb;
  // Film print contrast around middle grey. Keep black pinned and
  // compress the top end softly while retaining saturated lighting.
  float light=luma(display);
  display+=.48*display*(1.-display)*(light-.47);
  float saturation=1.11;
  display=mix(vec3(luma(display)),display,saturation);
  return display;
}

// Preserve the luminance of the final sRGB pixel, including gamut clipping,
// coloured bounce, exposure and the film curve. No separate monochrome grade.
vec3 displayValue(vec3 rgb){
  if(monochrome<=0.)return rgb;
  vec3 c=clamp(rgb,0.,1.);
  vec3 linearRGB=mix(pow((c+.055)/1.055,vec3(2.4)),c/12.92,lessThanEqual(c,vec3(.04045)));
  vec3 value=mix(linearRGB,vec3(luma(linearRGB)),monochrome);
  return mix(1.055*pow(value,vec3(1./2.4))-.055,value*12.92,lessThanEqual(value,vec3(.0031308)));
}

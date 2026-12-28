uniform sampler2D raw;
uniform vec2 tileOffset;
uniform float seatSize;
// The broad kernel suppresses sampling noise. Blend in a small tent
// at contact based on the proportion of occluded energy from nearby hits.
// Both kernels sum to 16, preserving the relative brightness of each tap.
void main(){
  vec3 sum=vec3(0.),narrow=vec3(0.);
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
    vec2 tap=clamp(gl_FragCoord.xy+vec2(x,y),tileOffset+.5,tileOffset+seatSize-.5);
    float weight=(abs(x)==2?.5:1.)*(abs(y)==2?.5:1.);
    vec3 sampleData=texelFetch(raw,ivec2(tap),0).xyz;
    sum+=sampleData*weight;
    narrow+=sampleData*max(0.,2.-abs(float(x)))*max(0.,2.-abs(float(y)));
  }
  float contact=clamp(sum.z/max(.0001,sum.y-sum.x),0.,1.);
  gl_FragColor=vec4(mix(sum.xy,narrow.xy,contact)/16.,contact,1.);
}

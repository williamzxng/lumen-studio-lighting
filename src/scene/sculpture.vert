attribute vec3 color;
uniform sampler2D transport;
uniform sampler2D visibleGrid;
uniform vec2 tileSize;
centroid varying vec3 vPosition;
centroid varying vec3 vNormal;
centroid varying float vAO;
centroid varying vec2 vRelief;
centroid varying vec3 diffuse;
centroid varying vec3 specular;
centroid varying mat3 irradiationSlope;
void main(){
  vPosition=(modelMatrix*vec4(position,1.)).xyz;
  vNormal=mat3(modelMatrix)*normal;
  vAO=color.x;
  vRelief=color.yz*2.-1.;
  gl_Position=projectionMatrix*viewMatrix*vec4(vPosition,1.);
  diffuse=vec3(0.);
  specular=vec3(0.);
  irradiationSlope=mat3(0.);
  int key=gl_VertexID;
  ivec2 coord=ivec2(((key&8128)>>3)+(key&7),((key>>13)<<3)+((key&56)>>3));
  // Hidden points already have zero transport in every light tile.
  // Avoid reading all the tiles and evaluating their surface gradients.
  if(texelFetch(visibleGrid,coord,0).x<.5)return;
  for(int i=0;i<6;i++){
    if(i>=lampCount)break;
    vec2 energy=texelFetch(transport,coord+ivec2(i%3,i/3)*ivec2(tileSize),0).xy;
    vec3 incident=energy.x*lamps[i].radiance;
    // A differential for each colour channel, weighted by visibility.
    // A blocked source must not put its grain or tint on the cast.
    irradiationSlope+=outerProduct(incident,reliefDirection(lamps[i],vPosition,vNormal));
    diffuse+=incident;
    specular+=energy.y*lamps[i].radiance;
  }
}

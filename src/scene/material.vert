#ifdef ORIGINAL
attribute vec2 glbUV1;
attribute vec3 glbTint;
varying vec4 materialUV;
varying vec3 materialTint;
void materialVertex() {
  materialUV=vec4(uv,glbUV1);
  materialTint=glbTint;
}
#else
void materialVertex() {}
#endif

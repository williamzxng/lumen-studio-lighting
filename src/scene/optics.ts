// All distances on the textile are in fractions of its height. In particular,
// a folded hem has the same physical width on the short and long edges of a
// stripbox. Use derivatives to integrate narrow lines over the pixel footprint.
export const textileShader = /* glsl */ `
  float fibreBand(float distance, float width, float pixel) {
    float support=max(pixel,width);
    float area=width/support;
    return area*(1.-smoothstep(support*.32,support,abs(distance)));
  }
  float flax(vec2 point){
    vec3 q=fract(point.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z)-.5;
  }
  float clothVariation(vec2 p){
    vec2 i=floor(p), f=fract(p);
    vec2 u=f*f*(3.-2.*f);
    return mix(mix(flax(i),flax(i+vec2(1.,0.)),u.x),
               mix(flax(i+vec2(0.,1.)),flax(i+1.),u.x),u.y);
  }
  // Distance to the hem, distance along it, and distance to a corner stay.
  // Work in a folded octant so adjacent faces meet without an atlas seam.
  vec3 tailoring(vec2 p,float aspect, bool octagonal) {
    vec2 a=abs(p);
    if(octagonal) {
      float hi=max(a.x,a.y), lo=min(a.x,a.y);
      float along=min(lo,(hi-lo)*.70710678);
      return vec3(.5-max(hi,(hi+lo)*.70710678),along,abs(.38268343*hi-.92387953*lo));
    }
    vec2 gap=(.5-a)*vec2(aspect,1.);
    return vec3(min(gap.x,gap.y),gap.x<gap.y?p.y:p.x*aspect,abs(a.x-a.y)*aspect);
  }
  // Thin overlapping layers at the border attenuate more light than the
  // stretched centre. Short puckers at the stitches merge into broad folds.
  float canvasTransmission(vec2 p, float aspect, bool octagonal) {
    vec2 q=p*vec2(aspect,1.);
    vec2 fw=fwidth(q);
    float pixel=max(.0001,max(fw.x,fw.y));
    vec3 cut=tailoring(p,aspect,octagonal);
    float d=cut.x;
    float pitch=cut.y;
    float edgePixel=clamp(fwidth(d),.0001,.04);
    float warp=clothVariation(q*vec2(5.,7.));
    float rumple=clothVariation(q*vec2(37.,29.));
    float gather=clothVariation(q*vec2(93.,85.))*(1.-smoothstep(.003,.012,pixel));
    float crease=abs(cut.z+.022*warp);
    float reach=aspect<.5?.091:octagonal?.155:.2;
    float pull=(1.-smoothstep(.0,reach,d))*smoothstep(0.,.046,d+.013);
    float ridge=exp(-crease*(58.+50.*rumple));
    float dart=exp(-abs(crease-.025-.02*warp)*75.);
    float shadow=(.49*ridge-.19*dart)*pull;
    float folds=exp(-13.*d)*(.23*rumple+.13*gather+.13*warp);
    float hem=d+.0019*rumple+.0008*gather;
    float width=aspect<.5?.014:.0205;
    float seam=hem-width;
    float turn=1.-smoothstep(-edgePixel*.6,edgePixel*.6,seam);
    float basting=cos(703.*pitch)*(1.-smoothstep(.001,.005,pixel));
    float thread=fibreBand(seam+.003,.0016,edgePixel)*(.34+.17*basting);
    thread+=.25*fibreBand(seam-.0005,.0013,edgePixel);
    float piping=.23*fibreBand(seam-.003,.0023,edgePixel);
    float binding=1.-.47*turn-.46*exp(-max(hem,0.)*140.);
    float threadLight=1.-thread+piping;
    vec2 loom=q*vec2(1580.,1730.)+warp;
    float weave=sin(loom.x)*cos(loom.y)*(1.-smoothstep(.0006,.0024,pixel));
    float fibre= .056*weave+.02*rumple+.028*gather+.06*warp;
    return max(.05,binding*threadLight*(1.+folds+fibre-shadow));
  }
`

// Geometry, halo and control display share a material. The mechanical parts are
// separate from the luminous area, so none of this changes photometric size.
export const opticalShader = /* glsl */ `
  ${textileShader}
  vec3 reflectiveLining(vec2 p, vec3 gel, vec3 ray) {
    // Irregular creases in silver fabric, compressed at the corner seams.
    float s=p.x, v=p.y;
    vec2 fw=fwidth(p);
    float fold=clothVariation(vec2(s*17.,v*1.5));
    float crinkle=clothVariation(vec2(s*90.,v*5.));
    float weave=clothVariation(vec2(s*220.,v*8.))*(1.-smoothstep(.002,.01,fw.x));
    float glint=.54+.41*ray.y-.19*ray.x+.23*fold;
    float reflection=exp(-45.*(v-glint)*(v-glint));
    float twist=(crinkle*.40+weave*.41+fold*.54)*(1.-smoothstep(.09,.66,fw.y))
      *(1.-smoothstep(.015,.12,fw.x));
    float ends=smoothstep(.0,.095,min(s,1.-s));
    float roll=fibreBand(v-.113,.066,fw.y);
    float shade=.51+.49*ends;
    float falloff=1.-smoothstep(.3,1.15,v);
    vec3 lining=gel*(.094+.38*falloff)+vec3(.04,.045,.056);
    return lining*shade*max(.18,.59+.49*reflection+twist+.63*roll)*(.15+.85*falloff);
  }
  vec3 silk(vec2 p,float incidence, vec3 light){
    bool octagonal=optic==4;
    float aspect=optic==5?.29:octagonal?1.:.82;
    float transmission=canvasTransmission(p,aspect,octagonal);
    float rim=1.-smoothstep(.0,.064,tailoring(p,aspect,octagonal).x);
    vec2 q=p*vec2(octagonal?1.:aspect,.96);
    // The smaller inner baffle softens the central hot spot. Its reflection
    // in the foil also illuminates the corners of a long strip modifier.
    float core=exp(-dot(q,q)*12.);
    float skirt=.82+.34*core-.23*rim;
    // When switched off, retain the reflected light of the diffuser itself.
    if(powerMeter.w==0.) return vec3(.093,.098,.109)*(.94+.28*p.y)*transmission;
    vec3 textile=light*transmission*(.56+.44*incidence)*skirt;
    return textile+vec3(.016,.018,.022)*(1.-.45*incidence)*transmission;
  }
  vec3 fresnelGlass(vec2 p, float incidence, vec3 light, vec3 reflected){
    vec2 uv=p*9.18;
    float r=length(uv);
    float z=max(.0,r-.149);
    float pitch=z*10.4;
    float pixel=max(.0001,fwidth(r));
    float resolved=1.-smoothstep(.23,.6,pixel*10.4);
    // A smooth central bull's-eye, surrounded by stepped annular prisms.
    float stepAt=fract(pitch);
    float iris=smoothstep(.145-pixel,.163+pixel,r);
    float shadow=smoothstep(.58,.91,stepAt)*(1.-smoothstep(.91,1.,stepAt));
    float glint=fibreBand(stepAt-.11,.115,pixel*8.);
    float direction=(uv.x*.86+uv.y*.5)/max(.16,r);
    float reflection=clamp(direction*.72+reflected.x*.58,.0,1.);
    float rings=.58+iris*resolved*(.14-.24*stepAt-.445*shadow+.84*glint);
    float hot=exp(-dot(uv,uv)*9.8);
    float stop=1.-.62*smoothstep(.79,.96,r);
    vec3 glass=light*(rings+.52*hot)*stop;
    glass+=vec3(.31,.37,.42)*(.031+.7*pow(reflection,6.)*(.27+glint*resolved)*iris
              +.56*(1.-incidence)*(1.-incidence));
    glass*=1.-.42*fibreBand(r-.148,.009,pixel);
    return glass;
  }
  vec3 ledArray(vec2 p,vec3 light,vec3 reflection){
    vec2 grid=vec2(24.,16.);
    vec2 q=p*grid;
    vec2 fw=max(fwidth(q),vec2(.001));
    vec2 wall=(.5-abs(p))*vec2(1.,.65);
    float gap=min(wall.x,wall.y);
    float inset=smoothstep(.004,.037,gap);
    // Frosted cover over a bed of individual recessed collimators. Once the
    // grid is subpixel, blend to its average energy to prevent moire.
    float footprint=max(fw.x,fw.y);
    float resolve=1.-smoothstep(.15,.56,footprint);
    vec2 st=fract(q)-.5;
    float r2=dot(st,st);
    float diode=exp(-r2*17.);
    float rim=fibreBand(r2-.109,.019,footprint*.52);
    float beam=.675+resolve*(.76*diode-.18*rim-.119);
    vec2 block=abs(fract(q/8.)-.5);
    float seam=1.-smoothstep(.464,.53,max(block.x,block.y));
    float slab=mix(1.,.949+.051*seam,1.-smoothstep(.38,1.45,footprint));
    float lens=.038*exp(-pow(abs(3.*(reflection.x+reflection.y*.42)-.58),2.));
    return light*beam*slab*(.32+.68*inset)+vec3(.88,.95,1.)*lens;
  }
  vec3 opal(vec3 p,float incidence,vec3 light,vec3 reflected,bool bulb) {
    // Broad reflection ribbons in frosted glass, with a cooler transmission
    // at grazing angles and a gradual falloff into the opaque socket.
    vec2 q=reflected.xy;
    float edge=(1.-incidence);
    float ribbon=exp(-130.*(q.x+.51)*(q.x+.51))*(.58-.28*q.y);
    // Mask off the rear hemisphere. A reflected window should appear
    // only once on a convex bulb, never as a ring round the socket.
    float window=smoothstep(.0,.52,reflected.z);
    if(bulb) ribbon*=window*smoothstep(-.4,.46,q.y);
    float glint=window*exp(-38.*dot(q-vec2(.4,.55),q-vec2(.4,.55)));
    float stop=bulb?1.-smoothstep(.085,.515,p.z):1.-smoothstep(.391,.469,abs(p.y));
    float bloom=bulb?exp(-7.*(p.z+.028)*(p.z+.028)):1.-smoothstep(.05,.92,p.z+.5);
    float skin=.074+.48*incidence+.17*bloom;
    skin*=bulb?1.:.87+.13*smoothstep(.17,.87,incidence);
    vec3 glass=light*skin*(.27+.73*stop);
    float bevel=edge*edge;
    return glass+vec3(.76,.85,1.)*(.015+.075*bevel+.24*ribbon+.37*glint);
  }
`

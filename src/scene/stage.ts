import { hasOriginal, originalPass } from './materials'
import materialVertex from './material.vert?raw'
import materialGLSL from './material.glsl?raw'
import pbr from './pbr.glsl?raw'
import * as T from 'three'
import { extendPaper, release, surround, pedestalGeometry } from './model'
import { frameCamera, placeSubject, placePodium } from './frameCamera'
import { type Rig } from '../lighting.ts'
import { lightingUniforms } from './emitters'
import shared from './light.glsl?raw'
import display from './display.glsl?raw'
import miniature from './miniature.glsl?raw'

export const studioBackground = new T.Color('#17191f')

// The work lights belong only to the layout camera. Bake the large ceiling
// silk and thin edge sources into one static reflection map so the knobs,
// lenses and satin stands read as the camera moves. No extra scene lights.
export function studioReflections(renderer: T.WebGLRenderer) {
  const room = new T.Scene()
  room.background = new T.Color().setRGB(0.035, 0.04, 0.052)
  function strip(x: number, y: number, z: number, w: number, h: number, tint: number, power: number) {
    // A silk panel is hottest near its centre and falls off at the stitched
    // edges. Bake that gradient into the room once, before prefiltering it.
    const silk = new T.PlaneGeometry(w, h, 10, 12)
    const uv = silk.getAttribute('uv')
    const field = new T.BufferAttribute(new Float32Array(uv.count * 3), 3)
    for (let i = 0; i < uv.count; i++) {
      const u = (uv.getX(i) - 0.46) * 2
      const v = (uv.getY(i) - 0.57) * 2
      const value = 0.44 + 0.67 * Math.exp(-1.6 * u * u - 0.73 * v * v)
      field.setXYZ(i, value, value, value)
    }
    silk.setAttribute('color', field)
    const panel = new T.Mesh(
      silk,
      new T.MeshBasicMaterial({
        color: new T.Color(tint).multiplyScalar(power),
        vertexColors: true,
        side: T.DoubleSide,
        toneMapped: false,
      }),
    )
    panel.position.set(x, y, z)
    panel.lookAt(0, 0, 0)
    room.add(panel)
  }
  strip(-1, 4, 0.6, 4.8, 2.4, 0xfff5e8, 2.4)
  strip(-3, 1, 1.8, 1.3, 3.5, 0xffefda, 4.8)
  strip(2.8, 1, 2, 0.9, 3.5, 0xe0eaff, 4.0)
  strip(1.8, 1, -3, 2.8, 0.9, 0xd0dfff, 5.3)
  strip(-2, 0.65, -3, 0.82, 3.25, 0xdbe6ff, 6.2)
  strip(0.6, 0.5, 3.75, 0.76, 2.35, 0xfff8ec, 1.95)
  strip(0, -3, 0.1, 5.6, 5.6, 0xe3e6ed, 0.16)
  const generator = new T.PMREMGenerator(renderer)
  const target = generator.fromScene(room, 0.018, 0.1, 12, { size: 128 })
  generator.dispose()
  release(room)
  return target
}

export function setUniforms() {
  return {
    ...lightingUniforms(),
    displayLut: { value: null as T.Data3DTexture | null },
    exposure: { value: 0 },
    monochrome: { value: 0 },
    emptySet: { value: false },
  }
}
type SetUniforms = ReturnType<typeof setUniforms>
function illuminate(shader: T.WebGLProgramParametersWithUniforms, uniforms: SetUniforms, cast: boolean) {
  Object.assign(shader.uniforms, uniforms)
  shader.vertexShader =
    'varying vec3 setPoint, setNormal; varying float setAO;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      setPoint=(modelMatrix*vec4(transformed,1.)).xyz;
      setNormal=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));
      setAO=${cast ? 'color.r' : '1.'};
    `,
    )
  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    (cast ? '#define MINI_CAST\n' : '') + shared + display + miniature + '\nvoid main() {',
  )
}

// Use the same sampled finish for the tripod screen, the studio and its
// translucent foreground cutaway. The studio keeps its existing depth bias.
function originalSubject(g: T.BufferGeometry, uniforms: SetUniforms, studio = false, overlay = false) {
  if (!hasOriginal(g)) return
  const pass = new T.ShaderMaterial({
    uniforms,
    defines: { MINI_CAST: 1 },
    transparent: overlay,
    depthWrite: !overlay,
    depthFunc: overlay ? T.EqualDepth : T.LessEqualDepth,
    vertexShader:
      materialVertex +
      `
      attribute vec3 color;
      varying vec3 setPoint,setNormal;
      varying float setAO;
      void main(){
        materialVertex();
        setPoint=(modelMatrix*vec4(position,1.)).xyz;
        setNormal=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));
        setAO=color.r;
        gl_Position=projectionMatrix*viewMatrix*vec4(setPoint,1.);
        ${overlay ? 'gl_Position.z=(gl_Position.z-gl_Position.w)*.5;' : ''}
      }`,
    fragmentShader:
      shared +
      display +
      materialGLSL +
      pbr +
      miniature +
      `
      uniform bool emptySet;
      void main(){
        vec3 colour=studioExposure();
        ${studio ? 'if(emptySet)colour+=glbBase*.19;' : ''}
        gl_FragColor=vec4(displayValue(colour),${overlay ? '.91' : '1.'});
      }`,
  })
  return originalPass(g, pass)
}

// Keep the flip-out screen entirely on the studio GPU. Draw only the three
// photographic surfaces, once per changed pose, before the studio pass.
// The wider gate includes the whole cast even on narrow portrait layouts.
export class CameraFeed {
  readonly target = new T.WebGLRenderTarget(256, 150, {
    samples: 4,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  private camera = new T.PerspectiveCamera(23.4, 256 / 150, 0.1, 20)
  private scene = new T.Scene()
  private head?: T.Mesh
  private clay?: T.ShaderMaterial
  private original?: T.ShaderMaterial[]
  private wall: T.Mesh
  private dirty = true
  private subjectRig?: Rig
  private uniforms: SetUniforms

  constructor(uniforms: SetUniforms) {
    this.uniforms = uniforms
    this.wall = new T.Mesh(surround(), this.surface('paper'))
    this.wall.add(new T.Mesh(pedestalGeometry('monitor'), this.surface('base')))
    this.scene.add(this.wall)
  }

  private surface(type: 'paper' | 'cast' | 'base') {
    return new T.ShaderMaterial({
      uniforms: this.uniforms,
      defines: type === 'cast' ? { MINI_CAST: 1 } : type === 'base' ? { MINI_BASE: 1 } : {},
      vertexShader: `
        varying vec3 setPoint, setNormal;
        varying float setAO;
        attribute vec3 color;
        void main(){
          setPoint=(modelMatrix*vec4(position,1.)).xyz;
          setNormal=mat3(modelMatrix)*(normal/vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz)));
          setAO=${type === 'cast' ? 'color.r' : '1.'};
          gl_Position=projectionMatrix*viewMatrix*vec4(setPoint,1.);
        }`,
      fragmentShader:
        shared +
        display +
        miniature +
        '\nvoid main(){gl_FragColor=vec4(displayValue(studioExposure()),1.);}',
    })
  }

  mount(geometry: T.BufferGeometry) {
    if (!this.head) {
      this.clay = this.surface('cast')
      this.head = new T.Mesh(geometry, this.clay)
      this.scene.add(this.head)
    }
    this.head.geometry = geometry
    this.original = originalSubject(geometry, this.uniforms)
    this.head.material = this.subjectRig?.modelOriginal && this.original ? this.original : this.clay!
    if (this.subjectRig) placeSubject(this.head, this.subjectRig)
    this.dirty = true
  }
  update(rig: Rig) {
    frameCamera(this.camera, rig, rig.cameraAngle ?? 0, 1, 23.4)
    placePodium(this.wall.children[0], rig)
    this.wall.rotation.y = T.MathUtils.degToRad(rig.sceneTurn ?? 0)
    extendPaper(
      this.wall,
      this.camera,
      this.uniforms.paperExtension.value,
      this.uniforms.paperSpread.value,
    )
    this.subjectRig = rig
    if (this.head) {
      this.head.material = rig.modelOriginal && this.original ? this.original : this.clay!
      placeSubject(this.head, rig)
    }
    this.dirty = true
    return this.camera.quaternion
  }
  render(r: T.WebGLRenderer) {
    if (!this.dirty || !this.head) return
    const original = r.getRenderTarget()
    r.setRenderTarget(this.target)
    r.render(this.scene, this.camera)
    r.setRenderTarget(original)
    this.dirty = false
  }
  restore() {
    this.dirty = true
  }
  dispose() {
    // The cast geometry is shared with the main studio.
    if (this.head) {
      this.scene.remove(this.head)
      this.clay?.dispose()
    }
    release(this.scene)
    this.target.dispose()
  }
}

// Darken only the distant sweep. Camera fog would also obscure the lights,
// labels and subject on zooming out. Work in display colour to match the
// solid clear colour even when the physical lights or exposure change.
export function stageMaterial(uniforms: SetUniforms, cove = false) {
  const material = new T.MeshStandardMaterial({
    roughness: 0.82,
    color: 0x353941,
    envMapIntensity: 0.12,
    transparent: cove,
    depthWrite: !cove,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.isCove = { value: cove }
    shader.uniforms.stageColour = { value: studioBackground.clone().convertLinearToSRGB() }
    illuminate(shader, uniforms, false)
    shader.fragmentShader =
      'uniform vec3 stageColour; uniform bool isCove;\n' +
      shader.fragmentShader.replace(
        '#include <fog_fragment>',
        /* glsl */ `
        vec3 vSet=inverseSet*setPoint;
        // Only the layout fade uses room-relative coordinates. Compute
        // illumination from setPoint in metres, even at maximum spacing.
        vSet.xz/=paperSpread;
        // Retain a subdued work light on the floor so dark rigs can be
        // edited and stand shadows still anchor the equipment.
        vec3 paper=studioExposure();
        float work=mix(.56,.105,smoothstep(.0,1.05,vSet.y));
        gl_FragColor.rgb=paper*(1.-work*.6)+work*gl_FragColor.rgb;
        // The rear return recedes when looking from behind or straight down.
        float front=smoothstep(-.25,4.,(inverseSet*cameraPosition).z/paperSpread);
        // The wall is a separate return. The continuous floor remains
        // under the camera even when it travels behind the paper.
        float back=1.-smoothstep(2.58,3.6,-vSet.z);
        if(isCove)gl_FragColor.a*=front;
        float side=1.-smoothstep(1.12,3.4,abs(vSet.x));
        float forward=1.-smoothstep(1.92,4.15,vSet.z);
        float up=1.-smoothstep(1.,3.15,vSet.y);
        float edge=side*forward*up*back;
        float r=length(vec2(vSet.x,vSet.z*.91));
        edge*=1.-.52*smoothstep(1.12,3.73,r)*(1.-smoothstep(.0,1.1,vSet.y));
        edge=mix(1.-smoothstep(1.27,3.63,r),edge,front);
        gl_FragColor.rgb=displayValue(mix(stageColour,gl_FragColor.rgb,edge));
      `,
      )
  }
  return material
}

export function pedestalMaterial(uniforms: SetUniforms) {
  const material = new T.MeshStandardMaterial({
    color: uniforms.basePaint.value,
    roughness: 0.48,
    metalness: 0,
  })
  material.onBeforeCompile = (shader) => {
    illuminate(shader, uniforms, false)
    shader.fragmentShader =
      '#define MINI_BASE\n' +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        `#include <colorspace_fragment>
      gl_FragColor.rgb = displayValue(mix(studioExposure(), gl_FragColor.rgb, .14));`,
      )
  }
  return material
}

// Keep the actual subject legible when orbiting behind the back of a light.
// An extra depth-only draw keeps just the front of David. Blending the same
// lit surface over itself leaves a clear view unchanged. Where gear overlaps,
// both silhouettes remain visible, with no camera-distance opacity threshold.
export function studioSubject(geometry: T.BufferGeometry, uniforms: SetUniforms) {
  const surface = (overlay: boolean): T.Mesh => {
    const material = new T.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      transparent: overlay,
      opacity: overlay ? 0.91 : 1,
      depthWrite: !overlay,
      depthFunc: overlay ? T.EqualDepth : T.LessEqualDepth,
    })
    material.onBeforeCompile = (shader) => {
      illuminate(shader, uniforms, true)
      if (overlay) shader.vertexShader = frontLayer(shader.vertexShader)
      // With an empty rig, keep the layout model readable under a dim
      // work light. The photograph and the tripod monitor stay unlit.
      shader.fragmentShader =
        'uniform bool emptySet;\n' +
        shader.fragmentShader.replace(
          '#include <colorspace_fragment>',
          `gl_FragColor.rgb=studioExposure();
         if(emptySet){
           float light=.19+.22*max(0.,dot(normalize(setNormal),normalize(vec3(-.4,.8,.52))));
           gl_FragColor.rgb=vec3(.94,.96,1.)*light*(.42+.58*setAO);
         }
         gl_FragColor.rgb=displayValue(gl_FragColor.rgb);`,
        )
    }
    material.customProgramCacheKey = () => (overlay ? 'subject-overlay' : 'subject')
    const mesh = new T.Mesh(geometry, material)
    mesh.receiveShadow = true
    mesh.castShadow = !overlay
    return mesh
  }
  const head = surface(false)
  const depth = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
    }),
  )
  depth.material.onBeforeCompile = (shader) => {
    shader.vertexShader = frontLayer(shader.vertexShader)
  }
  depth.renderOrder = -2
  const overlay = surface(true)
  overlay.renderOrder = -1
  const cutaway = new T.Group()
  // A narrow feather on the foreground equipment gives the face a quiet
  // separation line. Test against the original depth so it never casts a
  // dark outline on the floor or a wall behind the subject.
  for (const [width, alpha] of [
    [0.049, 0.07],
    [0.029, 0.13],
    [0.013, 0.18],
  ]) {
    const edge = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        uniforms: { width: { value: width }, alpha: { value: alpha } },
        vertexShader: `
        uniform float width;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          p.xyz+=normalMatrix*normal*width;
          vec4 clip=projectionMatrix*p;
          vec4 bias=projectionMatrix*(p+vec4(0.,0.,.43,0.));
          clip.z=clip.w*bias.z/bias.w;
          gl_Position=clip;
        }`,
        fragmentShader: `
        uniform float alpha;
        void main(){gl_FragColor=vec4(.067,.072,.085,alpha);}`,
        transparent: true,
        depthWrite: false,
        side: T.BackSide,
        depthFunc: T.GreaterDepth,
      }),
    )
    edge.renderOrder = -3
    cutaway.add(edge)
  }
  cutaway.add(depth, overlay)
  head.add(cutaway)
  const clay = head.material,
    clayOverlay = overlay.material
  let original: T.ShaderMaterial[] | undefined
  let over: T.ShaderMaterial[] | undefined
  function finish(useOriginal: boolean) {
    head.material = useOriginal && original ? original : clay
    overlay.material = useOriginal && over ? over : clayOverlay
  }
  function mount(g: T.BufferGeometry) {
    head.traverse((part) => {
      if (part instanceof T.Mesh) part.geometry = g
    })
    original = originalSubject(g, uniforms, true)
    over = originalSubject(g, uniforms, true, true)
    finish(uniforms.useMaterials.value)
  }
  mount(geometry)
  return Object.assign(head, { cutaway, finish, mount })
}

function frontLayer(shader: string) {
  return shader.replace(
    '#include <project_vertex>',
    `#include <project_vertex>
    gl_Position.z = (gl_Position.z - gl_Position.w)*.5;`,
  )
}

// A quiet shaft from the selected emitter makes its aim clear. Restrict the
// volume to the space between the lamp face and the point it is lighting.
export function aimBeam() {
  const g = new T.CylinderGeometry(1, 1, 1, 40, 1, true)
  g.translate(0, 0.5, 0)
  g.rotateX(Math.PI / 2)
  const material = new T.ShaderMaterial({
    uniforms: {
      tint: { value: new T.Color() },
      energy: { value: 0 },
      shape: { value: new T.Vector3() },
    },
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform vec3 shape;
      varying float u,fade;
      void main(){
        u=position.z;
        vec2 scale=mix(shape.xy,vec2(shape.z),u);
        vec3 p=vec3(position.xy*scale,u);
        vec3 view=(modelViewMatrix*vec4(p,1.)).xyz;
        vec3 N=normalize(normalMatrix*vec3(position.xy/scale,dot(shape.xy-shape.zz,position.xy*position.xy)));
        fade=abs(dot(normalize(view),N));
        gl_Position=projectionMatrix*vec4(view,1.);
      }`,
    fragmentShader: `
      varying float u,fade;
      uniform float energy;
      uniform vec3 tint;
      void main(){
        float a=smoothstep(.01,.1,u)*(1.-smoothstep(.06,1.,u))*smoothstep(0.,.86,fade);
        gl_FragColor=vec4(tint,energy*a);
      }`,
  })
  const beam = new T.Mesh(g, material)
  beam.renderOrder = 2
  beam.frustumCulled = false
  beam.visible = false
  return beam
}

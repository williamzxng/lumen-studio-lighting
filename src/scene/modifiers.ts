import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Fixture } from '../lighting.ts'
import { opticalShader, textileShader } from './optics.ts'
import { Parts, finishes as f, type Point } from './equipmentParts.ts'

const tau = Math.PI * 2

// One shader for every luminous surface. Fine grooves and diode spacing
// fade to their average once a pixel covers more than one feature.
export function emitterMaterial(type: Fixture, meter: T.Vector4) {
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
  const optics: Partial<Record<Fixture, number>> = {
    Fresnel: 1,
    'LED panel': 2,
    Tube: 3,
    'Bare bulb': 6,
    Stripbox: 5,
    Octabox: 4,
  }
  const varyings =
    'varying vec3 sourcePoint, reflectedRay; varying vec2 opticUv; varying float incidence;\n'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.optic = { value: optics[type] ?? 0 }
    shader.uniforms.powerMeter = { value: meter }
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
       // Rear display glass sits at .146 or .152, behind the tally ring at .1.
       sourcePoint=position;
       opticUv=uv;
       vec3 n=normalize(normalMatrix*normal), v=normalize(-mvPosition.xyz);
       incidence=dot(n, v);
       reflectedRay=reflect(-v,n);`,
      )
    shader.fragmentShader =
      varyings +
      /* glsl */ `uniform int optic;
      uniform vec4 powerMeter;
      ${opticalShader}
      // Only evaluate the nearest horizontal and vertical segments.
      float ledDigit(vec2 p,int glyph){
        vec2 q=abs(p);
        int h=q.y<1.08 ? 64 : (p.y>0. ? 1 : 8);
        int v=p.x>0. ? (p.y>0. ? 2 : 4) : (p.y>0. ? 32 : 16);
        float a=length(vec2(max(q.x-.88,0.),min(q.y,abs(q.y-2.16))));
        float b=length(vec2(q.x-1.12,max(abs(q.y-1.08)-.77,0.)));
        return min((glyph & h)==0 ? 9. : a,(glyph & v)==0 ? 9. : b)-.31;
      }
      vec3 readPower(vec2 coord, vec3 gel){
        // A percentage with a gel swatch above the ten-step power scale.
        vec2 p=coord*vec2(24.,9.);
        vec2 fw=max(fwidth(p),vec2(.01));
        float footprint=max(fw.x,fw.y);
        int slot=clamp(int((p.x-.5)*.25),0,3);
        vec2 cell=p-vec2(2.5+4.*float(slot),5.5);
        float stroke=ledDigit(cell,int(powerMeter[slot]));
        if(slot==3){
          float dots=abs(length(cell+vec2(.96,-1.12)*sign(cell.y))-.41)-.22;
          float slash=length(cell-vec2(1.,1.56)*clamp(dot(cell,vec2(.29,.454)),-1.,1.))-.22;
          stroke=min(dots,slash);
        }
        float mark=1.-smoothstep(-.47*footprint,.47*footprint,stroke);
        // At studio distance resolve tiny digits and ticks to their mean.
        vec2 pad=fw*.55;
        vec2 line=1.-smoothstep(vec2(7.5,2.5)-pad,vec2(7.5,2.5)+pad,abs(p-vec2(8.5,5.5)));
        float text=mix(mark,.26*line.x*line.y,smoothstep(.82,1.9,footprint));
        vec2 chip=1.-smoothstep(vec2(2.7,1.86)-pad,vec2(2.7,1.86)+pad,abs(p-vec2(20.3,5.5)));
        vec3 tint=gel/max(.001,max(gel.r,max(gel.g,gel.b)));
        float scale=(p.x-1.)/22.;
        float fill=1.-smoothstep(powerMeter.w-fw.x/44.,powerMeter.w+fw.x/44.,scale);
        float ticks=1.-smoothstep(.36,.44,abs(fract(scale*10.)-.5));
        float bar=(1.-smoothstep(.52-pad.y,.52+pad.y,abs(p.y-1.1))) * mix(ticks,.8,smoothstep(.4,1.6,fw.x));
        bar*=1.-smoothstep(11.-pad.x,11.+pad.x,abs(p.x-12.));
        return vec3(.006,.013,.023)+text*vec3(.75,.9,1.) + .66*chip.x*chip.y*tint
          +bar*mix(vec3(.04,.066,.09),vec3(.4,.68,.91),fill);
      }
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
       float edge=clamp(abs(incidence),0.,1.);
       if(optic==3||optic==6){
         diffuseColor.rgb=opal(sourcePoint,edge,diffuseColor.rgb,reflectedRay,optic==6);
       } else if(sourcePoint.z>.14){
         diffuseColor.rgb=readPower(opticUv,diffuseColor.rgb);
       } else if(opticUv.x<0.){
         diffuseColor.rgb=reflectiveLining(vec2(-opticUv.x-1.,opticUv.y),diffuseColor.rgb,reflectedRay);
       } else if(abs(sourcePoint.z)<.03){
         vec2 p=sourcePoint.xy;
         if(optic==1) diffuseColor.rgb=fresnelGlass(p,edge,diffuseColor.rgb,reflectedRay);
         else if(optic==2) diffuseColor.rgb=ledArray(p,diffuseColor.rgb,reflectedRay);
         else diffuseColor.rgb=silk(p,edge,diffuseColor.rgb);
       }`,
      )
  }
  return material
}

// Vertex falloff sells the recessed edge of the diffuser at a distance
// without sampling fine grids or textures that shimmer under orbit.
export function diffusion(g: T.BufferGeometry, brightness: (x: number, y: number, z: number) => number) {
  const positions = g.getAttribute('position')
  const colour = new T.BufferAttribute(new Float32Array(positions.count * 3), 3)
  for (let i = 0; i < positions.count; i++) {
    const v = brightness(positions.getX(i), positions.getY(i), positions.getZ(i))
    colour.setXYZ(i, v, v, v)
  }
  return g.setAttribute('color', colour)
}

function rectangularScreen(type?: Softbox) {
  const panel = new T.PlaneGeometry(1, 1, 12, 12)
  if (type) {
    // Concentrate samples at the retaining lip. A strip diffuser spreads
    // light more evenly across its narrow axis than along its length.
    const pos = panel.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const x = Math.sin(pos.getX(i) * Math.PI) * 0.5
      const y = Math.sin(pos.getY(i) * Math.PI) * 0.5
      // A slight bow leaves the diffuser anchored at the frame.
      pos.setXYZ(i, x, y, (type === 'Stripbox' ? -0.006 : -0.013) * (1 - 4 * x * x) * (1 - 4 * y * y))
    }
    panel.computeVertexNormals()
    return diffusion(panel, (x, y) => {
      const r = (type === 'Stripbox' ? 1.7 : 3.7) * x * x + 4.6 * y * y
      const edge = (2 * Math.max(Math.abs(x), Math.abs(y))) ** 18
      return (0.22 + Math.exp(-r)) * (1 - 0.56 * edge)
    })
  }
  return diffusion(panel, (x, y) => {
    const d = Math.max(Math.abs(x), Math.abs(y)) * 2
    return 1.16 - 0.89 * (x * x + y * y) - 0.43 * Math.pow(d, 10)
  })
}

function radialScreen(n: number, rows: [number, number][], center = 1, bow = 0) {
  const points = [0, 0, -bow],
    colours = [center, center, center],
    triangles: number[] = []
  rows.forEach(([r, v], row) => {
    const radius = r / (2 * Math.cos(Math.PI / n))
    for (let i = 0; i < n; i++) {
      const a = (tau * (i + 0.5)) / n
      points.push(radius * Math.cos(a), radius * Math.sin(a), -bow * (1 - r * r))
      colours.push(v, v, v)
      const j = 1 + n * row + i,
        k = 1 + n * row + ((i + 1) % n)
      if (row === 0) triangles.push(0, j, k)
      else triangles.push(j - n, j, k, k, k - n, j - n)
    }
  })
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colours, 3))
  g.setIndex(triangles)
  g.computeVertexNormals()
  return g
}

function ring(n: number, w: number, h: number, z: number): Point[] {
  const r = 0.5 / Math.cos(Math.PI / n)
  return Array.from({ length: n }, (_, i) => {
    const a = (tau * (i + 0.5)) / n
    return [r * w * Math.cos(a), r * h * Math.sin(a), z]
  })
}

// The raised sleeves over the stays and the stitched hem are part of
// the cloth mesh. No overlapping strips or thin lines to flicker on orbit.
const sleeve = [
  0, 0.012, 0.023, 0.038, 0.055, 0.104, 0.18, 0.29, 0.38, 0.5, 0.62, 0.71, 0.82, 0.896, 0.945, 0.962,
  0.977, 0.988, 1,
]
function skin(p: Parts, rings: Point[][], cloth: 'fabric' | 'binding' | 'fabricEdge') {
  const n = rings[0].length
  for (let i = 0; i < n; i++) {
    const points: number[] = []
    const indices: number[] = []
    const shade: number[] = []
    const j = (i + 1) % n
    const cuts = cloth === 'fabric' ? sleeve.length - 1 : cloth === 'binding' ? 4 : 1
    for (const [row, r] of rings.entries()) {
      const [ax, ay, z] = r[i],
        [bx, by] = r[j]
      const v = row / (rings.length - 1)
      for (let k = 0; k <= cuts; k++) {
        const u = cloth === 'fabric' ? sleeve[k] : k / cuts
        let scale = 1,
          brightness = 1
        if (cloth === 'fabric') {
          const edge = Math.min(k, cuts - k)
          const loose = Math.sin(v * Math.PI)
          const sweep = Math.sin(u * Math.PI)
          const side = i % 2 ? 1 : -1
          const bow = n === 4 ? 0.076 : 0.044
          const rib = [0.021, 0.024, 0.015, 0.008, -0.014, -0.01][edge] ?? 0
          // Pull from the corners towards the collar. Creases are broader
          // than the sleeve, and taper off where the cloth meets a stay.
          const fold = Math.cos(Math.PI * (5 * u + i * 0.37 + v * side * 0.72))
          const crease = Math.exp(-110 * (u - 0.18 - 0.12 * v) ** 2)
          scale += loose * (rib - sweep * (bow + 0.025 * fold + 0.036 * crease))
          const seam = [0.52, 1.82, 0.56, 0.42, 0.79, 1][edge] ?? 1
          brightness = seam * (1 - 0.18 * crease - 0.43 * v ** 4) * (1 + 0.06 * side)
        } else if (cloth === 'binding') {
          brightness = [0.74, 0.84, 2.7, 0.73, 1][row]
        } else brightness = [1.32, 0.57, 1.4, 0.85][row]
        shade.push(brightness)
        points.push((ax + (bx - ax) * u) * scale, (ay + (by - ay) * u) * scale, z)
        if (k < cuts && row > 0) {
          const a = (row - 1) * (cuts + 1) + k,
            b = a + cuts + 1
          indices.push(a, a + 1, b + 1, b + 1, b, a)
        }
      }
    }
    const panel = new T.BufferGeometry().setAttribute(
      'position',
      new T.Float32BufferAttribute(points, 3),
    )
    panel.setIndex(indices)
    p.add(panel, f[cloth])
    const colour = panel.getAttribute('color')
    const tint = f[cloth].colour
    shade.forEach((s, k) => colour.setXYZ(k, tint.r * s, tint.g * s, tint.b * s))
  }
}

type Softbox = 'Octabox' | 'Stripbox' | 'Softbox'

const textile = Parts.template((type: Softbox) => {
  const p = new Parts()
  const n = type === 'Octabox' ? 8 : 4
  const aspect = type === 'Octabox' ? 1 : type === 'Stripbox' ? 0.29 : 0.82
  // The opening follows the photometric modifier. The throat is square
  // even on a stripbox and sits against the circular strobe mount.
  const lip = ring(n, 1.027, 1.027, -0.145)
  const seam = ring(n, 1.026, 1.026, 0.058)
  const cloth = [
    [0, 0.058],
    [0.028, 0.126],
    [0.083, 0.224],
    [0.191, 0.371],
    [0.415, 0.585],
    [0.68, 0.81],
    [0.875, 0.939],
    [0.954, 0.984],
    [1, 1],
  ].map(([t, z]) => ring(n, 1.026 + (0.183 / aspect - 1.026) * t, 1.026 - 0.843 * t, z))
  const rear = cloth[cloth.length - 1]
  skin(
    p,
    [lip, ring(n, 1.03, 1.03, -0.005), ring(n, 1.034, 1.034, 0.014), ring(n, 1.03, 1.03, 0.033), seam],
    'binding',
  )
  skin(p, cloth, 'fabric')
  skin(
    p,
    [
      ring(n, 1.003, 1.003, -0.079),
      ring(n, 0.999, 0.999, -0.095),
      ring(n, 1.002, 1.002, -0.126),
      ring(n, 1.013, 1.013, -0.145),
    ],
    'fabricEdge',
  )
  p.add(new T.ShapeGeometry(new T.Shape(rear.map(([x, y]) => new T.Vector2(x, y)))), f.rubber, [0, 0, 1])
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    p.rod(lip[i], lip[j], 0.012, f.binding, 7)
    p.rod(seam[i], seam[j], 0.006, f.fabricEdge, 6)
    p.rod(rear[i], rear[j], 0.014, f.black, 6)
  }
  for (const s of [-1, 1]) {
    // A folded webbing pull sewn into the hem on either side.
    p.box([s * 0.519, -0.11, -0.005], [0.012, 0.086, 0.124], f.fabricEdge)
    p.box([s * 0.525, -0.11, 0.055], [0.015, 0.081, 0.024], f.binding)
    p.box([s * 0.526, -0.11, -0.031], [0.004, 0.044, 0.012], f.piping)
  }
  return p
})

// A strip of crimped reflector between the inner fabric and the dark hook
// tape. It shares the diffuser draw and its gel. Negative U selects the foil
// without extra buffers on the other fixtures. Keep hard seams at the stays.
function lineScreen(face: T.BufferGeometry, sides: number) {
  const corners = ring(sides, 1, 1, 0)
  const pos: number[] = [],
    uv: number[] = [],
    triangles: number[] = []
  const stations = [0, 0.045, 0.105, 0.21, 0.36, 0.51, 0.68, 0.81, 0.92, 0.965, 1]
  const contour = [
    [0.997, 0.003],
    [0.993, -0.009],
    [1.002, -0.041],
    [1.005, -0.086],
  ]
  for (let i = 0; i < sides; i++) {
    const [ax, ay] = corners[i],
      [bx, by] = corners[(i + 1) % sides]
    for (const [j, [w, z]] of contour.entries()) {
      for (const [k, u] of stations.entries()) {
        const ripple = j === 2 ? 0.0045 * Math.sin(k * 2.24 + i * 12.9) * Math.sin(Math.PI * u) : 0
        const n = pos.length / 3,
          before = n - stations.length
        pos.push((ax + u * (bx - ax)) * (w + ripple), (ay + u * (by - ay)) * (w + ripple), z)
        uv.push(-1 - u, (0.003 - z) / 0.089)
        if (k && j) triangles.push(before - 1, before, n, n, n - 1, before - 1)
      }
    }
  }
  const lining = new T.BufferGeometry()
  lining.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  lining.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  lining.setIndex(triangles)
  lining.computeVertexNormals()
  diffusion(lining, () => 0.58)
  if (!face.hasAttribute('uv')) {
    face.setAttribute(
      'uv',
      new T.BufferAttribute(new Float32Array(face.getAttribute('position').count * 2), 2),
    )
  }
  return mergeGeometries([face, lining])!
}

export function softbox(head: T.Group, type: Softbox) {
  textile(type).build(head, 'Tensioned fabric, stays and reflective lining')
  const panel =
    type === 'Octabox'
      ? radialScreen(
          8,
          [
            [0.24, 1.18],
            [0.5, 0.95],
            [0.7, 0.74],
            [0.87, 0.56],
            [0.95, 0.44],
            [0.985, 0.31],
            [1, 0.19],
          ],
          1.26,
          0.014,
        )
      : rectangularScreen(type)
  return lineScreen(panel, type === 'Octabox' ? 8 : 4)
}

const barnDoors = Parts.template(() => {
  const p = new Parts()
  p.flange(
    [
      [0.137, 0.032],
      [0.15, 0.022],
      [0.15, -0.009],
      [0.142, -0.016],
      [0.114, -0.016],
      [0.108, 0.001],
    ],
    f.graphite,
    36,
  )
  // A narrow retaining bead catches the key on the inner lip. Keep
  // the centre of the lens clear for direct picking and beam alignment.
  p.flange(
    [
      [0.113, -0.014],
      [0.108, -0.016],
      [0.103, -0.013],
      [0.103, -0.002],
    ],
    f.black,
    36,
  )
  for (const sign of [-1, 1]) {
    // A protective guard across the glass, with a gap on the axis.
    for (const x of [0.031, 0.078]) {
      const h = Math.sqrt(0.108 * 0.108 - x * x)
      p.rod([x * sign, -h, -0.014], [x * sign, h, -0.014], 0.00185, f.graphite, 6)
    }
  }
  p.flange(
    [
      [0.131, -0.016],
      [0.129, -0.019],
      [0.12, -0.019],
      [0.118, -0.016],
    ],
    f.metal,
    36,
  )
  for (let i = 0; i < 4; i++) {
    // Two pairs of tapered leaves fold on independent barrel hinges.
    const angle = (i * Math.PI) / 2,
      flank = !!(i % 2)
    const root = flank ? 0.093 : 0.11,
      outer = flank ? 0.126 : 0.177,
      reach = flank ? 0.14 : 0.182
    const path = new T.Shape()
    path.moveTo(-root, 0)
    path.lineTo(root, 0)
    path.lineTo(root, 0.018)
    path.lineTo(outer, reach - 0.014)
    path.quadraticCurveTo(outer + 0.002, reach, outer - 0.014, reach)
    path.lineTo(-outer + 0.014, reach)
    path.quadraticCurveTo(-outer - 0.002, reach, -outer, reach - 0.014)
    path.lineTo(-root, 0.018)
    path.closePath()
    const door = new T.ExtrudeGeometry(path, {
      depth: 0.004,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 1,
      curveSegments: 3,
    })
    const tilt = flank ? -1.1 : -0.96
    const fold = (g: T.BufferGeometry) => g.rotateX(tilt).translate(0, 0.147, -0.024).rotateZ(angle)
    p.add(fold(door), f.black)
    p.rod([-root, 0.147, -0.023], [root, 0.147, -0.023], 0.008, f.graphite, 8).rotateZ(angle)
    fold(p.box([0, 0.016, 0.006], [root * 1.18, 0.018, 0.005], f.graphite))
    for (const s of [-1, 1]) {
      p.box([s * 0.047, 0.138, -0.01], [0.024, 0.026, 0.038], f.graphite).rotateZ(angle)
      p.rod([s * 0.034, 0.147, -0.023], [s * 0.06, 0.147, -0.023], 0.012, f.satin, 10).rotateZ(angle)
      p.rod([s * root, 0.147, -0.023], [s * (root + 0.006), 0.147, -0.023], 0.01, f.brass, 8).rotateZ(
        angle,
      )
      fold(p.box([s * 0.04, 0.017, 0.01], [0.009, 0.009, 0.003], f.satin))
    }
  }
  return p
})

export function fresnel(head: T.Group) {
  barnDoors().build(head, 'Barn doors and accessory ring')
  return radialScreen(
    40,
    [
      [0.045, 1.4],
      [0.1, 1.18],
      [0.15, 0.91],
      [0.192, 0.72],
      [0.207, 0.47],
      [0.218, 0.29],
    ],
    1.47,
  )
}

// Panel coordinates are fractions of its luminous width and height.
// Barrel sections use the inverse aspect ratio to keep the controls round.
const panelHousing = Parts.template(() => {
  const p = new Parts()
  p.box([0, 0, 0.045], [1.068, 1.088, 0.084], f.graphite, 0.023)
  p.box([0, 0, 0.087], [0.946, 0.89, 0.015], f.black, 0.007)
  p.box([0, 0, 0.111], [0.47, 0.876, 0.05], f.graphite, 0.021)
  p.box([0, 0.26, 0.135], [0.38, 0.23, 0.015], f.black, 0.007)
  p.box([0, 0.26, 0.142], [0.318, 0.183, 0.005], f.lens)
  for (const s of [-1, 1]) {
    // Clamp rails around the edge of the slide-in diffusion sheet.
    p.box([s * 0.521, 0, 0.012], [0.046, 1.101, 0.064], f.black, 0.014)
    p.box([0, s * 0.526, 0.012], [1.05, 0.055, 0.064], f.black, 0.014)
    p.box([0, s * 0.554, 0.02], [0.235, 0.019, 0.055], f.satin, 0.006)
    p.box([0, s * 0.563, 0.02], [0.158, 0.013, 0.028], f.black, 0.006)
    for (const t of [-1, 1]) {
      p.box([s * 0.507, t * 0.501, 0.032], [0.08, 0.132, 0.116], f.rubber, 0.025)
      p.barrel(0.09, 0.011, 0.014, f.satin, 8)
        .scale(1, 1 / 0.65, 1)
        .translate(s * 0.508, t * 0.503, 0)
      p.box([s * 0.437, t * 0.331, 0.11], [0.075, 0.104, 0.075], f.graphite, 0.017)
      p.box([s * 0.437, t * 0.331, 0.15], [0.052, 0.069, 0.012], f.metal)
    }
    // Recessed cooling fins with a pair of handholds over the outer rails.
    for (let i = 0; i < 5; i++) {
      const x = s * (0.261 + i * 0.033)
      p.box([x, 0, 0.106], [0.013, 0.794, 0.042], f.graphite)
      p.box([x, 0, 0.129], [0.01, 0.782, 0.005], f.satin)
    }
    p.box([s * 0.437, 0, 0.154], [0.038, 0.714, 0.035], f.black, 0.015)
    p.box([s * 0.437, 0, 0.157], [0.049, 0.409, 0.038], f.rubber, 0.015)
    // Encoder knobs and soft keys clear the central tilt pin.
    const dial = (z: number, d: number, r: number, finish: keyof typeof f) =>
      p
        .barrel(z, d, r, f[finish], 18)
        .scale(1, 1 / 0.65, 1)
        .translate(s * 0.137, -0.022, 0)
    dial(0.139, 0.011, 0.056, 'satin')
    dial(0.151, 0.017, 0.051, 'rubber')
    dial(0.162, 0.009, 0.036, s === 1 ? 'brass' : 'graphite')
    p.box([s * 0.137, 0.018, 0.167], [0.006, 0.025, 0.004], f.silver)
    for (const k of [0, 1])
      p.box([s * (0.041 + k * 0.083), 0.113, 0.139], [0.069, 0.035, 0.013], f.black, 0.005)
    p.box([s * 0.175, -0.22, 0.139], [0.053, 0.116, 0.01], f.black, 0.004)
    p.barrel(0.144, 0.014, 0.014, f.satin, 8).translate(s * 0.175, -0.214, 0)
  }
  p.box([0, -0.265, 0.133], [0.22, 0.264, 0.026], f.black, 0.011)
  for (let i = 0; i < 5; i++) p.box([0, -0.181 - i * 0.04, 0.146], [0.176, 0.014, 0.01], f.graphite)
  p.barrel(0.146, 0.027, 0.069, f.black, 24).scale(1, 1 / 0.65, 1)
  return p
})

export function ledPanel(head: T.Group) {
  panelHousing().build(head, 'LED panel and rear heat sink')
  return rectangularScreen()
}

const tubeCradle = Parts.template(() => {
  const p = new Parts()
  for (const s of [-1, 1]) {
    const cap = (start: number, end: number, r: number, c: keyof typeof f) =>
      p.rod([0, s * start, 0], [0, s * end, 0], r, f[c], 24)
    cap(0.467, 0.521, 0.562, 'graphite')
    cap(0.47, 0.476, 0.582, 'black')
    cap(0.483, 0.49, 0.575, 'satin')
    cap(0.517, 0.536, 0.579, 'rubber')
    cap(0.536, 0.54, 0.482, 'metal')
    cap(0.54, 0.543, 0.238, 'black')
    cap(0.543, 0.545, 0.126, 'brass')
    for (const t of [-1, 1]) {
      p.rod([t * 0.349, s * 0.54, 0], [t * 0.349, s * 0.542, 0], 0.055, f.graphite, 6)
    }
    // The spring clips roll just around the sides, leaving the frosted
    // tube exposed across the entire forward throw.
    const jaw = new T.CylinderGeometry(0.542, 0.542, 0.029, 24, 1, true, -2.22, 4.44)
    p.add(jaw, f.satin, [0, s * 0.067, 0])
    for (const t of [-1, 1]) {
      p.rod([t * 0.435, s * 0.051, -0.327], [t * 0.435, s * 0.083, -0.327], 0.068, f.graphite)
    }
    p.box([0, s * 0.067, 0.598], [0.6, 0.034, 0.365], f.black)
    p.box([0, s * 0.067, 0.81], [0.58, 0.036, 0.28], f.graphite)
  }
  p.box([0, 0, 0.73], [0.49, 0.166, 0.16], f.satin)
  p.box([0, 0.397, 0.468], [0.605, 0.149, 0.175], f.graphite)
  p.box([0, 0.433, 0.56], [0.441, 0.05, 0.019], f.lens)
  for (const y of [0.386, 0.352]) p.box([0, y, 0.562], [0.32, 0.017, 0.043], f.rubber)
  return p
})

export function tube(head: T.Group) {
  tubeCradle().build(head, 'Tube endcaps and spring clips')
  return diffusion(
    new T.CylinderGeometry(0.5, 0.5, 1, 28, 14),
    (_x, y) => 1.23 - 0.76 * Math.pow(Math.abs(y) * 2, 8),
  )
}

const socket = Parts.template(() => {
  const p = new Parts()
  const porcelain = { ...f.silver, colour: new T.Color(0xe4ded1), roughness: 0.25, metal: 0.02 }
  p.barrel(0.02, 0.076, 0.041, f.rubber, 32)
  p.flange(
    [
      [0.012, -0.054],
      [0.017, -0.057],
      [0.027, -0.057],
      [0.028, -0.056],
      [0.028, -0.053],
      [0.032, -0.053],
      [0.032, -0.045],
    ],
    f.brass,
    40,
  )
  p.flange(
    [
      [0.012, -0.054],
      [0.022, -0.058],
      [0.024, -0.058],
      [0.025, -0.057],
    ],
    f.graphite,
    40,
  )
  p.flange(
    [
      [0.02, -0.052],
      [0.033, -0.052],
      [0.039, -0.048],
      [0.039, -0.044],
      [0.035, -0.041],
      [0.035, -0.029],
      [0.038, -0.026],
      [0.038, -0.019],
      [0.042, -0.017],
    ],
    porcelain,
    32,
  )
  p.flange(
    [
      [0.037, -0.021],
      [0.046, -0.02],
      [0.049, -0.016],
      [0.049, -0.013],
      [0.044, -0.009],
      [0.044, 0.039],
      [0.05, 0.045],
      [0.05, 0.052],
      [0.038, 0.061],
      [0.023, 0.061],
    ],
    f.graphite,
    32,
  )
  p.barrel(0.046, 0.005, 0.051, f.brass)
  for (let i = 0; i < 22; i++)
    p.box([0.044, 0, 0.012], [0.006, 0.005, 0.042], f.black).rotateZ((tau * i) / 22)
  p.barrel(0.062, 0.012, 0.024, f.black, 24)
  p.barrel(0.075, 0.022, 0.015, f.satin, 20)
  p.barrel(0.089, 0.021, 0.011, f.rubber, 16)
  // A short lead enters the retaining clip on the side of the lampholder.
  p.rod([0.041, 0, 0.032], [0.054, 0, 0.032], 0.011, f.black, 12)
  p.rod([0.052, 0, 0.032], [0.059, 0, 0.032], 0.008, f.satin, 12)
  p.cable(
    [
      [0, 0, 0.098],
      [0, -0.017, 0.122],
      [0.041, -0.052, 0.123],
      [0.069, -0.048, 0.07],
      [0.066, -0.004, 0.035],
      [0.057, 0, 0.032],
    ],
    0.004,
  )
  return p
})

export function bulb(body: T.Group) {
  socket().build(body, 'Ceramic lamp socket')
  // Shape the opal glass to a pear, with a small neck entering the socket.
  const points = [
    [0, -0.5],
    [0.139, -0.482],
    [0.262, -0.434],
    [0.369, -0.352],
    [0.446, -0.254],
    [0.491, -0.139],
    [0.5, -0.047],
    [0.482, 0.067],
    [0.438, 0.17],
    [0.365, 0.259],
    [0.283, 0.342],
    [0.234, 0.408],
    [0.206, 0.477],
    [0.2, 0.504],
    [0, 0.504],
  ].map(([radius, z]) => new T.Vector2(radius, z))
  return diffusion(
    new T.LatheGeometry(
      new T.SplineCurve(points.slice(0, -1)).getPoints(32).concat(points.slice(-1)),
      56,
    ).rotateX(Math.PI / 2),
    (_x, _y, z) => 1.37 - 1.18 * Math.pow(z + 0.5, 2),
  )
}

const cardFrame = Parts.template((white: boolean) => {
  const p = new Parts()
  p.box([0, 0, 0.013], [1.022, 1.022, 0.02], white ? f.silver : f.fabricEdge, 0.009)
  for (const s of [-1, 1]) {
    p.rod([-0.508, s * 0.508, 0.006], [0.508, s * 0.508, 0.006], 0.013, f.binding)
    p.rod([s * 0.508, -0.508, 0.006], [s * 0.508, 0.508, 0.006], 0.013, f.binding)
    p.rod([-0.442, s * 0.497, 0.023], [0.442, s * 0.497, 0.023], 0.007, f.graphite)
    p.rod([s * 0.499, -0.442, 0.023], [s * 0.499, 0.442, 0.023], 0.007, f.graphite)
    for (const t of [-1, 1]) {
      p.box([s * 0.476, t * 0.476, 0.005], [0.078, 0.078, 0.03], f.rubber, 0.009)
      for (const z of [-0.012, 0.029]) {
        p.rod([s * 0.481, t * 0.481, z + 0.006], [s * 0.481, t * 0.481, z - 0.002], 0.01, f.satin, 8)
      }
      p.box([s * 0.466, t * 0.466, 0.025], [0.088, 0.088, 0.014], f.graphite, 0.006)
    }
    // Tensioning cleats and a telescoping crossbar against the back.
    p.box([s * 0.464, 0, 0.033], [0.087, 0.084, 0.024], f.black, 0.008)
    p.rod([s * 0.462, 0, 0.034], [s * 0.46, 0, 0.052], 0.018, f.satin, 10)
    p.rod([s * 0.482, 0, 0.038], [s * 0.2, 0, 0.038], 0.013, f.satin, 12)
    p.rod([s * 0.23, 0, 0.038], [s * 0.196, 0, 0.038], 0.0165, f.black, 12)
    p.rod([s * 0.208, 0, 0.038], [0, 0, 0.038], 0.011, f.metal, 12)
    p.box([s * 0.113, 0, 0.04], [0.03, 0.059, 0.035], f.graphite, 0.007)
  }
  p.box([0, 0, 0.038], [0.13, 0.185, 0.028], f.graphite, 0.009)
  p.box([0, 0, 0.056], [0.064, 0.092, 0.027], f.black, 0.009)
  return p
})

// Bounce and negative-fill fabrics are lit by the studio, not by the emitter
// shader. Keep them rough, including a recessed, double-thickness selvage.
export function cardMaterial() {
  const material = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.91 })
  material.onBeforeCompile = (shader) => {
    const declaration = 'varying vec2 fabricPosition;\n'
    shader.vertexShader =
      declaration +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n fabricPosition=position.xy;',
      )
    shader.fragmentShader =
      declaration +
      textileShader +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
       float weave=canvasTransmission(fabricPosition,1.,false);
       float lightness=diffuseColor.r;
       vec2 st=fabricPosition;
       float fibre=clothVariation(st*vec2(39.,76.));
       diffuseColor.rgb*=max(.14,.88*weave+.059+.045*fibre);
       // A dark flag is soft black, with a directional nap at the folded edge.
       diffuseColor.rgb+=vec3(.0024,.0024,.003)*weave*(1.-smoothstep(.01,.18,lightness));`,
      )
  }
  return material
}

export function card(head: T.Group, white: boolean) {
  cardFrame(white).build(head, 'Bound card with reinforced corners and grip')
  const cloth = new T.PlaneGeometry(1, 1, 24, 24)
  const points = cloth.getAttribute('position')
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i),
      y = points.getY(i)
    // Let the centre of the fabric stand proud of the rectangular frame.
    const edge = (1 - 4 * x * x) * (1 - 4 * y * y)
    const toStay = Math.abs(Math.abs(x) - Math.abs(y))
    const crease = Math.exp(-toStay * 17) * Math.cos(60 * toStay) * Math.abs(y)
    const fold = 0.4 * Math.cos(x * 14 + y * 3.6) + 0.23 * Math.sin(x * 24 - y * 4.1)
    points.setZ(i, -edge * (0.012 + 0.006 * fold + 0.012 * crease))
  }
  cloth.computeVertexNormals()
  return cloth
}

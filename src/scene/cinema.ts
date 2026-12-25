import * as T from 'three'
import { cameraLabels } from './cameraLabels.ts'
import { Parts, finishes as f, type Finish, type Point } from './equipmentParts.ts'

// Body coordinates are in metres. The optical axis is -Z and a standing
// operator sees the battery, monitor, pan handle and signal ports at +Z.
const tau = 2 * Math.PI
const magnesium = { ...f.graphite, colour: new T.Color(0x4a5055), roughness: 0.42 }
const flock = { ...f.rubber, colour: new T.Color(0x090a0c), roughness: 0.93 }
const enamel = { ...f.silver, colour: new T.Color(0xddd8c8), metal: 0.09, roughness: 0.42 }

type Section = [halfWidth: number, halfHeight: number, corner: number, z: number]

// Hard folds separate each face of the matte box from the next.
function casting(p: Parts, sections: Section[], finish: Finish) {
  const positions: number[] = []
  let last: Point[] = []
  for (const [w, h, c, z] of sections) {
    const next: Point[] = [
      [w - c, h, z],
      [-w + c, h, z],
      [-w, h - c, z],
      [-w, -h + c, z],
      [-w + c, -h, z],
      [w - c, -h, z],
      [w, -h + c, z],
      [w, h - c, z],
    ]
    if (last.length)
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8
        positions.push(...last[i], ...last[j], ...next[j], ...last[i], ...next[j], ...next[i])
      }
    last = next
  }
  return p.add(
    new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(positions, 3)),
    finish,
  )
}

// Straight walls and a rolled lip. The axial normals on the end caps turn
// through 90° over the bevel, keeping the reflection off the flat panels.
function casework(p: Parts, center: Point, size: Point, finish: Finish, r: number, bevel = 0.003) {
  const [w, h, d] = size.map((v) => v / 2)
  const steps = r >= 0.011 ? 2 : 1
  const count = 4 * (steps + 1)
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  for (let layer = 0; layer < 4; layer++) {
    const cap = layer === 0 || layer === 3
    const end = layer < 2 ? -1 : 1
    const radius = cap ? r - bevel : r
    for (let corner = 0; corner < 4; corner++) {
      const cx = (corner === 0 || corner === 3 ? 1 : -1) * (w - r)
      const cy = (corner < 2 ? 1 : -1) * (h - r)
      for (let i = 0; i <= steps; i++) {
        const angle = ((corner + i / steps) * Math.PI) / 2
        const x = Math.cos(angle),
          y = Math.sin(angle)
        positions.push(cx + x * radius, cy + y * radius, end * (cap ? d : d - bevel))
        if (cap) normals.push(0, 0, end)
        else normals.push(x, y, 0)
      }
    }
    if (layer)
      for (let i = 0; i < count; i++) {
        const k = (layer - 1) * count,
          a = k + i,
          b = k + ((i + 1) % count)
        indices.push(a, b, b + count, a, b + count, a + count)
      }
  }
  const back = 3 * count
  for (let i = 1; i < count - 1; i++) indices.push(0, i + 1, i, back, back + i, back + i + 1)
  return p.add(
    new T.BufferGeometry()
      .setAttribute('position', new T.Float32BufferAttribute(positions, 3))
      .setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
      .setIndex(indices),
    finish,
    center,
  )
}

function matteBox(p: Parts) {
  // One hard filter tray, one flared bellows and a flocked inner surface.
  casting(
    p,
    [
      [0.068, 0.068, 0.04, -0.308],
      [0.092, 0.082, 0.024, -0.306],
      [0.105, 0.088, 0.015, -0.319],
      [0.105, 0.088, 0.015, -0.342],
      [0.143, 0.095, 0.012, -0.419],
    ],
    f.black,
  )
  casting(
    p,
    [
      [0.143, 0.095, 0.012, -0.419],
      [0.146, 0.098, 0.012, -0.422],
      [0.146, 0.098, 0.012, -0.432],
      [0.137, 0.089, 0.011, -0.435],
    ],
    f.graphite,
  )
  casting(
    p,
    [
      [0.137, 0.089, 0.011, -0.435],
      [0.089, 0.078, 0.02, -0.343],
      [0.076, 0.076, 0.025, -0.341],
      [0.068, 0.068, 0.04, -0.338],
    ],
    flock,
  )
  p.box([0.074, 0.091, -0.33], [0.055, 0.012, 0.013], f.satin)
  for (const s of [-1, 1]) {
    p.box([s * 0.105, 0, -0.33], [0.009, 0.146, 0.021], f.graphite)
    p.rod([s * 0.084, 0.102, -0.428], [s * 0.129, 0.102, -0.428], 0.008, f.satin, 8)
    p.rod([s * 0.129, 0.102, -0.428], [s * 0.137, 0.102, -0.428], 0.01, f.black, 8)
  }
  // Flag rises toward the front, clear of the aperture even at a wide angle.
  casework(p, [0, 0, 0], [0.29, 0.115, 0.004], f.carbon, 0.012, 0.001)
    .rotateX(-1.18)
    .translate(0, 0.124, -0.481)
}

function lens(p: Parts) {
  const band = (z: number, depth: number, radius: number, surface: Finish) =>
    p.flange(
      [
        [radius, z - depth / 2],
        [radius, z + depth / 2],
      ],
      surface,
      24,
    )
  p.flange(
    [
      [0.081, -0.094],
      [0.082, -0.111],
      [0.074, -0.12],
      [0.068, -0.125],
    ],
    f.black,
    24,
  )
  band(-0.117, 0.009, 0.0745, f.metal)
  band(-0.214, 0.186, 0.069, f.graphite)
  for (const [z, d] of [
    [-0.157, 0.021],
    [-0.238, 0.042],
    [-0.295, 0.016],
  ]) {
    p.flange(
      [
        [0.068, z - d / 2],
        [0.076, z - d / 2 + 0.003],
        [0.076, z + d / 2 - 0.003],
        [0.068, z + d / 2],
      ],
      f.rubber,
      24,
    )
  }
  band(-0.192, 0.004, 0.07, f.brass)
  band(-0.267, 0.003, 0.07, f.satin)
  // Each index mark is a tangent quad. They stay in the body draw even when
  // the camera turns far enough for the engraved scale to come into view.
  for (let i = 0; i < 32; i++) {
    const a = (tau * i) / 32
    const h = i % 4 === 0 ? 0.015 : 0.007
    p.add(
      new T.PlaneGeometry(0.002, h)
        .rotateX(-Math.PI / 2)
        .translate(0, 0.0694, -0.211 + h / 2)
        .rotateZ(a),
      i % 8 === 0 ? f.brass : enamel,
    )
    p.box([0, 0.076, -0.238], [0.006, 0.005, 0.035], f.black).rotateZ(a)
  }
  // Optical coating deepens near the baffle. The curvature picks up the
  // studio's strip reflections as the operator orbits around the lens.
  p.flange(
    [
      [0.056, -0.331],
      [0.064, -0.342],
      [0.08, -0.342],
      [0.081, -0.334],
      [0.081, -0.307],
      [0.068, -0.3],
    ],
    f.black,
    24,
  )
  band(-0.338, 0.005, 0.064, f.satin)
  // An eight-leaf iris and coated dome share an opaque surface so their
  // reflections stay stable when the operator views the glass edge-on.
  const coating = { ...f.lens, roughness: 0.23, metal: 0.16 }
  p.add(
    new T.CircleGeometry(0.0155, 8).rotateY(Math.PI),
    { ...coating, colour: new T.Color(0x05090e) },
    [0, 0, -0.3425],
  )
  const glass = p.flange(
    [
      [0.0155, -0.3425],
      [0.017, -0.3424],
      [0.034, -0.34],
      [0.036, -0.3395],
      [0.042, -0.338],
      [0.046, -0.337],
      [0.058, -0.331],
    ],
    coating,
    24,
  )
  const rings = [0x080d12, 0x273336, 0x141b22, 0x253946, 0x1a2331, 0x282337, 0x080d10].map(
    (hex) => new T.Color(hex),
  )
  // The two intermediate vertices of each three-segment arc sit on the
  // octagon chord, sealing the aperture without a pole of collapsed faces.
  const chord = Math.cos(Math.PI / 8) / Math.cos(Math.PI / 24)
  const tint = glass.getAttribute('color')
  const pos = glass.getAttribute('position')
  for (let i = 0; i < tint.count; i++) {
    const ring = i % rings.length
    const leaf = Math.floor(i / rings.length) % 3
    const tone = rings[ring]
    if (ring < 2 && leaf !== 0) pos.setXY(i, pos.getX(i) * chord, pos.getY(i) * chord)
    const v = ring === 1 || ring === 2 ? 0.5 + 0.25 * leaf : 1
    tint.setXYZ(i, tone.r * v, tone.g * v, tone.b * v)
  }
  // Rail block with two 15 mm rods and an operator-side follow focus.
  for (const x of [-0.044, 0.044]) {
    p.rod([x, -0.096, 0.113], [x, -0.096, -0.356], 0.0075, f.metal, 10, true)
    p.rod([x, -0.096, -0.344], [x, -0.096, -0.358], 0.009, f.black, 8)
    p.box([x, -0.085, -0.325], [0.026, 0.047, 0.029], f.graphite)
  }
  p.box([-0.063, -0.095, -0.237], [0.077, 0.024, 0.032], f.black)
  p.box([-0.091, -0.044, -0.237], [0.029, 0.105, 0.036], f.graphite)
  p.rod([-0.092, -0.022, -0.237], [-0.13, -0.022, -0.237], 0.019, f.satin, 12, true)
  p.flange(
    [
      [0.016, 0.115],
      [0.033, 0.12],
      [0.036, 0.132],
      [0.035, 0.143],
      [0.01, 0.143],
    ],
    f.black,
    20,
  )
    .rotateY(-Math.PI / 2)
    .translate(0, -0.022, -0.237)
  p.rod([-0.118, -0.022, -0.237], [-0.13, -0.022, -0.237], 0.0365, enamel, 20)
  p.rod([-0.14, -0.022, -0.237], [-0.146, -0.022, -0.237], 0.012, f.satin, 12)
  matteBox(p)
}

function chassis(p: Parts) {
  casework(p, [0, 0, 0.009], [0.197, 0.174, 0.214], magnesium, 0.02, 0.005)
  casework(p, [0, 0, -0.078], [0.206, 0.181, 0.038], f.black, 0.021, 0.004)
  casework(p, [0, 0, 0.11], [0.194, 0.17, 0.045], f.black, 0.018)
  // The camera left carries the operator panel and transport controls.
  // The opposite side has the media door, latch and a cooling intake.
  for (const s of [-1, 1]) {
    casework(p, [0, 0, 0], [0.156, 0.13, 0.014], f.graphite, 0.016)
      .rotateY((s * Math.PI) / 2)
      .translate(s * 0.099, -0.001, 0.016)
    p.box([s * 0.107, 0, 0.057], [0.004, 0.106, 0.056], flock)
    for (let i = 0; i < 6; i++) p.box([s * 0.11, 0, 0.034 + i * 0.009], [0.008, 0.102, 0.004], magnesium)
    for (const y of [-0.05, 0.05])
      p.rod([s * 0.099, y, -0.047], [s * 0.109, y, -0.047], 0.005, f.metal, 6)
  }
  p.box([0.107, 0, -0.016], [0.008, 0.119, 0.064], f.black)
  p.box([0.113, 0.027, -0.016], [0.006, 0.018, 0.043], f.satin)
  p.box([-0.107, 0.019, -0.016], [0.009, 0.055, 0.072], f.black)
  p.box([-0.112, 0.019, -0.016], [0.002, 0.04, 0.06], f.monitor)
  p.rod([-0.106, -0.035, -0.033], [-0.114, -0.035, -0.033], 0.015, f.black, 16)
  p.rod([-0.114, -0.035, -0.033], [-0.116, -0.035, -0.033], 0.01, f.red, 14)
  p.rod([-0.106, -0.035, 0.006], [-0.12, -0.035, 0.006], 0.016, f.satin, 16)
  // Top cheese plate and open, rubber-wrapped carry grip.
  casework(p, [0, 0.09, 0.006], [0.148, 0.015, 0.214], f.graphite, 0.004, 0.002)
  for (const x of [-0.055, 0.055])
    for (let i = 0; i < 7; i++)
      p.add(new T.CircleGeometry(0.005, 8).rotateX(-Math.PI / 2), flock, [x, 0.098, i * 0.029 - 0.081])
  for (const z of [-0.073, 0.08]) {
    p.box([0, 0.099, z], [0.038, 0.004, 0.038], f.rubber)
    casework(p, [0, 0.127, z], [0.034, 0.076, 0.034], f.black, 0.006)
    p.rod([-0.023, 0.123, z], [0.023, 0.123, z], 0.009, f.satin, 8)
  }
  p.box([0, 0.162, 0.01], [0.052, 0.032, 0.221], f.black, 0.012)
  casework(p, [0, 0.162, 0.008], [0.054, 0.033, 0.13], f.rubber, 0.012)
  for (let i = 0; i < 6; i++) p.box([0, 0.179, -0.044 + i * 0.021], [0.041, 0.002, 0.004], f.graphite)
}

function rear(p: Parts) {
  // Separated dovetail, rubber corner guards and the removable battery.
  casework(p, [0.012, 0, 0.142], [0.143, 0.161, 0.027], f.satin, 0.018)
  casework(p, [0.012, 0, 0.151], [0.146, 0.157, 0.014], f.black, 0.018)
  casework(p, [0.012, 0, 0.19], [0.13, 0.163, 0.078], f.graphite, 0.018, 0.007)
  for (const y of [-0.062, 0.062])
    casework(p, [0.012, y, 0.195], [0.134, 0.044, 0.078], f.rubber, 0.012, 0.004)
  casework(p, [0.012, 0, 0.23], [0.105, 0.112, 0.01], f.black, 0.009)
  casework(p, [0.012, 0.022, 0.236], [0.078, 0.026, 0.005], f.satin, 0.005, 0.001)
  p.box([0.012, 0.022, 0.239], [0.071, 0.019, 0.002], flock)
  for (let i = 0; i < 4; i++)
    p.box([-0.012 + i * 0.016, 0.022, 0.241], [0.011, 0.009, 0.003], i === 3 ? f.graphite : f.lamp)
  // Locking tongue on the operator side, with an inset release.
  casework(p, [-0.063, 0.047, 0.159], [0.012, 0.037, 0.016], f.black, 0.004, 0.001)
  p.box([-0.068, 0.047, 0.16], [0.006, 0.022, 0.01], f.brass)
  // BNC connectors sit to the left of the plate. Keep one open for a probe.
  for (const y of [-0.045, 0.001]) {
    p.rod([-0.076, y, 0.132], [-0.076, y, 0.145], 0.013, f.satin, 10)
    p.rod([-0.076, y, 0.145], [-0.076, y, 0.154], 0.009, f.brass, 10)
  }
  p.rod([-0.076, 0.001, 0.154], [-0.076, 0.001, 0.155], 0.006, flock, 10)
  p.rod([-0.076, -0.045, 0.154], [-0.076, -0.045, 0.179], 0.011, f.metal, 10)
  p.box([-0.074, 0.047, 0.134], [0.025, 0.019, 0.011], f.black)
  p.box([-0.074, 0.047, 0.14], [0.019, 0.011, 0.004], f.red)
}

function fluidHead(p: Parts) {
  // The pan collar overlaps the tripod bowl through the full reframe range.
  // Recess the tilt drum between its clutches so the plate overhangs it.
  p.rod([0, -0.188, 0], [0, -0.158, 0], 0.07, f.graphite, 24)
  p.rod([0, -0.172, 0], [0, -0.167, 0], 0.071, f.satin, 24, true)
  casework(p, [0, -0.161, 0], [0.148, 0.022, 0.122], f.black, 0.01, 0.002)
  p.rod([-0.064, -0.14, 0], [0.064, -0.14, 0], 0.038, f.rubber, 24, true)
  casework(p, [0, -0.106, -0.02], [0.151, 0.016, 0.258], f.satin, 0.005, 0.001)
  casework(p, [0, -0.094, 0.006], [0.134, 0.021, 0.22], f.black, 0.004, 0.001)
  for (const s of [-1, 1]) {
    p.rod([s * 0.056, -0.14, 0], [s * 0.087, -0.14, 0], 0.042, f.graphite, 18)
    p.rod([s * 0.087, -0.14, 0], [s * 0.094, -0.14, 0], 0.028, f.satin, 16)
    p.rod([s * 0.094, -0.14, 0], [s * 0.106, -0.14, 0], 0.023, f.black, 16)
    p.rod([s * 0.106, -0.14, 0], [s * 0.109, -0.14, 0], 0.01, f.metal, 6)
  }
  // Operator-side tilt lock and the clamp for the pan arm.
  p.rod([-0.098, -0.14, 0], [-0.114, -0.161, 0.067], 0.009, f.black, 8, true)
  p.rod([-0.112, -0.159, 0.058], [-0.118, -0.166, 0.08], 0.014, f.satin, 10)
  p.rod([0.098, -0.14, 0.002], [0.117, -0.143, 0.066], 0.018, f.black, 12)
  p.rod([0.114, -0.143, 0.057], [0.191, -0.21, 0.236], 0.01, f.satin, 12, true)
  // Flared rubber end caps retain the operator's hand during a fast pan.
  const direction = new T.Vector3(0.077, -0.067, 0.179).normalize()
  const grip = p.flange(
    [
      [0.01, 0],
      [0.018, 0.005],
      [0.019, 0.018],
      [0.016, 0.034],
      [0.018, 0.114],
      [0.022, 0.131],
      [0.021, 0.142],
      [0.015, 0.146],
    ],
    f.rubber,
    12,
  )
  const cap = p.add(new T.CircleGeometry(0.015, 12), f.rubber, [0, 0, 0.146])
  const angle = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), direction)
  for (const part of [grip, cap]) part.applyQuaternion(angle).translate(0.187, -0.206, 0.227)
}

function orientMonitor(g: T.BufferGeometry) {
  return g.rotateX(-0.32).rotateY(-0.28).translate(-0.188, 0.168, 0.015)
}

function monitor(p: Parts) {
  // A short articulated arm and a slack loop from the rear video output.
  p.box([-0.06, 0.099, -0.024], [0.034, 0.014, 0.032], f.black)
  p.rod([-0.072, 0.113, -0.04], [-0.072, 0.113, -0.009], 0.017, f.black, 12)
  p.rod([-0.072, 0.113, -0.044], [-0.072, 0.113, -0.04], 0.007, f.satin, 6)
  p.rod([-0.072, 0.113, -0.024], [-0.149, 0.145, -0.024], 0.011, f.satin, 10, true)
  p.rod([-0.149, 0.145, -0.037], [-0.149, 0.145, 0.027], 0.016, f.black, 12)
  p.rod([-0.149, 0.145, -0.042], [-0.149, 0.145, -0.037], 0.007, f.satin, 6)
  orientMonitor(casework(p, [0, 0, 0], [0.206, 0.131, 0.027], f.black, 0.011))
  orientMonitor(casework(p, [0, 0, 0.012], [0.195, 0.121, 0.009], f.graphite, 0.008, 0.002))
  orientMonitor(p.box([0, 0, 0.016], [0.18, 0.106, 0.003], f.monitor))
  for (let i = 0; i < 4; i++)
    orientMonitor(p.box([0.029 + i * 0.017, 0.066, 0], [0.012, 0.003, 0.009], f.satin))
  orientMonitor(p.box([-0.062, -0.03, -0.017], [0.021, 0.021, 0.019], f.satin))
  p.cable(
    [
      [-0.245, 0.133, -0.013],
      [-0.242, 0.095, -0.022],
      [-0.192, 0.083, 0.068],
      [-0.139, 0.048, 0.117],
      [-0.122, -0.04, 0.154],
      [-0.1, -0.073, 0.205],
      [-0.078, -0.049, 0.203],
      [-0.076, -0.045, 0.176],
    ],
    0.005,
    48,
  )
}

export function cinemaBody(parent: T.Object3D, feed?: T.Texture) {
  const p = new Parts()
  lens(p)
  chassis(p)
  rear(p)
  fluidHead(p)
  monitor(p)
  const markings = cameraLabels(p)
  const rig = p.build(parent, 'Cinema camera with matte box')
  // Local contact from the two grip feet and the LCD hinge onto the
  // cheese plate. It travels with the camera, even under a moving key.
  const material = rig.material
  const finish = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    finish.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      if(abs(partPoint.y-.0975)<.028 && abs(partPoint.z)<.131){
        vec2 p=partPoint.xz;
        vec2 handle=abs(vec2(p.x,abs(p.y-.0035)-.0765))-.019;
        vec2 hinge=abs(p-vec2(-.06,-.024))-vec2(.017,.016);
        float d=min(length(max(handle,0.)),length(max(hinge,0.)));
        float contact=exp2(-6500.*d*d);
        float shade=(1.-smoothstep(.012,.064,abs(p.x)))*(1.-smoothstep(.071,.108,abs(p.y)));
        float falloff=1.-smoothstep(.003,.025,abs(partPoint.y-.0975));
        outgoingLight*=1.-falloff*(.52*contact+.16*shade);
      }
      #include <opaque_fragment>
    `,
    )
  }
  if (markings) {
    rig.material.map = markings
    rig.material.addEventListener('dispose', () => markings.dispose())
  }
  if (feed) {
    // The feed is already in display space. Sampling it directly avoids
    // running tone mapping and sRGB conversion a second time.
    const screen = new T.Mesh(
      orientMonitor(new T.PlaneGeometry(0.18, 0.106).translate(0, 0, 0.0185)),
      new T.ShaderMaterial({
        uniforms: { feed: { value: feed } },
        vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        // Draw the small guides and tally in the LCD plane. Filter their
        // coverage as they become subpixel instead of letting them flicker.
        fragmentShader: /* glsl */ `
          uniform sampler2D feed;
          varying vec2 st;
          void main() {
            vec2 p = (st-.5)*vec2(180.,106.);
            vec2 footprint = max(fwidth(p),vec2(.01));
            float pixel = max(footprint.x,footprint.y);
            vec2 q = abs(p)-vec2(74.,40.);
            float corner = max(abs(max(q.x,q.y)+.9)-.9,-min(q.x+13.,q.y+10.));
            float tally = length(p-vec2(-58.,30.))-3.6;
            float guide = clamp(.5-corner/pixel,0.,min(1.,1.8/pixel));
            float dotArea = 3.14159*3.6*3.6/(footprint.x*footprint.y);
            float light = clamp(.5-tally/pixel,0.,min(1.,dotArea));
            vec3 rgb = mix(texture2D(feed,st).rgb,vec3(.89,.94,1.),.87*guide);
            gl_FragColor = vec4(mix(rgb,vec3(.98,.3,.2),light),1.);
          }`,
      }),
    )
    screen.name = 'Framing monitor'
    rig.add(screen)
  }
  return rig
}

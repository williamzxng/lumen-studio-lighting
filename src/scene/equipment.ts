import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  dimensions,
  mountDepth,
  position,
  target,
  passive,
  type Lamp,
  type Fixture,
} from '../lighting.ts'
import { Parts, finishes as f, vertical } from './equipmentParts.ts'
import {
  bulb,
  card,
  cardMaterial,
  diffusion,
  emitterMaterial,
  fresnel,
  ledPanel,
  softbox,
  tube,
} from './modifiers.ts'
import { offsetArm } from './offsetArm.ts'
import { stand } from './support.ts'

export { contact, photoCamera } from './support.ts'

const lampHousing = Parts.template((r: 0.122 | 0.09) => {
  const p = new Parts()
  const spot = r === 0.122
  // A recessed heat sink between the locking collar and the rear cap.
  // Longitudinal fins share the same recessed barrel.
  p.barrel(0.004, 0.24, r - 0.007, f.rubber, 32)
  p.flange(
    [
      [r - 0.028, -0.12],
      [r + 0.011, -0.12],
      [r + 0.019, -0.113],
      [r + 0.019, -0.09],
      [r + 0.009, -0.08],
      [r + 0.009, -0.06],
      [r - 0.008, -0.055],
    ],
    f.graphite,
    32,
  )
  // The warm anodised index ring continues the colour of the stand locks.
  p.flange(
    [
      [r + 0.019, -0.109],
      [r + 0.022, -0.106],
      [r + 0.022, -0.1],
      [r + 0.019, -0.098],
    ],
    f.brass,
    32,
  )
  // Two broad quick releases seat the modifier on the front collar.
  // Their exposed tabs fold back over the locking ring.
  for (const angle of [-0.82, 0.82]) {
    p.box([0, r + 0.024, -0.103], [0.05, 0.015, 0.032], f.black).rotateZ(angle)
    p.box([0, r + 0.028, -0.088], [0.04, 0.012, 0.042], f.graphite).rotateZ(angle)
    p.box([0, r + 0.035, -0.077], [0.031, 0.005, 0.009], f.satin).rotateZ(angle)
  }
  const fins = spot ? 32 : 28
  for (let i = 0; i < fins; i++) {
    const a = (i * 2 * Math.PI) / fins
    if (Math.abs(Math.cos(a)) < 0.36) continue
    const rib = i % (fins / 4) === 0
    p.box(
      [0, r, 0.009],
      [rib ? 0.028 : 0.009, rib ? 0.025 : 0.018, 0.144],
      rib ? f.graphite : spot ? f.satin : f.graphite,
    ).rotateZ(a)
  }
  for (const side of [-1, 1]) {
    // Side rails bridge the yoke bearings. The second part of the mount
    // surrounds the cable jack on the operator's side of the head.
    p.box([side * r, 0, 0.014], [0.024, 0.077, 0.154], f.graphite, 0.01)
    p.box([side * (r + 0.012), 0, -0.051], [0.005, 0.045, 0.008], f.satin)
  }
  p.flange(
    [
      [r - 0.009, 0.064],
      [r + 0.006, 0.07],
      [r + 0.008, 0.076],
      [r + 0.008, 0.094],
      [r - 0.003, 0.1],
    ],
    f.satin,
    32,
  )
  p.flange(
    [
      [r, 0.098],
      [r + 0.011, 0.109],
      [r + 0.011, 0.128],
      [r + 0.007, 0.14],
      [r - 0.006, 0.149],
      [r - 0.013, 0.148],
      [r - 0.016, 0.14],
    ],
    f.black,
    32,
  )
  p.barrel(0.131, 0.022, r - 0.011, f.graphite, 32)
  // An arched carry handle joins the two cast collars.
  p.cable(
    [
      [0, r, -0.071],
      [0, r + 0.039, -0.064],
      [0, r + 0.055, -0.038],
      [0, r + 0.055, 0.06],
      [0, r + 0.036, 0.082],
      [0, r, 0.09],
    ],
    0.015,
    14,
  )
  p.box([0, r + 0.056, 0.007], [0.037, 0.031, 0.112], f.graphite, 0.009)
  // A dark glass control face with one indexed encoder, three soft keys
  // and a recessed power socket. The illuminated parts join the diffuser.
  p.box([0, 0.024, 0.143], [0.113, 0.055, 0.01], f.rubber, 0.004)
  p.box([0, 0.024, 0.149], [0.096, 0.041, 0.004], f.lens)
  for (let i = 0; i < 3; i++) p.box([-0.047 + i * 0.019, -0.015, 0.146], [0.013, 0.01, 0.009], f.black)
  p.rod([0.032, -0.026, 0.14], [0.032, -0.026, 0.149], 0.026, f.satin, 18)
  p.rod([0.032, -0.026, 0.148], [0.032, -0.026, 0.164], 0.023, f.rubber, 18)
  p.rod([0.032, -0.026, 0.164], [0.032, -0.026, 0.166], 0.017, f.satin, 18)
  p.box([0.032, -0.013, 0.167], [0.003, 0.009, 0.002], f.silver)
  p.rod([-0.026, -0.045, 0.141], [-0.026, -0.045, 0.152], 0.018, f.metal, 12)
  p.rod([-0.026, -0.045, 0.15], [-0.026, -0.045, 0.186], 0.012, f.black)
  p.rod([r, -0.018, 0.067], [r + 0.026, -0.018, 0.067], 0.015, f.satin)
  // Both ends are on the tilting housing. The short strain-relieved
  // jumper stays on the head when it is aimed up or down.
  p.cable(
    [
      [-0.026, -0.045, 0.181],
      [-0.019, -0.092, 0.211],
      [r * 0.42, -0.146, 0.203],
      [r + 0.07, -0.14, 0.119],
      [r + 0.079, -0.046, 0.078],
      [r + 0.025, -0.018, 0.067],
    ],
    0.0055,
  )
  return p
})

// Seven segments. Bits run clockwise from the top, then across the centre.
const digits = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f]

function readout(parent: T.Group, glow: T.Material, meter: T.Vector4, panel: boolean, radius = 0) {
  const screen = new T.PlaneGeometry(0.088, 0.033)
  if (panel) screen.scale(3.15, 4.2, 1).translate(0, 0.26, 0.146)
  else screen.translate(0, 0.024, 0.152)
  const pieces = [diffusion(screen, () => 1)]
  if (!panel) {
    const halo = new T.CylinderGeometry(radius + 0.005, radius + 0.005, 0.007, 32, 1, true)
      .rotateX(Math.PI / 2)
      .translate(0, 0, 0.1)
    pieces.push(diffusion(halo, () => 0.86))
  }
  const geometry = panel ? pieces[0] : mergeGeometries(pieces)!
  const indicator = new T.Mesh(geometry, glow)
  indicator.name = 'Gel indicator and control display'
  parent.add(indicator)
  // Update four numbers in the diffuser shader, without touching any textures.
  return (power: number) => {
    indicator.visible = power > 0
    const n = T.MathUtils.clamp(Math.round(power), 0, 200)
    meter.set(
      n >= 100 ? digits[Math.floor(n / 100)] : 0,
      n >= 10 ? digits[Math.floor(n / 10) % 10] : 0,
      digits[n % 10],
      n / 200,
    )
  }
}

const yoke = Parts.template((span: 0.161 | 0.126) => {
  const p = new Parts()
  // Continuous bent steel stirrup with swept corners and a rolled edge.
  const path = new T.Shape()
  const x = span + 0.01
  path.moveTo(-x, 0.021)
  path.lineTo(-x, -0.142)
  path.quadraticCurveTo(-x, -0.198, -x + 0.057, -0.198)
  path.lineTo(x - 0.057, -0.198)
  path.quadraticCurveTo(x, -0.198, x, -0.142)
  path.lineTo(x, 0.021)
  path.lineTo(x - 0.019, 0.021)
  path.lineTo(x - 0.019, -0.142)
  path.quadraticCurveTo(x - 0.019, -0.179, x - 0.057, -0.179)
  path.lineTo(-x + 0.057, -0.179)
  path.quadraticCurveTo(-x + 0.019, -0.179, -x + 0.019, -0.142)
  path.lineTo(-x + 0.019, 0.021)
  path.closePath()
  p.add(
    new T.ExtrudeGeometry(path, {
      depth: 0.044,
      bevelSize: 0.003,
      bevelThickness: 0.003,
      bevelSegments: 2,
      curveSegments: 4,
    }),
    { ...f.graphite, roughness: 0.54, metal: 0.31 },
    [0, 0, -0.022],
  )
  for (const s of [-1, 1]) {
    const x = s * span
    // The steel pivot ends inside the tilt lock. A satin bearing face
    // covers the bright steel when viewed from the side.
    p.rod([x - s * 0.04, 0, 0], [x + s * 0.006, 0, 0], 0.026, f.satin, 14, true)
    p.rod([x - s * 0.004, 0, 0], [x + s * 0.026, 0, 0], 0.046, f.black, 20)
    p.rod([x + s * 0.026, 0, 0], [x + s * 0.03, 0, 0], 0.039, f.satin, 20)
    p.rod([x + s * 0.03, 0, 0], [x + s * 0.038, 0, 0], 0.021, f.brass, 16)
    p.rod([x + s * 0.038, 0, 0], [x + s * 0.042, 0, 0], 0.012, f.black, 6)
  }
  p.rod([0, -0.177, 0], [0, -0.232, 0], 0.033, f.black, 16)
  p.rod([0, -0.23, 0], [0, -0.242, 0], 0.027, f.metal, 16)
  p.rod([span + 0.023, 0, 0], [span + 0.045, -0.059, 0.051], 0.011, f.black)
  p.rod([span + 0.04, -0.047, 0.041], [span + 0.049, -0.071, 0.064], 0.014, f.graphite)
  return p
})

const grip = Parts.template(() => {
  const p = new Parts()
  p.rod([0, 0, 0], [0, -0.106, 0], 0.022, f.graphite, 12)
  p.rod([0, -0.081, 0], [0, -0.098, 0], 0.028, f.metal, 16)
  p.rod([-0.039, 0, 0], [0.039, 0, 0], 0.036, f.black, 20)
  for (const s of [-1, 1]) {
    p.rod([s * 0.038, 0, 0], [s * 0.044, 0, 0], 0.03, f.satin, 20)
    p.rod([s * 0.043, 0, 0], [s * 0.05, 0, 0], 0.022, f.brass, 16)
    p.rod([s * 0.048, 0, 0], [s * 0.054, 0, 0], 0.016, f.black, 8)
  }
  p.rod([0.049, 0, 0], [0.058, -0.048, 0.033], 0.009, f.graphite, 10)
  p.rod([0.057, -0.039, 0.027], [0.06, -0.059, 0.041], 0.012, f.black, 10)
  return p
})

// Normalised along -Z from the pivot to the plate. The arm follows
// pitch, while the stand and the lock lever stay upright.
const gripArm = Parts.template(() => {
  const p = new Parts()
  p.barrel(-0.5, 1, 0.014, f.metal, 16)
  p.barrel(-0.73, 0.46, 0.019, f.graphite, 16)
  p.barrel(-0.92, 0.14, 0.024, f.black, 16)
  p.barrel(-0.54, 0.14, 0.022, f.black, 16)
  p.barrel(-0.52, 0.035, 0.023, f.brass, 16)
  return p
})

function diffuser(type: Fixture, head: T.Group, body: T.Group) {
  switch (type) {
    case 'Softbox':
    case 'Stripbox':
    case 'Octabox':
      return softbox(head, type)
    case 'Tube':
      return tube(head)
    case 'LED panel':
      return ledPanel(head)
    case 'Bare bulb':
      return bulb(body)
    case 'Fresnel':
      return fresnel(head)
    case 'Reflector':
    case 'Black flag':
      return card(head, type === 'Reflector')
  }
}

const unlit = new T.Color(0x40434a)

export function fixture(type: Fixture) {
  const group = new T.Group(),
    pivot = new T.Group(),
    head = new T.Group(),
    body = new T.Group(),
    bracket = new T.Group()
  group.name = type
  bracket.name = 'Tilt pivot'
  body.name = 'Lamp mount'
  group.add(pivot, bracket)
  pivot.add(head, body)
  const pole = stand(group)
  const passivePanel = passive(type)
  const meter = new T.Vector4()
  const screen = passivePanel ? cardMaterial() : emitterMaterial(type, meter)
  const panel = new T.Mesh(diffuser(type, head, body), screen)
  panel.name = passivePanel ? type : 'Diffuser'
  if (type === 'Fresnel') panel.position.z = -0.006
  head.add(panel)
  const soft = type === 'Softbox' || type === 'Octabox' || type === 'Stripbox'
  const spot = type === 'Fresnel'
  const arm =
    passivePanel || type === 'Tube' || type === 'LED panel'
      ? gripArm().build(body, 'Telescoping grip arm')
      : undefined
  let powerMeter: ((power: number) => void) | undefined
  let lock: T.Mesh
  if (soft || spot) {
    const r = spot ? 0.122 : 0.09
    lampHousing(r).build(body, spot ? 'Fresnel housing' : 'Monolight and speed ring')
    powerMeter = readout(body, screen, meter, false, r)
    lock = yoke(spot ? 0.161 : 0.126).build(bracket, 'U-yoke and tilt lock')
  } else {
    if (type === 'LED panel') powerMeter = readout(head, screen, meter, true)
    lock = grip().build(bracket, 'Grip head and tilt pin')
  }
  const pin = soft || spot ? 0.22 : 0.092
  const supportDrop = offsetArm(type, head, lock, pin)

  const anchor = new T.Vector3(),
    foot = new T.Vector3(),
    joint = new T.Vector3(),
    aim = new T.Vector3(),
    rear = new T.Vector3(),
    attitude = new T.Matrix4()
  const update = (l: Lamp, selected: boolean) => {
    group.userData.id = l.id
    const [w, h] = dimensions(l)
    const mount = mountDepth(l)
    if (arm) {
      const plate = passivePanel ? 0.059 : type === 'Tube' ? w * 0.7 : 0.15
      arm.scale.z = mount - plate
    }
    if (soft) {
      head.scale.set(w, h, mount - 0.112)
    } else if (spot) {
      const scale = T.MathUtils.clamp(w / 0.13, 0.78, 1.6)
      head.scale.setScalar(scale)
      body.scale.setScalar(scale)
      bracket.scale.setScalar(scale)
    } else if (type === 'Tube') {
      head.scale.set(w, h, w)
    } else if (type === 'Bare bulb') {
      head.scale.setScalar(w)
    } else {
      head.scale.set(w, h, 1)
    }
    // The emitter stays at the diffuser while its stand follows the mount.
    // Tilt about the attachment axle, keeping the post vertical.
    body.position.z = mount
    pivot.position.fromArray(position(l))
    aim.fromArray(target(l))
    attitude.lookAt(pivot.position, aim, vertical)
    pivot.quaternion.setFromRotationMatrix(attitude)
    if (l.roll) pivot.rotateZ(T.MathUtils.degToRad(l.roll))
    rear.setFromMatrixColumn(attitude, 2)
    anchor.copy(pivot.position).addScaledVector(rear, mount * 0.58)
    bracket.position.copy(pivot.position).addScaledVector(rear, mount)
    bracket.rotation.y = Math.atan2(rear.x, rear.z)
    // The stand's label and drag reference follow the tilt pin, even
    // when the riser shortens to accommodate a folded grip arm.
    foot.copy(bracket.position)
    foot.y = Math.max(0.17, foot.y - pin * bracket.scale.y)
    joint.copy(bracket.position)
    joint.y = Math.max(0.17, joint.y - supportDrop(rear.y, mount, bracket.scale.y, l.height))
    pole.update(joint, selected)
    powerMeter?.(l.on ? l.power : 0)
    screen.color.set(type === 'Black flag' ? '#17181a' : l.color)
    if (!l.on || (!passivePanel && !l.power)) screen.color.copy(unlit)
    else if (!passivePanel) {
      screen.color.multiplyScalar(0.47 + Math.sqrt(l.power / 55))
      // Cross the unlit diffuser smoothly at the beginning of a power ramp.
      if (l.power < 10) screen.color.lerp(unlit, 1 - Math.sqrt(l.power / 10))
    }
  }
  return { type, group, update, anchor, foot, pivot, aim, collar: pole.collar }
}

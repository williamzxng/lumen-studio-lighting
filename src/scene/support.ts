import * as T from 'three'
import { cinemaBody } from './cinema.ts'
import { portraitCamera } from '../lighting.ts'
import { ringStroke } from './cameraMarker.ts'
import { Parts, finishes as f, type Point } from './equipmentParts.ts'

const lightFootprint = { radius: 0.31, angle: 0.42 }
// Separate all three feet in the default operator view.
const cameraFootprint = { radius: 0.4, angle: 0.84 }
const tripodHeight = 1.24
const bowlHeight = tripodHeight + 0.036
const shadowScale = 1.72
const tau = Math.PI * 2

// One soft pool of occlusion plus small, darker contact patches under the feet.
export function contact(
  parent: T.Object3D,
  radius: number,
  opacity: number,
  feet = false,
  angle = lightFootprint.angle,
) {
  const footX = new T.Vector3()
  const footZ = new T.Vector3()
  for (let i = 0; i < 3; i++) {
    const a = angle + (tau * i) / 3
    footX.setComponent(i, Math.cos(a) / shadowScale)
    footZ.setComponent(i, Math.sin(a) / shadowScale)
  }
  const m = new T.Mesh(
    new T.PlaneGeometry(radius * 2, radius * 2),
    new T.ShaderMaterial({
      uniforms: {
        strength: { value: opacity },
        tripod: { value: feet },
        footX: { value: footX },
        footZ: { value: footZ },
      },
      vertexShader:
        'varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: /* glsl */ `
        varying vec2 v;
        uniform float strength;
        uniform bool tripod;
        uniform vec3 footX, footZ;
        void main() {
          float a=1.-smoothstep(.08,1.,length(v));
          float opacity=strength*a*a;
          if(tripod){
            vec3 dx=vec3(v.x)-footX;
            vec3 dy=vec3(v.y)+footZ;
            vec3 d2=dx*dx+dy*dy;
            float gap=min(min(d2.x,d2.y),d2.z);
            opacity+=.65*exp2(-310.*gap)+.24*exp2(-52.*gap);
          } else {
            // Tight joint at the rim of the stone, softer falloff beyond.
            opacity=.46*opacity+.42*(1.-smoothstep(.325,.40,length(v)));
          }
          gl_FragColor=vec4(.015,.018,.025,min(.94,opacity));
        }`,
      transparent: true,
      depthWrite: false,
    }),
  )
  m.rotation.x = -Math.PI / 2
  m.position.y = 0.001
  m.raycast = () => {}
  parent.add(m)
  return m
}

function legParts(camera: boolean) {
  const parts = new Parts()
  const height = camera ? tripodHeight : 0.34
  const spreader = camera ? 0.47 : 0.098
  const { radius, angle } = camera ? cameraFootprint : lightFootprint
  for (let i = 0; i < 3; i++) {
    const a = angle + (tau * i) / 3
    const x = Math.cos(a),
      z = Math.sin(a)
    // Offset paired tubes in the tangential direction. The mid-level
    // spreaders connect to a collar, leaving the camera tripod centre open.
    const step = (k: number, lateral = 0): Point => {
      const r = 0.045 + (radius - 0.045) * k
      return [x * r - z * lateral, height * (1 - k) + 0.024 * k, z * r + x * lateral]
    }
    const width = camera ? 0.045 : 0.03
    const bolt = (k: number, half: number, size: number) =>
      parts.rod(step(k, -half), step(k, half), size, f.metal, 6)
    parts.rod(step(0, -width), step(0, width), 0.021, f.graphite, 8)
    bolt(0, width + 0.002, 0.011)
    if (camera) {
      // Open tube ends sit inside the hinge, clamp or foot. The mid-level
      // spreader pivots between the two carbon tubes on its own cross pin.
      for (const s of [-1, 1]) {
        parts.rod(step(0, s * 0.019), step(0.47, s * 0.016), 0.015, f.carbon, 10, true)
        parts.rod(step(0.48, s * 0.016), step(0.76, s * 0.014), 0.013, f.graphite, 8, true)
        parts.rod(step(0.484, s * 0.016), step(0.495, s * 0.016), 0.014, f.metal, 8)
      }
      for (const k of [0.47, 0.76]) {
        parts.rod(step(k - 0.016), step(k + 0.017), 0.036, f.black, 12)
        parts.rod(step(k - 0.021), step(k - 0.015), 0.037, f.satin, 8)
        parts.rod(step(k, 0.024), step(k, 0.047), 0.015, f.graphite, 8)
        parts.rod(step(k, 0.046), step(k, 0.05), 0.008, f.brass, 6)
        parts
          .box([0, 0, 0], [0.021, 0.05, 0.012], f.graphite)
          .rotateZ(0.27)
          .rotateY(-a)
          .translate(...step(k + 0.014, 0.04))
      }
      parts.rod(step(0.76), step(0.98), 0.019, f.carbon, 12, true)
      parts.rod(step(0.774), step(0.783), 0.021, f.metal, 8)
      parts.rod(step(0.65, -0.033), step(0.65, 0.033), 0.017, f.black, 8)
      bolt(0.65, 0.035, 0.008)
    } else {
      parts.rod(step(0), step(0.97), 0.018, f.graphite, 12, true)
      parts.rod(step(0.49), step(0.6), 0.022, f.black, 12)
      bolt(0.54, 0.024, 0.009)
      parts.rod(step(0.035), step(0.086), 0.02, f.black, 10)
    }
    parts.rod([0, spreader, 0], step(camera ? 0.65 : 0.54), camera ? 0.013 : 0.011, f.graphite, 8, true)
    if (camera) {
      const [ex, ey, ez] = step(0.65)
      parts.rod([0, spreader, 0], [ex * 0.5, (ey + spreader) * 0.5, ez * 0.5], 0.016, f.black, 8)
    }
    const boot = camera ? 0.039 : 0.028
    parts.rod(step(camera ? 0.957 : 0.91), step(1), camera ? 0.023 : 0.021, f.black, 8)
    parts.rod(step(camera ? 0.948 : 0.886), step(camera ? 0.958 : 0.912), 0.022, f.satin, 8)
    // A flared rubber shoe, with a flat sole resting on the floor.
    parts.add(new T.CylinderGeometry(0.021, boot, 0.023, 12), f.rubber, [x * radius, 0.0235, z * radius])
    parts.add(new T.CylinderGeometry(boot, boot, 0.012, 12, 1, true), f.black, [
      x * radius,
      0.006,
      z * radius,
    ])
  }
  if (camera) {
    parts.add(new T.CylinderGeometry(0.075, 0.048, 0.045, 16), f.black, [0, height - 0.0245, 0])
    parts.rod([0, height - 0.003, 0], [0, bowlHeight, 0], 0.08, f.graphite, 16)
    parts.rod([0, height + 0.023, 0], [0, height + 0.03, 0], 0.081, f.satin, 16, true)
  } else {
    parts.rod([0, 0.072, 0], [0, height, 0], 0.023, f.graphite, 16)
    parts.rod([0, 0.312, 0], [0, 0.37, 0], 0.049, f.black, 16)
    parts.rod([0, 0.356, 0], [0, 0.363, 0], 0.05, f.brass, 16)
    parts.rod([0.01, 0.347, 0.01], [0.063, 0.347, 0.063], 0.01, f.metal)
    parts.rod([0.039, 0.347, 0.039], [0.056, 0.347, 0.056], 0.018, f.graphite, 12)
    parts.rod([0.048, 0.347, 0.048], [0.06, 0.31, 0.034], 0.012, f.rubber, 10)
    parts.rod([0.056, 0.347, 0.056], [0.058, 0.347, 0.058], 0.008, f.satin, 6)
  }
  parts.rod([0, spreader - 0.023, 0], [0, spreader + 0.023, 0], 0.043, f.black, 16)
  return parts
}

const lightLegs = Parts.template(() => legParts(false))
const lightMast = Parts.template(() => {
  const pole = new Parts()
  pole.rod([0, 0.67, 0], [0, 1, 0], 0.013, f.chrome, 14)
  pole.rod([0, 0.35, 0], [0, 0.68, 0], 0.018, f.satin, 14, true)
  pole.rod([0, 0, 0], [0, 0.36, 0], 0.023, f.graphite, 16, true)
  pole.cable(
    [
      [0.016, 0.05, 0.016],
      [0.032, 0.14, 0.02],
      [0.023, 0.35, 0.012],
      [0.028, 0.49, 0.006],
      [0.015, 0.68, 0.018],
      [0.015, 0.9, 0.012],
      [0, 0.98, 0],
    ],
    0.004,
  )
  return pole
})

const mastLock = Parts.template(() => {
  const p = new Parts()
  p.rod([0, -0.022, 0], [0, 0.024, 0], 0.034, f.black, 16)
  p.rod([0, 0.015, 0], [0, 0.021, 0], 0.035, f.brass, 16)
  p.rod([0, 0.024, 0], [0, 0.029, 0], 0.027, f.metal, 16)
  p.rod([0.027, 0, 0], [0.048, 0, 0], 0.012, f.metal)
  p.rod([0.043, 0, 0], [0.06, 0, 0], 0.02, f.graphite, 12)
  p.add(new T.CylinderGeometry(0.011, 0.014, 0.057, 8).rotateX(-0.45), f.graphite, [0.055, -0.021, 0.01])
  p.rod([0.055, -0.038, 0.018], [0.055, -0.049, 0.024], 0.0145, f.rubber, 8)
  p.rod([0.06, 0, 0], [0.064, 0, 0], 0.008, f.chrome, 6)
  return p
})

export function stand(parent: T.Object3D) {
  const foot = new T.Group()
  parent.add(foot)
  const base = lightLegs().build(foot, 'Folding light stand')
  base.userData.standBase = true
  contact(foot, lightFootprint.radius * shadowScale, 0.31, true)
  const mast = lightMast().build(foot, 'Telescopic sections')
  const levels = [0.36, 0.68, 0.97]
  const locks = mastLock().repeat(foot, 'Riser locks', levels.length)
  const offsets = levels.map((_, i) => {
    const scale = new T.Vector3().setScalar(i === 2 ? 0.85 : 1)
    return new T.Matrix4().makeRotationY(-0.3 - i * 1.13).scale(scale)
  })
  let oldHeight = -1
  const collar = new T.Mesh(
    new T.RingGeometry(0.343, 0.343 + ringStroke, 80),
    new T.MeshBasicMaterial({ color: 0xffb465, side: T.DoubleSide }),
  )
  collar.rotation.x = -Math.PI / 2
  collar.position.y = 0.01
  collar.raycast = () => {}
  foot.add(collar)
  const update = (joint: T.Vector3, selected: boolean) => {
    foot.position.set(joint.x, 0, joint.z)
    collar.visible = selected
    if (oldHeight === joint.y) return
    oldHeight = joint.y
    // Shorten the lower riser on low floor lights. A fixed base height
    // would push the upper locking collars right through an underlight.
    base.scale.y = Math.min(1, joint.y / 0.59)
    mast.position.y = 0.34 * base.scale.y
    const length = joint.y - mast.position.y
    mast.scale.y = length
    for (let i = 0; i < levels.length; i++) {
      const matrix = offsets[i]
      matrix.setPosition(0, mast.position.y + length * levels[i], 0)
      locks.setMatrixAt(i, matrix)
    }
    locks.instanceMatrix.needsUpdate = true
    locks.computeBoundingSphere()
    locks.computeBoundingBox()
  }
  return { collar, update }
}

export function photoCamera(feed?: T.Texture) {
  const group = new T.Group()
  group.name = 'Portrait camera'
  const legs = legParts(true).build(group, 'Twin-tube camera tripod')
  const shadow = contact(group, cameraFootprint.radius * shadowScale, 0.21, true, cameraFootprint.angle)
  group.position.set(portraitCamera[0], 0, portraitCamera[2])
  const rig = cinemaBody(group, feed)
  rig.position.y = portraitCamera[1]
  rig.rotation.x = -0.035
  // A pick volume follows the swivelling body, including the flip-out LCD.
  // Only use it after actual geometry misses, so a lamp in front wins.
  const bodyBox = new T.Box3(new T.Vector3(-0.13, -0.15, -0.43), new T.Vector3(0.13, 0.18, 0.24))
  const lcdBox = new T.Box3(new T.Vector3(-0.29, 0.1, -0.05), new T.Vector3(-0.08, 0.23, 0.08))
  const box = new T.Box3(),
    local = new T.Ray(),
    inverse = new T.Matrix4()
  const hit = new T.Vector3(),
    axis = new T.Vector3(),
    top = new T.Vector3()
  // Reduce the diagram's footprint on a tight orbit. Keep the optical
  // centre at its real height and extend the legs to meet the smaller head.
  function fit(height: number, scale: number) {
    rig.position.y = height
    rig.scale.setScalar(scale)
    shadow.scale.setScalar(scale)
    const close = (height - 0.155 * scale) / bowlHeight
    const normal = (height - 0.155) / (portraitCamera[1] - 0.155)
    const extension = T.MathUtils.lerp(close, normal, T.MathUtils.smoothstep(scale, 0.8, 1))
    legs.scale.set(scale, extension, scale)
  }
  function grip(ray: T.Ray, padding: number) {
    const scale = rig.scale.x
    local.copy(ray).applyMatrix4(inverse.copy(rig.matrixWorld).invert())
    for (const bounds of [bodyBox, lcdBox]) {
      if (local.intersectBox(box.copy(bounds).expandByScalar(padding / scale), hit))
        return hit.clone().applyMatrix4(rig.matrixWorld)
    }
    // Include the space between the tubes, narrowing towards the collar.
    top.copy(group.position).setY(rig.position.y - 0.155 * scale)
    const gap = ray.distanceSqToSegment(group.position, top, hit, axis)
    const radius = T.MathUtils.lerp(cameraFootprint.radius, 0.055, axis.y / top.y) * scale + padding
    if (gap <= radius * radius) return hit.clone()
  }
  return Object.assign(group, { body: rig, grip, legs, fit })
}

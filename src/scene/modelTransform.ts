import { MathUtils, Quaternion, Vector2, Vector3, type Camera } from 'three'
import {
  cameraDefaults,
  clamp,
  fittedModel,
  modelScaleLimits,
  plinthRadius,
  type ModelPose,
  type Rig,
} from '../lighting.ts'
import { modelAxes, subjectFrame } from './subject.ts'

const up = new Vector3(0, 1, 0)
const heightLimit = 0.85
const position = (pose: ModelPose) => new Vector3(pose.x, pose.y, pose.z)

// A picked surface point belongs to its mesh. Tracking the centre (including
// the user's vertical offset) works across models and can be kept.
export function withoutModelTargets<T extends Rig>(rig: T): T {
  const surface = rig.stage?.focus?.point.some((n) => n !== 0)
  const targeted = rig.lights.some((lamp) => lamp.pick)
  if (!surface && !targeted) return rig
  return {
    ...rig,
    stage: surface ? { ...rig.stage!, focus: undefined } : rig.stage,
    lights: targeted
      ? rig.lights.map((lamp) => (lamp.pick ? { ...lamp, pick: undefined } : lamp))
      : rig.lights,
  }
}

// A portrait-only preview for placing a model on a blank set. Never commit
// this lamp or its neutral exposure to the user's rig.
export function workLightRig(rig: Rig): Rig {
  const { centre } = subjectFrame(rig)
  const { aperture, shutter, iso } = cameraDefaults
  return {
    ...rig,
    exposure: 0,
    camera: { ...(rig.camera ?? cameraDefaults), aperture, shutter, iso },
    lights: [
      {
        id: 'work',
        name: 'Temporary work light',
        type: 'Softbox',
        color: '#ffffff',
        on: true,
        power: 90,
        size: 115,
        beam: 55,
        aim: 'Face',
        azimuth: -32,
        stage: rig.stage,
        distance: 1.35 * (rig.stage?.scale ?? 1),
        height: Math.max(0.65, centre.y + 0.55),
        aimPoint: centre.toArray(),
      },
    ],
  }
}

export function resetTool(pose: ModelPose, tool: 'translate' | 'rotate' | 'scale'): ModelPose {
  switch (tool) {
    case 'translate':
      return { ...pose, x: 0, y: 0, z: 0 }
    case 'rotate':
      return { ...pose, rx: 0, ry: 0, rz: 0, seat: 0 }
    case 'scale':
      return { ...pose, scale: fittedModel.scale }
  }
}

// Store placement in set coordinates so turning the object never swings
// its centre around the pedestal. Express edits along the visible handles.
export function setPosition(centre: Vector3, sceneTurn: number, height: number) {
  const result = centre.clone().applyAxisAngle(up, -MathUtils.degToRad(sceneTurn))
  result.y -= height
  return result
}

// Clip a drag along its original line at the cap edge. Clamping X and Z
// separately would make a diagonal handle slide sideways on the boundary.
function moveRange(start: Vector3, direction: Vector3, radius: number) {
  let min = -Infinity,
    max = Infinity
  const a = direction.x ** 2 + direction.z ** 2
  if (a > 1e-12) {
    const b = start.x * direction.x + start.z * direction.z
    const c = start.x ** 2 + start.z ** 2 - radius ** 2
    const root = Math.sqrt(Math.max(0, b * b - a * c))
    min = (-b - root) / a
    max = (-b + root) / a
  }
  if (Math.abs(direction.y) > 1e-6) {
    const lo = (-heightLimit - start.y) / direction.y
    const hi = (heightLimit - start.y) / direction.y
    min = Math.max(min, Math.min(lo, hi))
    max = Math.min(max, Math.max(lo, hi))
  }
  return { min: Math.min(0, min), max: Math.max(0, max) }
}

export function moveModel(
  pose: ModelPose,
  target: Vector3,
  snap = false,
  radius = plinthRadius,
): ModelPose {
  const start = position(pose)
  const delta = target.clone().sub(start)
  const length = delta.length()
  if (!Number.isFinite(length) || length < 1e-10) return pose
  delta.normalize()
  const { max } = moveRange(start, delta, radius)
  const p = start.addScaledVector(delta, Math.min(max, length))
  // Give pointer users a 5 mm catch around the centre. Numeric edits stay exact.
  if (snap && Math.hypot(p.x, p.z) < 0.005 && Math.hypot(pose.x - p.x, pose.z - p.z) > 1e-8)
    p.x = p.z = 0
  return { ...pose, x: p.x, y: p.y, z: p.z }
}

export function localAxis(turn: number, pose: ModelPose, axis: 'x' | 'y' | 'z', radius = plinthRadius) {
  const rotation = modelAxes(turn, pose)
  const direction = new Vector3()
  direction[axis] = 1
  direction.applyQuaternion(rotation)
  const start = position(pose)
  const value = start.dot(direction)
  const { min, max } = moveRange(start, direction, radius)
  // At a tangent the whole available span can be narrower than a millimetre.
  const mm = Math.round(value * 1000)
  return {
    value: mm / 10,
    min: Math.min(mm, Math.ceil((value + min) * 1000 - 1e-8)) / 10,
    max: Math.max(mm, Math.floor((value + max) * 1000 + 1e-8)) / 10,
    move: (cm: number) =>
      moveModel(pose, start.clone().addScaledVector(direction, cm / 100 - value), false, radius),
  }
}

// Scale with pointer travel along the projected handle. Use a fixed drag
// distance even if a handle points nearly at the lens or is grabbed at its base.
export function scaleDrag(
  camera: Camera,
  centre: Vector3,
  rotation: Quaternion,
  axis: string,
  start: Vector2,
  width: number,
  height: number,
  size: number,
  scale: number,
) {
  const screen = (v: Vector3) => {
    const p = v.project(camera)
    return new Vector2(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2)
  }
  const origin = screen(centre.clone())
  const radial = start.clone().sub(origin)
  let direction = radial.clone()
  if (axis === 'X' || axis === 'Y' || axis === 'Z') {
    const unit = new Vector3(Number(axis === 'X'), Number(axis === 'Y'), Number(axis === 'Z'))
    direction = screen(unit.applyQuaternion(rotation).multiplyScalar(0.05).add(centre)).sub(origin)
    if (direction.dot(radial) < 0) direction.negate()
  }
  if (axis === 'XYZ' || direction.lengthSq() < 1e-8) direction.set(1, -1)
  direction.normalize()
  const distance = Math.max(85, height * size * 0.14)
  return (point: Vector2) =>
    clamp(
      scale * (1 + point.clone().sub(start).dot(direction) / distance),
      modelScaleLimits.min,
      modelScaleLimits.max,
    )
}

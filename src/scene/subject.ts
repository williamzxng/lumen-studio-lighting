import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { ModelPose, Rig } from '../lighting.ts'

export type FocusPoint = { point: [number, number, number]; lift: number }
export type StageSettings = {
  // Legacy serialized key for the horizontal spacing multiplier.
  scale: number
  height: number
  diameter: number
  visible: boolean
  focus?: FocusPoint
}
export const baseHeight = 1.04
// Imported geometry is already grounded at the top of the plinth. Scale about
// that plane so the bottom stays put and the camera follows the new centre.
export function scaledHeight(height: number, scale: number) {
  return baseHeight + (height - baseHeight) * scale
}
// The cap surrounds the seated cast with clearance for the bevel.
export const plinthRadius = 0.205
export const defaultStage: StageSettings = {
  scale: 1,
  height: baseHeight,
  diameter: plinthRadius * 2,
  visible: true,
}

export const podiumTop = (stage = defaultStage) => (stage.visible ? stage.height : 0)
export const podiumRadius = (stage = defaultStage) => (stage.visible ? stage.diameter / 2 : 0.85)
export const stageOffset = (stage = defaultStage) => podiumTop(stage) - baseHeight
const up = new Vector3(0, 1, 0)
const rad = MathUtils.degToRad

export function localRotation(pose: ModelPose) {
  return new Euler(rad(pose.rx), rad(pose.ry), rad(pose.rz), 'YXZ')
}

export function modelAxes(turn: number, pose: ModelPose) {
  return new Quaternion()
    .setFromAxisAngle(up, rad(turn))
    .multiply(new Quaternion().setFromEuler(localRotation(pose)))
}

export function pivotHeight(subjectY: number, pose: ModelPose) {
  return subjectY + (pose.seat ?? 0) * pose.scale
}

// The set carries translation with it. The subject dial spins the object
// in place around its fitted centre, even after a manual rotation.
export function subjectFrame({ turn, sceneTurn, modelPose: pose, subjectY, stage = defaultStage }: Rig) {
  const rotation = pose ? modelAxes(turn, pose) : new Quaternion().setFromAxisAngle(up, rad(turn))
  const position = new Vector3()
  const centre = new Vector3(0, subjectY ?? 1.38, 0)
  if (pose && subjectY !== undefined) {
    centre.y = pivotHeight(subjectY, pose)
    centre.add(new Vector3(pose.x, pose.y, pose.z).applyAxisAngle(up, rad(sceneTurn ?? 0)))
    const pivot = scaledHeight(subjectY, 1 / pose.scale)
    position
      .set(0, -pivot * pose.scale, 0)
      .applyQuaternion(rotation)
      .add(centre)
  }
  position.y += stageOffset(stage)
  centre.y += stageOffset(stage)
  return { rotation, position, centre, scale: pose?.scale ?? 1 }
}

// Pick in portrait space once. Store the displacement in the fitted mesh's
// coordinates, so the selected feature survives editing the pose or the room.
export function pickFocus(rig: Rig, hit: Vector3): FocusPoint {
  const { rotation, centre, scale } = subjectFrame(rig)
  const point = hit.clone().sub(centre).applyQuaternion(rotation.invert()).divideScalar(scale)
  return { point: point.toArray(), lift: 0 }
}
export function resolveFocus(rig: Rig, focus: FocusPoint) {
  const { rotation, centre, scale } = subjectFrame(rig)
  const point = new Vector3()
    .fromArray(focus.point)
    .multiplyScalar(scale)
    .applyQuaternion(rotation)
    .add(centre)
  point.y += focus.lift
  return point.toArray()
}

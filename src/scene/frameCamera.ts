import {
  MathUtils,
  Mesh,
  Quaternion,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
  type BufferGeometry,
} from 'three'
import {
  baseHeight,
  defaultStage,
  plinthRadius,
  cameraDefaults,
  type ModelPose,
  cameraPosition,
  portraitAim,
  portraitZoom,
  lensFov,
  type Rig,
} from '../lighting.ts'

import { PedestalGeometry, podiumTrim } from './pedestal.ts'
import { subjectFrame, localRotation } from './subject.ts'
export { subjectFrame, localRotation, modelAxes, pivotHeight } from './subject.ts'

export function placePodium(object: Object3D, { stage = defaultStage }: Rig) {
  object.visible = stage.visible
  const radius = stage.diameter / (2 * plinthRadius)
  object.scale.set(radius, stage.height / baseHeight, radius)
  if (object instanceof Mesh && object.geometry instanceof PedestalGeometry)
    object.geometry.setTrim(podiumTrim(stage))
}
export function placeSubject(object: Object3D, rig: Rig) {
  const { rotation, position, scale } = subjectFrame(rig)
  object.quaternion.copy(rotation)
  object.scale.setScalar(scale)
  object.position.copy(position)
}

// Only scan vertices on an explicit placement command. An axis-aligned
// bounding box would leave a tilted or rounded object hovering.
export function seatModel(geometry: BufferGeometry, pivot: number, pose: ModelPose): ModelPose {
  const points = geometry.getAttribute('position')
  const index = geometry.index
  const rotation = new Quaternion().setFromEuler(localRotation(pose))
  const point = new Vector3()
  let bottom = Infinity
  for (let i = 0; i < (index?.count ?? points.count); i++) {
    point.fromBufferAttribute(points, index ? index.getX(i) : i)
    point.y -= pivot
    bottom = Math.min(bottom, point.applyQuaternion(rotation).y)
  }
  return { ...pose, x: 0, y: 0, z: 0, seat: baseHeight - pivot - bottom }
}

// Apply offsets in camera-local axes after tracking the subject. The portrait uses
// the already rotated shot, the physical monitor uses the tripod's world bearing.
export function frameCamera(
  camera: PerspectiveCamera,
  rig: Rig,
  angle: number,
  scale: number,
  gate = 21.9,
) {
  const c = rig.camera ?? cameraDefaults
  camera.position.fromArray(cameraPosition(angle, c))
  // Keep the portrait and the tripod screen in sync for macro shots. Retain
  // the original depth precision once the camera is a metre away.
  camera.near = MathUtils.lerp(0.005, 0.1, MathUtils.smoothstep(c.distance, 0.5, 1))
  camera.far = 50
  camera.lookAt(...portraitAim(rig))
  if (c.tilt) camera.rotateX((c.tilt * Math.PI) / 180)
  if (c.roll) camera.rotateZ((c.roll * Math.PI) / 180)
  camera.zoom = scale * portraitZoom(rig.zoom)
  camera.fov = lensFov(c.focalLength, gate)
  camera.updateProjectionMatrix()
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector2, Vector3 } from 'three'
import { fittedModel, plinthRadius, presets, shotRig, worldRig } from '../src/lighting.ts'
import { localAxis, moveModel, resetTool, scaleDrag, setPosition } from '../src/scene/modelTransform.ts'
import { pivotHeight, subjectFrame } from '../src/scene/frameCamera.ts'

const pose = { ...fittedModel, rx: -27, ry: 33, rz: 49, scale: 1.3, seat: -0.018 }
const rig = { ...presets[0], subjectY: 1.35, turn: 44, cameraAngle: 82, sceneTurn: -27, modelPose: pose }

test('The three Move fields follow the visible model axes in both cameras, even after turning the set', () => {
  for (const view of [shotRig(rig), worldRig(rig)]) {
    const frame = subjectFrame(view)
    for (const axis of ['x', 'y', 'z'] as const) {
      const moved = localAxis(rig.turn, pose, axis).move(6.2)
      const actual = subjectFrame({ ...view, modelPose: moved })
      const delta = new Vector3()
      delta[axis] = 0.062
      const expected = frame.centre.clone().add(delta.applyQuaternion(frame.rotation))
      assert(actual.centre.distanceTo(expected) < 1e-9)
      const recovered = setPosition(expected, view.sceneTurn!, pivotHeight(view.subjectY!, pose))
      const dragged = moveModel(pose, recovered, true)
      for (const key of ['x', 'y', 'z'] as const) {
        assert(Math.abs(localAxis(rig.turn, dragged, key).value - (key === axis ? 6.2 : 0)) < 1e-9)
      }
    }
  }
})

test('Move follows its drag line to the circular rim, catches the centre, and permits fine numeric placement', () => {
  const start = { ...pose, x: 0.04, z: -0.02 }
  const delta = new Vector3(0.51, 0.12, 0.74)
  const point = new Vector3(start.x, start.y, start.z)
  const atRim = moveModel(start, point.clone().add(delta), true)
  assert(Math.abs(Math.hypot(atRim.x, atRim.z) - plinthRadius) < 1e-9)
  assert(new Vector3(atRim.x, atRim.y, atRim.z).sub(point).cross(delta).length() < 1e-10)
  const snapped = moveModel(start, new Vector3(0.002, 0.036, -0.003), true)
  assert.equal(snapped.x, 0)
  assert.equal(snapped.z, 0)
  assert.equal(snapped.y, 0.036)
  const fine = localAxis(0, fittedModel, 'x').move(0.1)
  assert.equal(fine.x, 0.001)
  assert.equal(localAxis(0, fittedModel, 'y').move(1000).y, 0.85)
  const edge = { ...fittedModel, x: plinthRadius }
  const tangent = localAxis(0, edge, 'z')
  assert.equal(tangent.move(18).z, 0)
})

test('Uniform scale follows the projected local direction without jumps near the centre or flips across the pivot', () => {
  const camera = new PerspectiveCamera(21.9, 1, 0.1, 20)
  camera.position.z = 2
  camera.updateMatrixWorld()
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
  const scale = (x: number, y: number, axis: string) =>
    scaleDrag(camera, new Vector3(), turn, axis, new Vector2(x, y), 800, 800, 1, 1)
  const a = scale(400, 300, 'X')
  const b = scale(400, 500, 'X')
  const close = scale(400, 399, 'X')
  const centre = scale(400, 400, 'XYZ')
  assert.equal(a(new Vector2(400, 280)), b(new Vector2(400, 520)))
  assert.equal(a(new Vector2(400, 280)), close(new Vector2(400, 379)))
  assert.equal(a(new Vector2(450, 300)), 1)
  assert.equal(a(new Vector2(400, 850)), 0.25)
  assert.equal(a(new Vector2(400, 76)), 3)
  assert.equal(a(new Vector2(400, -148)), 5)
  assert.equal(a(new Vector2(400, -900)), 10)
  assert.equal(centre(new Vector2(400, 400)), 1)
  assert(centre(new Vector2(402, 398)) < 1.04)
})

test('Per-tool resets preserve unrelated placement edits', () => {
  const current = { ...pose, x: 0.03, y: 0.02, z: -0.04 }
  assert.deepEqual(resetTool(current, 'translate'), pose)
  assert.deepEqual(resetTool(current, 'rotate'), { ...current, rx: 0, ry: 0, rz: 0, seat: 0 })
  assert.deepEqual(resetTool(current, 'scale'), { ...current, scale: 1 })
})

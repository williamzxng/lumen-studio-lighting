import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { cameraDefaults, defaultStage, presets, shotRig, worldRig } from '../src/lighting.ts'
import { frameCamera } from '../src/scene/frameCamera.ts'
import { extendPaper, surround } from '../src/scene/model.ts'
import { sweepReturn } from '../src/scene/sweepReturn.ts'

test('spacing moves all four walls, preserves the 70 cm cove and restores the original geometry', () => {
  const wall = new T.Mesh(surround())
  const g = wall.geometry
  const positions = g.getAttribute('position')
  const initial = positions.array.slice()
  const camera = new T.PerspectiveCamera()
  camera.position.set(0, 1.45, 2.12)
  const extension = new T.Vector3()
  for (const scale of [0.5, 1.35, 4, 2.1, 1]) {
    extendPaper(wall, camera, extension, scale)
    assert.equal(extension.length(), 0)
    const r = 2.55 * Math.max(1, scale)
    g.computeBoundingBox()
    for (const axis of ['x', 'z'] as const) {
      assert.ok(Math.abs(g.boundingBox!.max[axis] - r) < 1e-6)
      assert.ok(Math.abs(g.boundingBox!.min[axis] + r) < 1e-6)
    }
    for (let i = 0; i < positions.count; i++) {
      const x = Math.abs(positions.getX(i)) - (r - 0.7)
      const z = Math.abs(positions.getZ(i)) - (r - 0.7)
      const y = positions.getY(i)
      const dist = Math.hypot(x, z, y < 1 ? y - 0.7 : y - 6.3)
      assert.ok(Math.abs(dist - 0.7) < 1e-6)
    }
  }
  assert.deepEqual(positions.array, initial)
})

test('both cameras see continuous paper for low, long, rotated and reversed shots', () => {
  const wall = new T.Mesh(surround())
  const camera = new T.PerspectiveCamera()
  const extension = new T.Vector3()
  const ray = new T.Raycaster()
  for (const scale of [1, 4]) {
    for (const height of [0.25, 1.455]) {
      for (const cameraAngle of [0, 45, 90, 139, 180]) {
        const input = {
          ...presets[0],
          cameraAngle,
          camera: { ...cameraDefaults, height, distance: 5 },
          stage: { ...defaultStage, scale },
        }
        const offsets = [shotRig(input), worldRig(input)].map((rig, i) => {
          frameCamera(camera, rig, i ? cameraAngle : 0, 1)
          wall.rotation.y = T.MathUtils.degToRad(rig.sceneTurn ?? 0)
          wall.updateMatrixWorld()
          extendPaper(wall, camera, extension, scale)
          ray.ray.origin.copy(camera.position)
          for (const y of [-1, 1, 0]) {
            if (y) ray.ray.direction.set(0, y, 0)
            else ray.ray.direction.copy(camera.position).setY(0).normalize().negate()
            const hit = ray.intersectObject(wall)[0]
            assert.ok(hit && hit.distance > camera.near && hit.distance < camera.far)
            if (!y) assert.ok(hit.distance > (5 + 2.55) * scale - 0.2)
          }
          return extension.clone()
        })
        assert.ok(offsets[0].distanceTo(offsets[1]) < 1e-7)
      }
    }
  }
})

test('a wider room reduces wall return from a fixed lamp and resets the sample cache', () => {
  const source = {
    origin: new T.Vector3(0, 1.39, 0),
    normal: new T.Vector3(0, 0, -1),
    side: new T.Vector3(0.2, 0, 0),
    up: new T.Vector3(0, 0.2, 0),
    radiance: new T.Color(1, 1, 1),
    cutoff: 0,
    shape: 0,
  }
  const reflected = (spread?: number, height?: number) => {
    const back = new T.Matrix3()
    sweepReturn(
      new T.Matrix3(),
      back,
      new T.Matrix3(),
      new T.Color(1, 1, 1),
      [source],
      1,
      height,
      spread,
    )
    return back.elements[6]
  }
  for (const height of [undefined, 0.6]) {
    const original = reflected(undefined, height)
    assert.equal(original, reflected(0.5, height))
    assert.ok(reflected(2, height) < original)
    assert.ok(reflected(4, height) < reflected(2, height))
    assert.equal(reflected(1, height), original)
  }
})

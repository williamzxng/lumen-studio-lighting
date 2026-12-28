import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { newLamp, passive, presets, types } from '../src/lighting.ts'
import { aboveFloor, minimumHeight } from '../src/scene/clearance.ts'
import { fixture } from '../src/scene/equipment.ts'

// Check actual transformed mesh vertices, including cables, the lip of
// each modifier, the speed ring and the bottom of the upright yoke.
function lowestVertex(root: T.Object3D) {
  let low = Infinity
  const point = new T.Vector3()
  root.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    const a = mesh.geometry.getAttribute('position')
    for (let i = 0; i < a.count; i++)
      low = Math.min(low, point.fromBufferAttribute(a, i).applyMatrix4(mesh.matrixWorld).y)
  })
  return low
}

test('A low fixture keeps its housing, modifier and yoke above the floor', () => {
  for (const type of types) {
    const model = fixture(type)
    const lamp = newLamp(type, 1)
    for (const size of [4, lamp.size, 108, 115, 145])
      for (const aim of ['Face', 'Chest', 'Backdrop'] as const)
        for (const distance of [0.45, 1.84])
          for (const azimuth of [-180, -4, 90]) {
            const l = aboveFloor({ ...lamp, aim, size, distance, azimuth, height: 0.58 })
            assert.equal(l.height, minimumHeight(l))
            assert.equal(aboveFloor(l), l)
            model.update(l, false)
            model.group.updateMatrixWorld(true)
            const yoke = lowestVertex(model.group.getObjectByName('Tilt pivot')!)
            const floor = Math.min(lowestVertex(model.pivot), yoke)
            assert.ok(floor > 0.005, type + ' at ' + JSON.stringify(l))
            // The lowest stand must still reach the yoke without sliding
            // through it when a large head is pointed sharply upward.
            assert.ok(Math.abs(model.foot.y - yoke) < 0.04)
          }
  }
})

test('Floor clearance leaves presets and sub-centimetre drags unchanged when safe', () => {
  for (const p of presets) for (const lamp of p.lights) assert.equal(aboveFloor(lamp), lamp, p.name)
  const adjusted = { ...newLamp('Octabox', 1), height: 0.99121 }
  assert.equal(aboveFloor(adjusted), adjusted)
  const large = { ...adjusted, size: 145, distance: 0.45 }
  assert.ok(minimumHeight(large) > minimumHeight({ ...large, distance: 1.84 }))
})

test('A steeply tilted light clears its yoke, offset arm and riser', () => {
  const lights = presets
    .filter((p) => ['overhead', 'cloud', 'noon', 'stage'].includes(p.id))
    .flatMap((p) => p.lights)
  for (const type of types)
    lights.push({ ...newLamp(type, 1), size: 145, distance: 0.45, height: 2.85, azimuth: 0 })

  for (const lamp of lights) {
    const model = fixture(lamp.type)
    model.update(lamp, false)
    model.group.updateMatrixWorld(true)
    const face = model.pivot.getObjectByName(passive(lamp.type) ? lamp.type : 'Diffuser')!
    const yoke = model.group.getObjectByName('Tilt pivot')!.children[0]
    const post = model.group.getObjectByName('Telescopic sections')!
    for (const support of [yoke, post]) {
      assert.ok(support instanceof T.Mesh)
      const tree = new MeshBVH(support.geometry, { indirect: true })
      const inverse = support.matrixWorld.clone().invert()
      for (const part of face.parent!.children) {
        if (!(part instanceof T.Mesh)) continue
        const transform = inverse.clone().multiply(part.matrixWorld)
        assert.ok(
          !tree.intersectsGeometry(part.geometry, transform),
          lamp.type + ' / ' + part.name + ' / ' + support.name,
        )
      }
    }
  }
})

test('Rolled light and card corners clear the floor in the studio', () => {
  for (const type of types) {
    const model = fixture(type)
    for (const roll of [-135, -90, -45, 15, 45, 60, 90, 120, 166])
      for (const aim of ['Face', 'Chest', 'Backdrop'] as const) {
        const lamp = aboveFloor({
          ...newLamp(type, 1),
          size: 145,
          distance: 1.84,
          roll,
          aim,
          height: 0.58,
        })
        model.update(lamp, false)
        model.group.updateMatrixWorld(true)
        assert.ok(lowestVertex(model.pivot) > 0.005, JSON.stringify(lamp))
      }
  }
})

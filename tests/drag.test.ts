import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  defaultStage,
  position,
  presets,
  standPosition,
  studioHome,
  types,
  sizes,
  worldLights,
  wrap,
  type Lamp,
} from '../src/lighting.ts'
import { minimumHeight } from '../src/scene/clearance.ts'
import {
  beginLightDrag,
  dragLight,
  constrainGrip,
  labelLayout,
  moveOnFloor,
} from '../src/scene/movement.ts'

const key = presets[0].lights[0]
const point = (lamp: Lamp) => new Vector3(...position(lamp))

// Actual home and overhead perspectives at the short desktop layout.
function view(top: boolean) {
  const width = 512,
    height = 483
  const fov = (2 * Math.atan(top ? 2.58 / 34 : 2.29 / 11.15) * 180) / Math.PI
  const camera = new PerspectiveCamera(fov, width / height, 0.08, 90)
  camera.position.fromArray(top ? [0, 34, 0.21] : studioHome.position)
  camera.lookAt(...(top ? [0, 0, 0.2] : studioHome.target))
  camera.updateMatrixWorld(true)
  function project(x: number, z: number, y = key.height) {
    const p = new Vector3(x, y, z).project(camera)
    return { clientX: ((1 + p.x) * width) / 2, clientY: ((1 - p.y) * height) / 2, shiftKey: false }
  }
  return { camera, top, width, height, project }
}

test('A drag through the centre follows an arc, even when a single pixel crosses the axis', () => {
  for (const top of [false, true])
    for (const z of [0, 0.01, -0.01, 0.22, -0.22]) {
      const v = view(top)
      const drag = beginLightDrag(
        { ...key, ...moveOnFloor(-1, z) },
        v.project(-1, z),
        { x: 48, y: 170 },
        'fixture',
        v,
      )
      let previous = point(drag.lamp)
      for (let i = -99; i <= 100; i++) {
        const x = i / 100
        dragLight(drag, v.project(x, z))
        const p = point(drag.lamp)
        assert.ok(drag.lamp.distance >= 0.45 && drag.lamp.distance <= 1.84)
        if (Math.abs(x) < 0.5) {
          assert.ok(previous.distanceTo(p) < 0.021, 'one centimetre of travel must not flip the light')
          assert.ok(previous.distanceTo(p) > 0.003, 'keep moving instead of pausing at the plinth')
        }
        previous = p
      }
      assert.ok(previous.distanceTo(new Vector3(1, key.height, z)) < 1e-8)
    }
})

test('Following the inner rim keeps the chosen angle and returns to the starting pose', () => {
  const v = view(false)
  const lamp = { ...key, distance: 0.45, azimuth: 0 }
  const drag = beginLightDrag(lamp, v.project(0, 0.45), { x: 160, y: 200 }, 'fixture', v)
  for (let a = 5; a <= 360; a += 5) {
    const { x, z } = point({ ...lamp, azimuth: a })
    dragLight(drag, v.project(x, z))
    assert.ok(Math.abs(wrap(drag.lamp.azimuth - a)) < 1e-6)
    assert.ok(Math.abs(drag.lamp.distance - 0.45) < 1e-8)
  }
})

test('Switching Shift during a drag only applies new travel along the intended axis', () => {
  for (const top of [false, true]) {
    const v = view(top)
    const start = { clientX: 95, clientY: 150, shiftKey: false }
    const grip = { x: 95, y: 150 }
    const drag = beginLightDrag(key, start, grip, 'label', v)
    const moved = { clientX: 124, clientY: 205, shiftKey: false }
    dragLight(drag, moved)
    const onFloor = drag.lamp
    assert.equal(onFloor.height, key.height)
    assert.equal(dragLight(drag, { ...moved, shiftKey: true }), undefined)
    dragLight(drag, { ...moved, clientY: 204, shiftKey: true })
    assert.ok(drag.lamp.height > key.height && drag.lamp.height - key.height < 0.02)
    assert.equal(drag.lamp.azimuth, onFloor.azimuth)
    assert.equal(drag.lamp.distance, onFloor.distance)
    assert.deepEqual(grip, { x: 124, y: 204 })
    dragLight(drag, { clientX: 156, clientY: 182, shiftKey: true })
    const lifted = drag.lamp
    assert.deepEqual(grip, { x: 124, y: 182 })
    dragLight(drag, { clientX: 157, clientY: 182, shiftKey: false })
    assert.equal(drag.lamp.height, lifted.height)
    assert.ok(point(lifted).distanceTo(point(drag.lamp)) < 0.02)
    assert.deepEqual(grip, { x: 125, y: 182 })
  }
})

test('The height handle stays vertical, respects floor clearance and suppresses blocked updates', () => {
  const v = view(false)
  const lamp = { ...key, size: 145 }
  const drag = beginLightDrag(
    lamp,
    { clientX: 88, clientY: 115, shiftKey: false },
    { x: 88, y: 115 },
    'height',
    v,
  )
  dragLight(drag, { clientX: 238, clientY: 455, shiftKey: false })
  assert.equal(drag.lamp.height, minimumHeight(lamp))
  assert.equal(drag.lamp.azimuth, lamp.azimuth)
  assert.equal(drag.lamp.distance, lamp.distance)
  assert.equal(dragLight(drag, { clientX: 248, clientY: 471, shiftKey: true }), undefined)
  assert.equal(drag.grip.x, 88)
})

test('Mesh drag keeps the label on its side across centre and slides clear of the toolbar', () => {
  const v = view(false)
  const z = 0.74
  const initial = v.project(-0.6, z)
  const grip = { x: initial.clientX - 75, y: initial.clientY - 31 }
  const drag = beginLightDrag({ ...key, ...moveOnFloor(-0.6, z) }, initial, grip, 'fixture', v)
  let old = grip.x
  for (let i = -59; i <= 60; i++) {
    const cursor = v.project(i / 100, z)
    dragLight(drag, cursor)
    const anchor = { x: cursor.clientX, y: cursor.clientY, w: 78 }
    const held = constrainGrip(grip, anchor, v.width, v.height)
    const label = labelLayout([anchor], v.width, v.height, 0, held)[0]
    assert.ok(Math.abs(label.x - old) < 4)
    assert.ok(label.x < anchor.x)
    old = label.x
  }
  let y = 65
  for (let x = 125; x < 222; x++) {
    const label = constrainGrip({ x, y: 5 }, { x, y: 60, w: 78 }, 512, 483)
    assert.ok(Math.abs(label.y - y) <= 1)
    if (x - 39 < 124) assert.ok(label.y >= 65)
    y = label.y
  }
})

test('Stand drags track the grabbed leg on the floor, including tilted lamps and rotated backdrops', () => {
  for (const type of types)
    for (const aim of ['Face', 'Backdrop'] as const)
      for (const top of [true, false]) {
        const v = view(top)
        const [lamp] = worldLights(
          [{ ...key, type, aim, size: sizes[type], azimuth: -44, distance: 1.21 }],
          77,
        )
        const destination = { ...lamp, azimuth: 61, distance: 1.09 }
        const stand = (l: Lamp) => new Vector3(...standPosition(l))
        const offset = new Vector3(0.14, 0.08, -0.08)
        const start = stand(lamp).add(offset),
          end = stand(destination).add(offset)
        const d = beginLightDrag(
          lamp,
          v.project(start.x, start.z, start.y),
          { x: 200, y: 120 },
          'base',
          v,
          start,
        )
        const patch = dragLight(d, v.project(end.x, end.z, end.y))
        assert.ok(patch, type)
        assert.equal(d.lamp.height, lamp.height)
        assert.ok(stand(d.lamp).distanceTo(stand(destination)) < 1e-6, type + ' ' + aim)
        dragLight(d, v.project(start.x, start.z, start.y))
        assert.ok(point(d.lamp).distanceTo(point(lamp)) < 1e-6)
      }
})

test('A floor drag tracks the pointer in metres and saves the base distance once', () => {
  for (const scale of [0.75, 1, 2.5, 4]) {
    const stage = { ...defaultStage, scale }
    const v = view(true)
    const [lamp] = worldLights([{ ...key, distance: 1, azimuth: 90 }], 0, undefined, stage)
    const drag = beginLightDrag(lamp, v.project(scale, 0), { x: 100, y: 100 }, 'fixture', v)
    for (const r of [1.2, 1.6, 0.65, 0.3, 2]) {
      const patch = dragLight(drag, v.project(scale * r, 0))
      assert(patch)
      const expected = Math.min(1.84, Math.max(0.45, r))
      assert(Math.abs(patch.distance - expected) < 1e-6)
      assert(Math.abs(drag.lamp.distance - expected * scale) < 1e-6)
      assert.equal(patch.height, key.height)
    }
  }
})

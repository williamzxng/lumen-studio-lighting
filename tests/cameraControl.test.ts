import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cameraKey, cameraScrub, dialAngle } from '../src/cameraControl.ts'
import { cameraPosition, presets, shotAngle, wrap } from '../src/lighting.ts'
import { moveTripod, studioAngle, type Session } from '../src/useEditor.ts'
import { cameraGripRadius, cameraMarker, ringStroke } from '../src/scene/cameraMarker.ts'
import { StudioView } from '../src/scene/studioView.ts'

test('Camera dial seeks the track and retains the grab offset across repeated revolutions', () => {
  const right = cameraScrub(0, 191, 372, 12)
  assert.equal(right(0), 0)
  assert.equal(right(179), 179)
  assert.equal(right(1), 180)
  assert.equal(right(1), -179)
  assert.equal(right(720), -179)
  assert.equal(right(-182), -1)
  assert.equal(right(-180), 179)
  assert.equal(right(181), 0)
  assert.equal(cameraScrub(25, 0, 372, 12)(0), -180)
  assert.equal(cameraScrub(0, 372, 372, 12)(0), 180)
  const touch = cameraScrub(-90, 33, 115, 15)
  assert.equal(touch(0), -90)
  for (let i = 0; i < 100; i++) touch(0.25)
  assert.equal(touch(0), 0)
})

test('Camera keyboard, precise entry and view direction share the tripod’s angle', () => {
  assert.equal(cameraKey(180, 'ArrowRight'), -179)
  assert.equal(cameraKey(-180, 'ArrowLeft'), 179)
  assert.equal(cameraKey(-175, 'ArrowDown', true), 175)
  assert.equal(cameraKey(171, 'PageUp'), -174)
  assert.equal(cameraKey(15, 'End'), 180)
  assert.equal(cameraKey(-15, 'Home'), -180)
  assert.equal(cameraKey(15, 'Tab'), undefined)
  assert.equal(dialAngle(-721.9), -2)
  const angle = cameraScrub(0, 66, 132, 12)(10)
  assert.equal(angle, 30)
  assert.ok(cameraPosition(angle)[0] > 0)
  assert.equal(shotAngle({ ...presets[0], cameraAngle: angle, sceneTurn: 12 }), -18)
})

test('The slider follows the tripod and direct drags move it without turning the room', () => {
  const base = presets[0]
  let edit: Session = { base, rig: { ...base, sceneTurn: 15 }, selected: '', tripodAngle: 0 }
  for (const angle of [69, 180, -179, -95, 0]) {
    const before = edit.tripodAngle
    edit = { ...edit, rig: { ...edit.rig, cameraAngle: angle } }
    assert.equal(studioAngle(edit), wrap(15 - angle + before))
    const room = studioAngle(edit)
    for (const tripod of [28, 179, -171, -63.5]) {
      edit = moveTripod(edit, tripod)
      assert.equal(studioAngle(edit), room)
      assert.equal(wrap(studioAngle(edit) - tripod), wrap(shotAngle(edit.rig)))
      assert.equal(edit.rig.sceneTurn, 15)
    }
  }
})

test('The orbit marker starts hidden and matches the stand ring stroke', () => {
  const marker = cameraMarker()
  assert.equal(marker.visible, false)
  const points = marker.geometry.getAttribute('position')
  const a = new T.Vector3().fromBufferAttribute(points, 0)
  const b = new T.Vector3().fromBufferAttribute(points, 1)
  assert.ok(Math.abs(a.distanceTo(b) - ringStroke) < 1e-6)
  marker.geometry.dispose()
  marker.material.dispose()
})

test('The orbit marker stays in frame and inside the draggable disc throughout a full orbit', () => {
  const marker = cameraMarker()
  const points = marker.geometry.getAttribute('position')
  const camera = new T.PerspectiveCamera()
  const controls = new OrbitControls(camera)
  const panel = { clientWidth: 340, clientHeight: 445 }
  Object.defineProperty(controls, 'domElement', { value: panel })
  const view = new StudioView(camera, controls)
  const v = new T.Vector3()
  for (const width of [340, 510, 740, 1400]) {
    panel.clientWidth = width
    view.project(width / 510)
    for (const top of [true, false]) {
      view.go(top, false)
      camera.updateMatrixWorld()
      for (let a = -180; a < 180; a += 5) {
        marker.position.fromArray(cameraPosition(a)).setY(0.012)
        marker.rotation.y = T.MathUtils.degToRad(a)
        marker.updateMatrixWorld()
        for (let i = 0; i < points.count; i++) {
          v.fromBufferAttribute(points, i)
          assert.ok(v.length() <= cameraGripRadius)
          v.applyMatrix4(marker.matrixWorld).project(camera)
          assert.ok(Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98)
        }
      }
    }
  }
  marker.geometry.dispose()
  marker.material.dispose()
})

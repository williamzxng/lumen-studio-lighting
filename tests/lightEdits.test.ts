import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { defaultStage, presets, shotRig, target, type FocusPoint } from '../src/lighting.ts'
import { nameLight, resetLight } from '../src/lightEdits.ts'
import { numericEntry } from '../src/numeric.ts'
import { outputFrame } from '../src/output.ts'
import { fixture } from '../src/scene/equipment.ts'
import { makeEmitter, orient } from '../src/scene/emitters.ts'
import { lightKeys } from '../src/scene/relighting.ts'
import { fragment, fromFragment, parseSetup, setup } from '../src/setup.ts'
import { beginStudy, changeStudy } from '../src/study.ts'
import { blenderLights } from '../src/usd.ts'

const base = presets[0]
const [key, fill, rim] = base.lights
const pick: FocusPoint = { point: [-0.12, 0.2, 0.01], lift: 0 }
const custom = { ...rim, pick, roll: 47, locked: true, name: '主光灯 "01"' }
const rig = { ...base, lights: [key, fill, custom], cameraAngle: 31, sceneTurn: -71 }

test('Reset applies to one light, preserves its label and respects the lock even in Learn', () => {
  const edited = { ...custom, power: 12, azimuth: 15, temperature: 8700 }
  const restored = resetLight(edited, rim)
  assert.equal(restored.name, custom.name)
  assert.equal(restored.azimuth, 15)
  assert.equal(restored.power, rim.power)
  assert.equal(restored.temperature, undefined)
  assert.equal(restored.roll, 47)
  const manual = resetLight({ ...edited, locked: false }, rim)
  assert.equal(manual.roll, undefined)
  assert.equal(manual.pick, undefined)
  assert.equal(manual.azimuth, rim.azimuth)
  const study = beginStudy({ ...rig, lights: [edited] })
  assert.equal(changeStudy(study, { distance: 1.8 }), study)
  assert.equal(changeStudy(study, { power: 192 }).lights[0].power, 192)
})

test('A role name never redirects a lamp until the user chooses to change aim', () => {
  assert.deepEqual(nameLight(key, 'Backdrop', base.lights), { name: 'Backdrop' })
  assert.deepEqual(nameLight(fill, 'Key', base.lights), { name: 'Key 2' })
  assert.equal(nameLight(fill, 'Key', [...base.lights, { ...rim, name: 'Key 2' }]).name, 'Key 3')
  assert.equal(nameLight(fill, 'a'.repeat(60), [{ ...rim, name: 'A'.repeat(60) }]).name!.length, 60)
})

test('Old and new light rows can coexist in setup links and JSON', () => {
  const linked = fromFragment(fragment(rig))
  assert.deepEqual(
    linked.lights.map((l) => l.pick),
    [undefined, undefined, pick],
  )
  assert.deepEqual(linked.lights[2], { ...custom, id: 'shared-2' })
  assert.deepEqual(parseSetup(JSON.stringify(setup(rig))).lights, rig.lights)
  for (const changes of [{ pick: { point: [1, 2, 3], lift: 0 } }, { locked: 'false' }, { roll: 181 }]) {
    assert.throws(() => setup({ ...base, lights: [{ ...custom, ...changes }] as typeof base.lights }))
  }
})

test('The shared focus, per-light target, roll, cache and USD all agree with the 3D fixture', () => {
  const aimed = {
    ...rig,
    stage: { ...defaultStage, focus: { point: [0, 0, 0] as [number, number, number], lift: 0 } },
  }
  const shot = shotRig(aimed)
  const lamp = shot.lights[2]
  assert.deepEqual(target(shot.lights[0]), shot.aimPoint)
  assert.notDeepEqual(target(lamp), shot.aimPoint)
  const model = fixture(lamp.type)
  model.update(lamp, false)
  const emitter = makeEmitter()
  orient(emitter, lamp)
  const side = emitter.side.clone().normalize()
  assert.ok(side.distanceTo(new Vector3(1, 0, 0).applyQuaternion(model.pivot.quaternion)) < 1e-7)
  assert.notEqual(lightKeys(shot, [lamp], [])[0], lightKeys(shot, [{ ...lamp, roll: 0 }], [])[0])
  assert.notEqual(
    lightKeys(shot, [lamp], [])[0],
    lightKeys(shot, [{ ...lamp, aimPoint: undefined }], [])[0],
  )
  const usd = blenderLights('Test', aimed)!
  assert.ok(usd.includes('lumenName = ' + JSON.stringify(custom.name)))
  const mat = usd.split('xformOp:transform = ((').at(-1)!.split(')')[0].split(',').map(Number)
  assert.ok(new Vector3(side.x, -side.z, side.y).distanceTo(new Vector3().fromArray(mat)) < 1e-7)
})

test('Decimal input accepts local separators and rejects incomplete values', () => {
  for (const s of ['3,75', '3.75', '٣٫٧٥', '۳٫۷۵']) assert.equal(numericEntry(s), 3.75)
  for (const s of [null, '', '-', '3.4.5', '4m']) assert.ok(Number.isNaN(numericEntry(s)))
})

test('Export centre crops match the requested aspect and preserve native dimensions by default', () => {
  const f = outputFrame(2352, 2449)
  assert.equal(f.width, 2352)
  assert.equal(f.height, 2449)
  const crop = outputFrame(1920, 1080, { aspect: 4 / 5, width: 864 })
  assert.deepEqual(
    [crop.sx, crop.sy, crop.sw, crop.sh, crop.width, crop.height],
    [528, 0, 864, 1080, 864, 1080],
  )
  const wide = outputFrame(1280, 1800, { aspect: 16 / 9, width: 1280 })
  assert.deepEqual([wide.sy, wide.height], [540, 720])
  const large = outputFrame(1280, 1800, { aspect: 1, width: 1e7 })
  assert.equal(large.width, 2400)
})

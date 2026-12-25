import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color } from 'three'
import { presets, neutralColour, neutralRig, modifier } from '../src/lighting.ts'
import { controls, exercise, beginStudy, changeStudy, keepStudy, studyLights } from '../src/study.ts'

const three = presets[0]
const [key, fill, rim] = three.lights
const luminance = (hex: string) => {
  const c = new Color(hex)
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}
test('Neutral keeps linear luminance within 8-bit rounding and leaves greys unchanged', () => {
  for (let i = 0; i <= 255; ++i) {
    const grey = '#' + i.toString(16).padStart(2, '0').repeat(3)
    assert.equal(neutralColour(grey), grey)
  }
  for (const hex of [
    '#ff0000',
    '#00ff00',
    '#0000ff',
    ...presets.flatMap((p) => [p.sweep, ...p.lights.map((l) => l.color)]),
  ]) {
    const grey = neutralColour(hex)
    assert.match(grey, /^#([0-9a-f]{2})\1\1$/)
    assert.ok(Math.abs(luminance(grey) - luminance(hex)) < 0.0045)
    assert.equal(neutralColour(hex, 0), hex)
    for (const mix of [0.25, 0.5, 0.75]) {
      assert.ok(Math.abs(luminance(neutralColour(hex, mix)) - luminance(hex)) < 0.0045)
    }
  }
})

test('Monochrome keeps the original light transport, including gels and backdrop', () => {
  for (const p of presets) {
    const original = structuredClone(p)
    const n = neutralRig(p)
    assert.equal(n.lights, p.lights)
    assert.equal(n.sweep, p.sweep)
    assert.deepEqual(n, neutralRig(n))
    assert.deepEqual(n, { ...p, monochrome: true })
    assert.deepEqual(p, original)
  }
  const mixed = { ...three, lights: [{ ...key, temperature: 3500, on: false }, fill, rim] }
  assert.equal(neutralRig(mixed).lights[0].temperature, 3500)
  assert.equal(mixed.lights[0].temperature, 3500)
})

test('Every preset has a distinct setup and a working exercise for each light', () => {
  assert.equal(new Set(presets.map((p) => JSON.stringify(p.lights))).size, presets.length)
  const titles = new Set<string>()
  for (const p of presets) {
    titles.add(exercise(p, p.lights[0]).title)
    for (const lamp of p.lights) {
      const { instruction, control } = exercise(p, lamp)
      assert.ok(instruction.length > 20)
      assert.ok(
        lamp[control] >= controls[control].min && lamp[control] <= controls[control].max,
        p.name + ' ' + control,
      )
      if (control === 'beam') assert.equal(lamp.type, 'Fresnel')
    }
  }
  assert.equal(titles.size, presets.length)
})

test('Learn builds up a rig, isolates and removes lights, then keeps only deliberate edits', () => {
  const original = { ...three, lights: [key, { ...fill, on: false }, rim] }
  const study = beginStudy(original)
  const switches = (s: typeof study) => studyLights(s).map((l) => l.on)
  assert.deepEqual(switches(study), [true, false, false])
  const step = { ...study, index: 1 }
  assert.deepEqual(switches(step), [true, true, false])
  assert.deepEqual(switches({ ...step, index: 2 }), [true, true, true])
  assert.deepEqual(switches({ ...step, mode: 'solo' }), [false, true, false])
  assert.deepEqual(switches({ ...step, mode: 'without' }), [true, false, true])
  const edit = changeStudy({ ...step, mode: 'without' }, { power: 124 })
  assert.equal(edit.mode, 'build')
  assert.equal(study.lights[1].power, fill.power)
  assert.deepEqual(keepStudy(original, edit), [key, { ...fill, on: false, power: 124 }, rim])
  assert.equal(original.lights[1].power, fill.power)
})
test('A setup beginning with a card starts its lesson on an emitter and retains its original order', () => {
  const card = modifier('Reflector', 4, key)
  const rig = { ...three, lights: [card, key, fill] }
  const study = beginStudy(rig)
  assert.equal(study.lights[0].id, key.id)
  const moved = changeStudy({ ...study, index: 1 }, { distance: 0.71 })
  assert.deepEqual(keepStudy(rig, moved), [{ ...card, distance: 0.71 }, key, fill])
})

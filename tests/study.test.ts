import { lightRole, lightRoles } from '../src/lightRoles.ts'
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

test('Built-in lessons keep their authored order through power edits and start with the right prompt', () => {
  for (const preset of presets) {
    const rig = { ...preset, lights: preset.lights.map((l) => ({ ...l, power: 40 })) }
    assert.deepEqual(beginStudy(rig, preset).lights, rig.lights)
    assert.deepEqual(exercise(preset, rig.lights[0]), exercise(preset, preset.lights[0]))
  }
  const ember = presets.find((p) => p.id === 'ember')!
  assert.equal(beginStudy(ember).lights[0].name, 'Backdrop')
  assert.equal(exercise(ember, ember.lights[0]).title, 'Paint the background')
})

test('Role matching tolerates spacing, case and numbers while leaving arbitrary labels alone', () => {
  for (const name of lightRoles) {
    assert.equal(lightRole('  ' + name.toUpperCase().replace(' ', '   ') + '  '), name)
    const lamp = { ...key, name, id: 'new' }
    assert.notEqual(exercise(three, lamp).title, 'See what this light adds')
  }
  assert.equal(lightRole('  fiLL   Light #2 '), 'Fill')
  assert.equal(lightRole('backlight'), 'Rim')
  assert.equal(lightRole('BACKGROUND light'), 'Backdrop')
  for (const name of ['Key lime', 'Sunset fill', 'constructor', '__proto__', 'Light 3']) {
    assert.equal(lightRole(name), undefined)
    assert.equal(exercise(three, { ...key, name }).title, 'See what this light adds')
  }
})

test('Renaming the first light changes its lesson and sequence without reordering the rig', () => {
  const original = {
    ...three,
    lights: [{ ...key, name: ' rIM ', on: false }, { ...fill, name: 'Key' }, rim],
  }
  const before = structuredClone(original)
  const lesson = beginStudy(original, three)
  assert.deepEqual(
    lesson.lights.map((l) => l.id),
    [fill.id, key.id, rim.id],
  )
  assert.equal(exercise(three, lesson.lights[1]).title, 'Outline the hair')
  const edit = changeStudy({ ...lesson, index: 1 }, { azimuth: 123 })
  assert.deepEqual(
    studyLights(edit).map((l) => l.on),
    [true, true, false],
  )
  assert.deepEqual(keepStudy(original, edit), [
    { ...original.lights[0], azimuth: 123 },
    original.lights[1],
    rim,
  ])
  assert.deepEqual(original, before)
})

test('Custom rigs order duplicate roles stably and use role prompts instead of old preset slots', () => {
  const lights = ['Backdrop', 'Rim', 'Fill 2', 'Key', 'fill', 'Edge'].map((name, i) => ({
    ...key,
    id: String(i),
    name,
  }))
  const saved = { ...three, id: 'my-rig', lights }
  const lesson = beginStudy(saved, saved)
  assert.deepEqual(
    lesson.lights.map((l) => l.id),
    ['3', '2', '4', '1', '5', '0'],
  )
  assert.equal(exercise(saved, lesson.lights[0]).title, 'Shape the face')
  assert.equal(exercise(saved, lesson.lights[1]).title, 'Control the contrast')
  assert.equal(exercise(saved, lights[0]).control, 'power')
  assert.equal(exercise(saved, { ...lights[0], type: 'Fresnel' }).control, 'beam')
  assert.equal(exercise(saved, { ...lights[0], type: 'Black flag' }).title, 'Cut a beam')
  const aqua = presets.find((p) => p.id === 'aqua')!
  assert.equal(exercise(aqua, { ...aqua.lights[0], name: 'Rim' }).title, 'Outline the hair')
  assert.equal(
    exercise(
      aqua,
      aqua.lights.find((l) => l.name === 'Rim')!,
    ).title,
    'Separate the jaw',
  )
})

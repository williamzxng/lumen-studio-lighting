import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presets, modifier } from '../src/lighting.ts'
import { beginStudy, studyLights, exercise } from '../src/study.ts'
import { studyFade } from '../src/studyFade.ts'
import { lessonNote } from '../src/scene/lessonNote.ts'
import { covers, overlaps, toolbarEdge } from '../src/scene/markerBounds.ts'

const original = presets[0]
const learn = beginStudy(original)
const key = studyLights(learn)
const fill = studyLights({ ...learn, index: 1 })
const rim = studyLights({ ...learn, index: 2 })

test('Entering Learn dims the rig and eases the first light up, even on a one-light preset', () => {
  for (const preset of presets) {
    const step = beginStudy(preset)
    const first = studyLights(step)
    const fade = studyFade(preset.lights, first, true)!
    assert.deepEqual(fade(0), preset.lights)
    assert.ok(fade(165)[0].power < 0.02 * first[0].power)
    assert.ok(fade(165)[0].power > 0)
    assert.ok(
      fade(165)
        .slice(1)
        .every((l) => !l.on),
    )
    assert.ok(fade(360)[0].power > fade(165)[0].power)
    assert.ok(fade(360)[0].power < first[0].power)
    assert.equal(fade(900), first)
  }
})
test('Fixture notes stay within two short sentences, including modifiers', () => {
  for (const preset of presets) {
    const first = preset.lights[0]
    for (const lamp of [
      ...preset.lights,
      modifier('Reflector', 4, first),
      modifier('Black flag', 5, first),
    ]) {
      const { instruction } = exercise(preset, lamp)
      assert.ok(instruction.length <= 54, instruction)
      assert.match(instruction, /^[^.?!]+[.?!]( [^.?!]+[.?!])?$/)
    }
  }
})
test('Advancing, backtracking and leaving Learn preserve the edited powers', () => {
  const before = structuredClone(fill)
  const fade = studyFade(key, fill)!
  assert.deepEqual(fade(0), key)
  const mid = fade(140)
  assert.ok(mid[1].power > 0 && mid[1].power < fill[1].power)
  assert.equal(mid[0], fill[0])
  assert.equal(mid[2], fill[2])
  const reverse = studyFade(mid, key)!
  assert.deepEqual(reverse(0), mid)
  assert.ok(reverse(140)[1].power < mid[1].power)
  assert.equal(reverse(500), key)
  const exit = studyFade(mid, original.lights)!
  assert.equal(exit(500), original.lights)
  assert.deepEqual(fill, before)
  assert.equal(studyFade(rim, original.lights), undefined)
})
test('Learn matches the source by id when a card comes first and never treats cards as lamps', () => {
  const card = modifier('Reflector', 4, key[0])
  const custom = { ...original, lights: [card, ...original.lights] }
  const first = studyLights(beginStudy(custom))
  const fade = studyFade(custom.lights, first, true)!
  assert.equal(fade(0)[0].power, original.lights[0].power)
  assert.equal(fade(170)[1], first[1])
  assert.equal(fade(500)[1], first[1])
})
test('The current lesson stays in view, clear of the face, other pins and studio controls', () => {
  for (const [width, height, w, h] of [
    [390, 332, 170, 95],
    [450, 730, 180, 119],
    [850, 620, 218, 104],
  ]) {
    const labels = [
      { x: 64, y: height * 0.38, w: 92 },
      { x: width - 60, y: height * 0.52, w: 89 },
      { x: width * 0.68, y: height * 0.23, w: 90 },
      { x: 75, y: height * 0.73, w: 111 },
    ]
    const head = {
      left: width / 2 - 30,
      right: width / 2 + 30,
      top: height * 0.42,
      bottom: height * 0.62,
    }
    for (let index = 0; index < labels.length; index++) {
      const note = { ...lessonNote(index, labels, labels, head, width, height, w, h), w }
      assert.ok(note.x - w / 2 >= 7 && note.x + w / 2 <= width - 7)
      assert.ok(note.y - h / 2 >= toolbarEdge(note.x, w, width) - 8 && note.y + h / 2 <= height - 7)
      assert.ok(
        Math.abs(Math.abs(note.pin.y - note.y) - h / 2 - 21) < 0.001,
        JSON.stringify({ note, width, index }),
      )
      assert.ok(Math.abs(note.pin.x - note.x) < w / 2)
      assert.ok(!covers(note.pin, head))
      assert.ok(labels.every((l, i) => i === index || !overlaps(note.pin, l)))
      assert.ok(!covers(note, head, h / 2), JSON.stringify({ width, index, note, head }))
      assert.ok(
        labels.every((label, i) => !overlaps(i === index ? note.pin : label, note, h / 2 + 15)),
        JSON.stringify({ width, index, note }),
      )
    }
  }
})

test('Phone fill caption stays on the right with a short leader and stable placement', () => {
  const labels = [
    { x: 61, y: 65, w: 61 },
    { x: 321, y: 78, w: 84 },
    { x: 265, y: 65, w: 59 },
  ]
  const lamps = [
    { x: 102, y: 90 },
    { x: 286, y: 107 },
    { x: 222, y: 43 },
  ]
  const head = { left: 161, right: 211, top: 89, bottom: 157 }
  const camera = [
    { x: 201, y: 163 },
    { x: 215, y: 231 },
  ]
  for (const height of [77, 93]) {
    const position = (previous?: ReturnType<typeof lessonNote>) =>
      lessonNote(1, labels, lamps, head, 375, 267, 169, height, previous, camera)
    const result = position()
    assert.ok(result.pin.x > head.right)
    assert.ok(Math.hypot(result.pin.x - lamps[1].x, result.pin.y - lamps[1].y) < 130)
    assert.ok(result.x > head.right)
    assert.ok(!covers({ ...result, w: 169 }, head, height / 2))
    assert.deepEqual(position(result), result)
  }
})

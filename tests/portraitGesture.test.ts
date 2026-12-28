import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPortraitGesture } from '../src/portraitGesture.ts'
import { sameEdit } from '../src/useEditor.ts'

const frame = { turn: 21, zoom: 100 }
const touch = (pointerId: number, clientX: number, clientY = 180, pointerType = 'touch') => ({
  pointerId,
  clientX,
  clientY,
  pointerType,
})
const near = (actual: number | undefined, expected: number) =>
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-8,
    String(actual) + ' vs ' + expected,
  )

test('Orbit, pinch, and orbit again without replaying previous travel or ending undo early', () => {
  for (const releasing of [1, 2]) {
    const g = createPortraitGesture()
    assert.ok(g.start(touch(1, 110), frame))
    near(g.move(touch(1, 130))?.turn, 29.6)
    assert.ok(g.start(touch(2, 260), frame))
    assert.equal(g.move(touch(1, 130)), undefined)
    assert.deepEqual(g.move(touch(2, 325)), { zoom: 150 })
    assert.equal(g.end(releasing), false)
    assert.equal(g.end(releasing), false) // implicit lost capture after pointerup
    assert.equal(g.move(touch(releasing, 0)), undefined)
    const remaining = releasing === 1 ? 2 : 1
    const x = remaining === 1 ? 130 : 325
    assert.equal(g.move(touch(remaining, x)), undefined)
    near(g.move(touch(remaining, x + 1))?.turn, 30.03)
    assert.equal(g.end(remaining), true)
    assert.equal(g.end(remaining), false)
    assert.equal(g.active, false)
    assert.equal(g.canDoubleClick, false)
  }
})

test('Pinch uses the full two-dimensional span, clips once and returns to the original scale', () => {
  const g = createPortraitGesture()
  g.start(touch(3, 40, 80), frame)
  g.start(touch(7, 100, 160), frame)
  assert.deepEqual(g.move(touch(7, 160, 240)), { zoom: 200 })
  assert.deepEqual(g.move(touch(7, 220, 320)), { zoom: 300 })
  assert.equal(g.move(touch(7, 280, 400)), undefined)
  assert.deepEqual(g.move(touch(7, 100, 160)), { zoom: 100 })
  assert.deepEqual(g.move(touch(7, 40, 80)), { zoom: 25 })
  assert.deepEqual(g.move(touch(7, 100, 160)), { zoom: 100 })
  assert.equal(g.end(), true)
  assert.equal(g.end(7), false)
  assert.equal(g.move(touch(3, 390, 540)), undefined)
})

test('A second input source or extra finger cannot steal a gesture', () => {
  const g = createPortraitGesture()
  assert.ok(g.start(touch(5, 100), frame))
  assert.equal(g.start(touch(99, 0, 60, 'mouse'), frame), false)
  assert.equal(g.start(touch(5, 50), frame), false)
  assert.ok(g.start(touch(8, 200), frame))
  assert.equal(g.start(touch(10, 64), frame), false)
  assert.equal(g.move(touch(10, 360)), undefined)
  assert.equal(g.end(10), false)
  assert.equal(g.active, true)
  assert.deepEqual(g.move(touch(5, 90)), { zoom: 110 })
  assert.ok(g.end())
  assert.ok(g.start(touch(2, 200, 80, 'mouse'), frame))
  assert.equal(g.start(touch(3, 120), frame), false)
  assert.ok(g.end(2))
  assert.ok(g.canDoubleClick)
})

test('Translating a pinch retains scale at either limit in either event order', () => {
  for (const zoom of [25, 100, 300])
    for (const order of [
      [1, 2],
      [2, 1],
    ]) {
      const g = createPortraitGesture()
      g.start(touch(1, 100), { ...frame, zoom })
      g.start(touch(2, 200), { ...frame, zoom })
      let end = zoom
      for (const id of order) end = g.move(touch(id, id * 100 + 18))?.zoom ?? end
      near(end, zoom)
    }
})

test('Held portrait and light drags survive pauses and end independently of key repeats', () => {
  const portrait = Symbol('portrait'),
    fixture = Symbol('fixture')
  assert.ok(sameEdit(portrait, portrait, 3500))
  assert.ok(sameEdit(fixture, fixture, 6000))
  assert.ok(!sameEdit(portrait, fixture, 0))
  assert.ok(!sameEdit(portrait, '', 0))
  assert.ok(!sameEdit(portrait, 'zoom', 0))
  assert.ok(sameEdit('zoom', 'zoom', 640))
  assert.ok(!sameEdit('zoom', 'zoom', 730))
  assert.ok(!sameEdit('keynudge', 'keynudge', 900))
  assert.ok(!sameEdit('', '', 0))
})

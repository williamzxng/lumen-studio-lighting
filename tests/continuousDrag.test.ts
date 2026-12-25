import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beginScrub } from '../src/continuousDrag.ts'

// Stub capture, including a browser that would grant pointer lock if asked.
function mouse() {
  const window = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 700 })
  const document = new EventTarget()
  let held = false,
    requests = 0,
    finishes = 0
  const canvas = {
    style: { cursor: '' },
    requestPointerLock() {
      requests++
    },
    setPointerCapture() {
      held = true
    },
    hasPointerCapture() {
      return held
    },
    releasePointerCapture() {
      held = false
    },
  }
  Object.assign(globalThis, { window, document, cancelAnimationFrame: () => {} })
  const deltas: number[][] = []
  const start = { pointerId: 3, clientX: 50, clientY: 140, isTrusted: true }
  const end = beginScrub(
    canvas as unknown as HTMLCanvasElement,
    start as PointerEvent,
    (x, y) => deltas.push([x, y]),
    () => {
      finishes++
    },
  )
  function send(type: string, fields: object = {}) {
    const on = ['blur', 'keydown'].includes(type) ? window : document
    on.dispatchEvent(
      Object.assign(
        new Event(type, { cancelable: true }),
        { pointerId: 3, buttons: 1, button: 0, clientX: 58, clientY: 146 },
        fields,
      ),
    )
  }
  const status = () => ({ held, requests, finishes, cursor: canvas.style.cursor })
  return { deltas, send, end, status }
}
const released = { held: false, requests: 0, finishes: 1, cursor: '' }

test('A visible captured pointer crosses panel bounds without requesting pointer lock', () => {
  const { deltas, send, end, status } = mouse()
  send('pointermove')
  assert.deepEqual(status(), { ...released, held: true, finishes: 0, cursor: 'grabbing' })
  send('pointermove', { clientX: 1100, clientY: 120 })
  send('pointerup')
  send('mouseup')
  send('pointermove')
  end()
  assert.deepEqual(deltas, [
    [8, 6],
    [1042, -26],
  ])
  assert.deepEqual(status(), released)
})
test('Holding still never drifts and reversing at a display edge is immediate', () => {
  const { send, status, deltas } = mouse()
  send('pointermove', { clientX: 999, clientY: 140 })
  send('pointermove', { clientX: 999, clientY: 140, movementX: 0 })
  send('pointermove', { clientX: 999, clientY: 140, movementX: 4 })
  send('pointermove', { clientX: 991, clientY: 140, movementX: -8 })
  send('pointerup')
  assert.deepEqual(deltas, [
    [949, 0],
    [4, 0],
    [-8, 0],
  ])
  assert.deepEqual(status(), released)
})
test('Wheel travel continues a held gesture at the edge, with no movement after release', () => {
  const { send, status, deltas } = mouse()
  send('wheel', { deltaX: 0, deltaY: 20 })
  send('wheel', { deltaX: -20, deltaY: 1 })
  send('wheel', { deltaX: 0, deltaY: 20, ctrlKey: true })
  send('mouseup')
  send('wheel', { deltaX: 0, deltaY: 20 })
  assert.deepEqual(deltas, [
    [-11, 0],
    [11, 0],
  ])
  assert.deepEqual(status(), released)
})
test('Release, cancellation, lost capture, blur and disposal finish exactly once', () => {
  for (const event of [
    'pointerup',
    'pointercancel',
    'keydown',
    'blur',
    'lostpointercapture',
    'dispose',
  ]) {
    const { send, end, status } = mouse()
    send('pointermove', { pointerId: 7 })
    if (event === 'dispose') end()
    else send(event, { key: 'Escape' })
    send('mouseup')
    assert.deepEqual(status(), released, event)
  }
})

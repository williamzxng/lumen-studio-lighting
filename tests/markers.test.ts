import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Mesh, OrthographicCamera } from 'three'
import {
  subjectBounds,
  thumbnailCrop,
  trackLabel,
  measurementLabel,
  covers,
  overlaps,
  toolbarEdge,
  type Label,
} from '../src/scene/markerBounds.ts'
import { constrainGrip, labelLayout } from '../src/scene/movement.ts'

const subject = { left: 206.8, right: 276.9, top: 145.8, bottom: 234.4 }

test('Toolbars on either side of a name preserve its grip point', () => {
  for (const shift of [39, -39, 42, -42, 13, 0]) {
    const grip = { x: shift < 0 ? 458 : 54, y: 155 }
    const anchor = { x: grip.x, y: 190, w: 80 + 2 * Math.abs(shift) }
    const held = constrainGrip(grip, anchor, 512, 483, subject, undefined, shift)
    assert.equal(held.x - shift, grip.x)
    assert.equal(held.y, grip.y)
  }
})

test('Subject clearance follows the actual mesh and leaves room above and below', () => {
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 10)
  camera.position.z = 3
  camera.updateMatrixWorld()
  const head = new Mesh(new BoxGeometry(1, 2, 0.5))
  head.position.x = 0.5
  head.updateMatrixWorld()
  const crop = thumbnailCrop(subjectBounds(head, camera, 400, 400, 0))
  assert.equal(crop.x + crop.width / 2, 250)
  assert.equal(crop.y + crop.height / 2, 200)
  assert.equal(200 / crop.height, 0.9)
  assert.equal(crop.width / crop.height, 340 / 300)
  assert.deepEqual(subjectBounds(head, camera, 400, 400), {
    left: 189,
    right: 311,
    top: 89,
    bottom: 311,
  })
  head.rotation.z = Math.PI / 2
  head.updateMatrixWorld()
  const next = subjectBounds(head, camera, 400, 400)
  assert(Math.abs(thumbnailCrop(subjectBounds(head, camera, 400, 400, 0)).height - crop.height) < 1e-6)
  assert.ok(Math.abs(next.top - 139) < 1e-6 && Math.abs(next.left - 139) < 1e-6)
})

test('Six fixtures leave a short leader above the middle LED panel', () => {
  // 512 × 483 perspective projection after adding a softbox, panel, and softbox.
  const anchors = [
    [138, 146, 51],
    [404, 188, 46],
    [306, 70, 51],
    [387, 98, 66],
    [215, 85, 66],
    [59, 160, 94],
  ].map(([x, y, w]) => ({ x, y, w }))
  const pins = labelLayout(anchors, 512, 483, 5, undefined, undefined, subject)
  assert.equal(pins[4].x, 215)
  assert.ok(pins[4].y < 60 && pins[4].y >= 17)
  assert.deepEqual(labelLayout(anchors, 512, 483, 5, undefined, pins, subject), pins)
})

test('A grip crosses the head smoothly along a single edge in either direction', () => {
  for (const horizontal of [true, false])
    for (const direction of [1, -1]) {
      const grip = { x: 242, y: 188 }
      let previous: Label | undefined
      for (let n = -100; n <= 100; n++) {
        if (horizontal) grip.x = 242 + direction * n
        else grip.y = 188 + direction * n
        const held = constrainGrip(grip, { ...grip, w: 78 }, 512, 483, subject, previous)
        assert.ok(!covers(held, subject))
        if (previous) assert.ok(Math.hypot(held.x - previous.x, held.y - previous.y) < 3)
        previous = held
      }
    }
})

test('Six stacked markers and the readout stay clear of one another and the head on mobile', () => {
  for (const [width, height] of [
    [390, 380],
    [320, 250],
  ]) {
    const face = {
      left: width / 2 - 30,
      right: width / 2 + 30,
      top: height * 0.32,
      bottom: height * 0.49,
    }
    for (const x of [-20, width / 2, width + 20])
      for (const y of [20, height * 0.42, height - 15]) {
        const anchors = [95, 65, 65, 65, 65, 81].map((w) => ({ x, y, w }))
        const fixed = constrainGrip({ x: x - 45, y: y - 33 }, anchors[0], width, height, face)
        for (const readoutWidth of [82, 103]) {
          const m = measurementLabel(fixed, readoutWidth, width, height, face)
          assert.ok(m && !covers(m, face, 12))
          const layout = labelLayout(anchors, width, height, 0, fixed, undefined, face, m)
          for (const [index, pin] of layout.entries()) {
            assert.ok(
              pin.x - pin.w / 2 >= 5 &&
                pin.x + pin.w / 2 <= width - 5 &&
                pin.y >= toolbarEdge(pin.x, pin.w, width),
            )
            assert.ok(!covers(pin, face) && !overlaps(pin, m, 29))
            assert.ok(!layout.slice(index + 1).some((other) => overlaps(pin, other)))
          }
        }
      }
  }
})

test('Compact phone layouts keep Rim by the high fixture and Fill outside its Octabox', () => {
  const frames = [
    {
      width: 320,
      height: 260,
      lights: [
        [96.6, 78.7, 84],
        [239.6, 101.1, 46],
        [187.1, 37.7, 51],
      ],
    },
    {
      width: 390,
      height: 381,
      lights: [
        [102.1, 115.3, 84],
        [311.6, 148.1, 46],
        [234.7, 55.3, 51],
      ],
    },
  ]
  for (const { width, height, lights } of frames) {
    const anchors = lights.map(([x, y, w]) => ({ x, y, w }))
    const pins = labelLayout(anchors, width, height, 0)
    assert.ok(pins[2].y < anchors[2].y + 30)
    assert.ok(pins[1].x > anchors[1].x && pins[1].y < anchors[1].y)
    assert.ok(pins[2].y >= toolbarEdge(pins[2].x, pins[2].w, width))
  }
})

test('The Butterfly fill label avoids the camera and the rear-facing lamp head', () => {
  const fixtures = [
    { x: 221, y: 123, w: 78 },
    { x: 211, y: 219, w: 47 },
    { x: 165, y: 241, w: 80 },
  ]
  const hardware = [
    { x: 167, y: 175 },
    { x: 300, y: 273 },
  ]
  const poses = labelLayout(fixtures, 512, 483, 0, undefined, undefined, subject, undefined, hardware)
  for (const btn of poses)
    for (const head of hardware) {
      assert.ok(Math.abs(btn.y - head.y) > 28 || Math.abs(btn.x - head.x) > btn.w / 2 + 18)
    }
})

test('An uninterrupted projected movement is immediate even at a fractional pixel', () => {
  const from = { x: 166, y: 85, w: 55 }
  const anchor = { x: 241, y: 100, w: 55 }
  const to = { ...from, x: from.x + 0.375, y: from.y - 8 }
  for (const elapsed of [4, 8, 16, 33]) {
    assert.equal(
      trackLabel(from, to, { ...anchor, x: anchor.x + 0.375, y: anchor.y - 8 }, anchor, elapsed),
      to,
    )
  }
})

test('Layout changes travel around David, converge without overshoot and settle at different rates', () => {
  for (const fps of [30, 60, 120]) {
    for (const horizontal of [false, true]) {
      const from = horizontal ? { x: 150, y: 175, w: 66 } : { x: 245, y: 90, w: 66 }
      const to = horizontal ? { ...from, x: 345 } : { ...from, y: 280 }
      let p = from
      for (let k = 0; k < fps && p !== to; k++) {
        const next = trackLabel(p, to, from, from, 1000 / fps, subject)
        assert.ok(!covers(next, subject, 12))
        assert.ok(Math.hypot(next.x - p.x, next.y - p.y) < 1000 / fps + 0.25)
        p = next
      }
      assert.equal(p, to)
    }
  }
})

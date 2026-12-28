import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { studioAmbient, modifier, presets } from '../src/lighting.ts'
import { lightKeys, transportSize, podiumShadowSize } from '../src/scene/relighting.ts'
import { renderSize, portraitScale } from '../src/scene/resolution.ts'

test('The studio preserves HD detail without allocating an unlimited render target', () => {
  const { width, height, previewWidth, previewHeight } = renderSize(935, 664, 2)
  assert.deepEqual([width, height], [2805, 1992])
  assert.ok(previewWidth * previewHeight > 2510000)
  for (const [w, h, dpr] of [
    [320, 370, 3],
    [982, 607, 1],
    [1440, 940, 2],
    [3880, 2050, 3],
    [5200, 410, 2],
  ]) {
    const r = renderSize(w, h, dpr)
    assert.ok(Math.abs(r.width / r.height / (w / h) - 1) < 0.005)
    assert.ok(Math.max(r.width, r.height) <= 4096)
    assert.ok(r.width * r.height < 5770000)
    assert.ok(r.previewHeight * r.previewWidth < 2525000)
    const [tw, th] = transportSize(r.previewWidth, r.previewHeight)
    assert.ok(tw * th <= 385000)
    assert.ok(tw * 3 <= 4096 && th * 2 <= 4096)
    assert.ok(r.previewHeight <= r.height && r.previewWidth <= r.width)
  }
})

test('A full rig keeps a bounded shadow budget without changing the camera image size', () => {
  const { previewWidth: w, previewHeight: h } = renderSize(679, 955, 2)
  const maximum = transportSize(w, h)
  const [threeWidth, threeHeight] = transportSize(w, h, 3)
  assert.ok(threeWidth * threeHeight > 198000)
  assert.ok(maximum[0] * maximum[1] > 380000)
  for (let count = 1; count <= 6; count++) {
    const [x, y] = transportSize(w, h, count)
    assert.ok(x <= maximum[0] && y <= maximum[1])
    assert.ok(x * y * count < 603000)
    assert.ok(Math.abs(x / y - w / h) < 0.005)
  }
})

test('Floor contacts get extra rows only within the allocated tile and ray budget', () => {
  const [width, height] = transportSize(1155, 1200, 3)
  const [floorWidth, floorHeight] = transportSize(1155, 1200, 3, true)
  assert.ok(floorHeight > height && floorWidth < width)
  for (const [w, h] of [
    [1, 4096],
    [375, 460],
    [1155, 1200],
    [2048, 960],
    [960, 4096],
  ]) {
    const [maxWidth, maxHeight] = transportSize(w, h)
    for (let fixtures = 1; fixtures <= 6; fixtures++) {
      const [x, y] = transportSize(w, h, fixtures)
      const [fx, fy] = transportSize(w, h, fixtures, true)
      assert.ok(fx > 0 && fx <= maxWidth && fy >= y && fy <= maxHeight)
      assert.ok(fx * fy <= x * y)
    }
  }
})

test('Podium shadows fit their atlas and cap the total ray count as fixtures are added', () => {
  const maxSide = podiumShadowSize(1)
  assert.equal(maxSide, 256)
  assert.equal(podiumShadowSize(0), maxSide)
  for (let fixtures = 1; fixtures <= 6; fixtures++) {
    const side = podiumShadowSize(fixtures)
    assert.ok(Number.isInteger(side) && side >= 128 && side <= maxSide)
    assert.ok(side * side * 2 * fixtures <= 205000)
  }
})

test('The room is dark without sources and reflects the colour of nearby lights', () => {
  const [key] = presets[0].lights
  const card = modifier('Reflector', 2, key)
  const off = { ...key, on: false }
  assert.deepEqual(studioAmbient([off, card]), [0, 0, 0])
  const blue = { ...key, color: '#0000ff' }
  const [r, g, b] = studioAmbient([blue, card])
  assert.ok(b > 0)
  assert.equal(r + g, 0)
  assert.ok(studioAmbient([{ ...blue, distance: 1.75 }])[2] < b)
})

test('The AgX LUT has a neutral, monotonic grey ramp and reproduces Blender middle grey', () => {
  const lut = readFileSync(new URL('../public/agx.bin', import.meta.url))
  assert.equal(lut.length, 48 ** 3 * 3)
  const ramp = Array.from({ length: 48 }, (_, i) => {
    const n = i * (48 * 48 + 48 + 1) * 3
    assert.ok(Math.abs(lut[n] - lut[n + 1]) <= 1 && Math.abs(lut[n] - lut[n + 2]) <= 1)
    return lut[n]
  })
  assert.equal(ramp[0], 0)
  assert.ok(ramp.every((v, i) => i === 0 || v >= ramp[i - 1]))
  const x = (Math.log2(1 + 0.18 * 256) * 47) / 14
  const k = Math.floor(x)
  const value = ramp[k] + (ramp[k + 1] - ramp[k]) * (x - k)
  assert.ok(Math.abs(value - 255 * 0.461316) < 1.0)
})

test('The reference viewer has real Cycles renders for neutral, coloured and low key rigs', () => {
  for (const id of ['three', 'aqua', 'low']) {
    const jpg = readFileSync(new URL('./cycles/' + id + '.jpg', import.meta.url))
    assert.equal(jpg.readUInt16BE(0), 0xffd8)
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]))
    assert.ok(sof >= 0)
    assert.equal(jpg.readUInt16BE(sof + 5), 1024)
    assert.equal(jpg.readUInt16BE(sof + 7), 1024)
  }
})

test('Power, exposure and gel changes reuse shadows but a moved emitter invalidates its own tile', () => {
  const p = presets[0]
  const keys = lightKeys(p, p.lights, [])
  assert.equal(keys.length, 3)
  const changed = p.lights.map((l) => ({ ...l, power: 6, color: '#44aacc' }))
  assert.deepEqual(lightKeys({ ...p, exposure: -1 }, changed, []), keys)
  for (const move of [
    { azimuth: 23 },
    { aim: 'Chest' as const },
    { size: 110 },
    { height: 1.1 },
    { distance: 0.53 },
    { type: 'Tube' as const },
  ]) {
    const next = lightKeys(p, [{ ...p.lights[0], ...move }, ...p.lights.slice(1)], [])
    assert.notEqual(next[0], keys[0])
    assert.deepEqual(next.slice(1), keys.slice(1))
  }
})

test('Changes to framing, backdrop or cards invalidate all dependent transport', () => {
  const p = presets[0]
  const keys = lightKeys(p, p.lights, [])
  const flag = modifier('Black flag', 4, p.lights[0])
  const card = modifier('Reflector', 5, p.lights[0])
  const withCards = lightKeys(p, p.lights, [flag, card])
  assert.equal(withCards.length, 4)
  assert.equal(lightKeys(p, [], [card]).length, 0)
  for (const test of [
    lightKeys({ ...p, turn: 70 }, p.lights, []),
    lightKeys({ ...p, zoom: 111 }, p.lights, []),
    lightKeys({ ...p, sweep: '#000000' }, p.lights, []),
    withCards,
  ]) {
    assert.ok(keys.every((k, i) => k !== test[i]))
  }
  assert.notDeepEqual(withCards, lightKeys(p, p.lights, [{ ...flag, height: 2.53 }, card]))
})

test('Sculpture-space light samples survive lens, sweep, exposure and gel edits', () => {
  const p = presets[0]
  const keys = lightKeys(p, p.lights, [], true)
  const edits = { ...p, zoom: 184, sweep: '#55bb66', exposure: -0.7 }
  const gels = p.lights.map((l) => ({ ...l, color: '#44aaff', power: 15 }))
  assert.deepEqual(lightKeys(edits, gels, [], true), keys)
  const moved = lightKeys(p, [{ ...p.lights[0], height: 1.84 }, ...p.lights.slice(1)], [], true)
  assert.notEqual(moved[0], keys[0])
  assert.deepEqual(moved.slice(1), keys.slice(1))
  const turn = lightKeys({ ...p, turn: 50 }, p.lights, [], true)
  assert.ok(turn.every((k, i) => k !== keys[i]))
  const flag = lightKeys(p, p.lights, [modifier('Black flag', 4, p.lights[0])], true)
  assert.ok(flag.every((k, i) => k !== keys[i]))
})

test('Short portrait frames retain extra crown clearance and a predictable lens', () => {
  assert.equal(portraitScale(768, 720), 1)
  assert.ok(portraitScale(320, 300) < portraitScale(390, 422))
  assert.ok(portraitScale(448, 335) < 0.82)
  for (let w = 320; w <= 590; w++) {
    const a = portraitScale(w, 354)
    assert.ok(a > 0.68 && a <= 1)
    assert.ok(Math.abs(portraitScale(w + 1, 354) - a) < 0.01)
  }
  const hd = renderSize(768, 720, 2),
    preview = renderSize(768, 720, 2, true)
  assert.equal(hd.width, preview.width)
  assert.equal(hd.height, preview.height)
  assert.ok(preview.previewWidth * preview.previewHeight < 982000)
})

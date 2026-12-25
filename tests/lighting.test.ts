import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  activeLights,
  adjacentPreset,
  sceneChoices,
  dimensions,
  kelvin,
  modifier,
  MAX_LIGHTS,
  passive,
  position,
  presets,
  target,
  wrap,
} from '../src/lighting.ts'
import { makeEmitter, orient, bounceCard } from '../src/scene/emitters.ts'

const three = presets[0]
const [key, fill, rim] = three.lights

test('All preset rigs are editable, in range and paired with JPEG previews', () => {
  assert.equal(presets.length, 40)
  assert.equal(new Set(presets.map((p) => p.id)).size, presets.length)
  for (const p of presets) {
    assert.ok(p.tip.trim())
    assert.ok(p.lights.length <= MAX_LIGHTS)
    assert.ok(p.lights.some((l) => !passive(l.type) && l.on && l.power > 0))
    assert.equal(new Set(p.lights.map((l) => l.id)).size, p.lights.length)
    for (const l of p.lights) {
      assert.match(l.color, /^#[a-f0-9]{6}$/i)
      assert.ok(l.power >= 0 && l.power <= 200)
      assert.ok(l.size >= 4 && l.size <= 145)
      assert.ok(l.height >= 0.58 && l.height <= 2.85)
      assert.ok(l.distance >= 0.45 && l.distance <= 1.84)
      assert.ok(Math.abs(l.azimuth) <= 180)
      assert.ok(l.beam >= 10 && l.beam <= 105)
    }
    for (const folder of ['looks', 'neutral']) {
      const thumb = readFileSync(new URL('../public/' + folder + '/' + p.id + '.jpg', import.meta.url))
      assert.equal(thumb.readUInt16BE(0), 0xffd8)
      assert.equal(thumb.readUInt16BE(thumb.length - 2), 0xffd9)
    }
  }
})

test('Preset shortcuts traverse every look and stop at both ends of the list', () => {
  const count = sceneChoices.length
  assert.equal(sceneChoices[count - 1].id, 'blank')
  assert.equal(adjacentPreset('saved-look', 1), 0)
  assert.equal(adjacentPreset('saved-look', -1), count - 1)
  for (const [index, preset] of sceneChoices.entries()) {
    assert.equal(adjacentPreset(preset.id, 1), index === count - 1 ? index : index + 1)
    assert.equal(adjacentPreset(preset.id, -1), index === 0 ? index : index - 1)
  }
})

test('Breakdown combines contributions in order and restores previous toggles', () => {
  const lights = [key, { ...fill, on: false }, rim]
  const toggles = (step: number | null) => activeLights(lights, null, step).map((l) => l.on)
  assert.deepEqual(toggles(0), [true, false, false])
  assert.deepEqual(toggles(1), [true, true, false])
  assert.deepEqual(toggles(2), [true, true, true])
  assert.deepEqual(toggles(null), [true, false, true])
})

test('Solo respects active flags and cards without making them emitters', () => {
  const flag = modifier('Black flag', 4, key)
  const card = modifier('Reflector', 5, key)
  assert.notEqual(flag.id, card.id)
  const rig = [key, fill, rim, flag, { ...card, on: false }]
  assert.deepEqual(
    activeLights(rig, rim.id, null).map((l) => l.on),
    [false, false, true, true, false],
  )
  assert.deepEqual(
    activeLights(
      rig.map((l) => ({ ...l, on: false })),
      null,
      null,
    ).map((l) => l.on),
    Array(5).fill(false),
  )
})

test('Studio coordinates and area-light normals agree on fixture placement and size', () => {
  assert.deepEqual(position({ ...key, azimuth: 0 }), [0, key.height, key.distance])
  assert.equal(position({ ...key, azimuth: 90 })[0], key.distance)
  assert.equal(wrap(181), -179)
  assert.equal(wrap(-181), 179)
  for (const { lights } of presets)
    for (const l of lights) {
      const source = makeEmitter()
      orient(source, l)
      const [w, h] = dimensions(l)
      const toward = source.origin.clone().fromArray(target(l)).sub(source.origin).normalize()
      assert.ok(source.normal.dot(toward) > 0.999999)
      assert.ok(Math.abs(source.side.dot(source.up)) < 1e-9)
      assert.ok(Math.abs(source.side.length() - w) < 1e-9)
      assert.ok(Math.abs(source.up.length() - h) < 1e-9)
    }
})

test('A diffuser changes area while preserving source power', () => {
  const lamp = makeEmitter()
  orient(lamp, key)
  const original = lamp.radiance.clone()
  orient(lamp, { ...key, size: key.size * 2 })
  assert.ok(lamp.radiance.equals(original))
  orient(lamp, { ...key, power: 0 })
  assert.equal(lamp.radiance.getHex(), 0)
})

test('A card reflects the incident gel, scales with reflectivity, and goes dark without light', () => {
  const source = makeEmitter(),
    card = makeEmitter()
  orient(source, { ...key, color: '#ff0000' })
  const panel = modifier('Reflector', 2, key)
  bounceCard(card, panel, [source], 1)
  const red = card.radiance.r
  assert.ok(red > 0)
  assert.equal(card.radiance.g + card.radiance.b, 0)
  bounceCard(card, { ...panel, power: panel.power / 2 }, [source], 1)
  assert.equal(card.radiance.r, red / 2)
  bounceCard(card, panel, [source], 0)
  assert.equal(card.radiance.getHex(), 0)
})

test('White light can range from warm to cool', () => {
  const [warm, cold] = [kelvin(2000), kelvin(10000)]
  assert.match(warm, /^#ff[0-9a-f]{4}$/)
  assert.match(cold, /^#[0-9a-f]{4}ff$/)
  assert.notEqual(warm, cold)
})

test('All three compressed GLBs include vertex shading and the expected geometry', () => {
  for (const [name, count] of [
    ['david', 600000],
    ['david-hd', 1922602],
    ['stand-in', 64800],
  ]) {
    const b = readFileSync(new URL('../public/models/' + name + '.glb', import.meta.url))
    assert.equal(b.toString('ascii', 0, 4), 'glTF')
    assert.equal(b.readUInt32LE(8), b.length)
    const json = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)))
    const prim = json.meshes[0].primitives[0]
    assert.ok(json.extensionsRequired.includes('EXT_meshopt_compression'))
    assert.equal(json.accessors[prim.indices].count / 3, count)
    if (name === 'david-hd') {
      assert.equal(json.accessors[prim.attributes.POSITION].count, 961297)
      for (const key of ['_BOUNCE', '_TENSOR', '_AXIAL']) {
        const attribute = json.accessors[prim.attributes[key]]
        assert.ok(attribute, key)
        assert.equal(attribute.count, json.accessors[prim.attributes.POSITION].count)
        assert.equal(attribute.type, key === '_AXIAL' ? 'SCALAR' : 'VEC4')
        assert.equal(attribute.componentType, 5121)
        assert.equal(attribute.normalized, true)
      }
    }
    for (const name of ['NORMAL', 'COLOR_0']) {
      assert.equal(
        json.accessors[prim.attributes[name]].count,
        json.accessors[prim.attributes.POSITION].count,
      )
    }
  }
})

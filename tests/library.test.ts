import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { card, copyName, decodeShelf, readBrowser, shelf, writeBrowser } from '../src/presetStorage.ts'
import { rememberPlacement, savedPlacement, forgetPlacement } from '../src/modelPlacement.ts'
import { fittedModel } from '../src/lighting.ts'
import type { ImportedModel } from '../src/scene/clay.ts'
import { adjacentPreset, cameraDefaults, presets, sceneChoices } from '../src/lighting.ts'
import { fragment, fromFragment, parseCamera, cameraFile, setup, parseSetup } from '../src/setup.ts'
const thumb =
  'data:image/jpeg;base64,' +
  readFileSync(new URL('../public/looks/three.jpg', import.meta.url)).toString('base64')
const settings = setup({ ...presets[0], camera: { ...cameraDefaults, distance: 5 } })

test('Camera limits round trip through files and links, and apply to new setups', () => {
  for (const [distance, focalLength, zoom] of [
    [0.25, 5, 25],
    [2.45, 62, 100],
    [5, 200, 300],
  ]) {
    const rig = { ...presets[0], zoom, camera: { ...cameraDefaults, distance, focalLength } }
    for (const loaded of [
      fromFragment(fragment(rig)),
      parseSetup(JSON.stringify(setup(rig))),
      parseCamera(JSON.stringify(cameraFile(rig))),
    ]) {
      assert.equal(loaded.camera!.distance, distance)
      assert.equal(loaded.camera!.focalLength, focalLength)
      assert.equal(loaded.zoom, zoom)
    }
  }
  for (const camera of [
    { distance: 0.24 },
    { distance: 5.01 },
    { focalLength: 4 },
    { focalLength: 201 },
  ])
    assert.throws(() => setup({ ...presets[0], camera: { ...cameraDefaults, ...camera } }))
  for (const zoom of [24, 301]) assert.throws(() => setup({ ...presets[0], zoom }))
})
test('Legacy distances are brought back to 5 m only when opening older files', () => {
  const camera = { ...cameraDefaults, distance: 10 }
  const legacy = { ...settings, camera }
  assert.equal(parseSetup(JSON.stringify(legacy)).camera!.distance, 5)
  assert.equal(parseCamera(JSON.stringify({ ...cameraFile(presets[0]), camera })).camera.distance, 5)
  assert.throws(() => setup(legacy))
  assert.throws(() => parseSetup(JSON.stringify({ ...legacy, camera: { ...camera, distance: 10.01 } })))
})
test('Keyboard navigation includes saved cards after Blank scene and stops at the last card', () => {
  const cards = [...sceneChoices, { ...presets[0], id: 'custom', category: 'Saved' }]
  assert.equal(adjacentPreset('blank', 1, cards), cards.length - 1)
  assert.equal(adjacentPreset('custom', -1, cards), cards.length - 2)
  assert.equal(adjacentPreset('custom', 1, cards), cards.length - 1)
})

function browserStorage(t: import('node:test').TestContext) {
  const storage = new Map<string, string>()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return storage
}

test('Published browser presets open with the default camera and survive a new save', (t) => {
  const storage = browserStorage(t)
  const old = {
    ...presets[0],
    id: 'first',
    name: 'My original',
    category: 'Saved',
    thumb,
    camera: undefined,
  }
  storage.set('lumen.presets.v1', JSON.stringify([old]))
  const { cards, damaged } = readBrowser()
  assert.equal(damaged, false)
  assert.equal(cards[0].name, old.name)
  assert.deepEqual(cards[0].camera, cameraDefaults)
  const next = card({ name: 'New setup', id: 'next', thumb, settings, revision: 1 })
  writeBrowser(undefined, next)
  assert.deepEqual(readBrowser().cards, [next, ...cards])
  assert.deepEqual(JSON.parse(storage.get(shelf)!)[1], JSON.parse(JSON.stringify(old)))
})

test('Updating and copying a preset preserve independent camera settings across reloads', (t) => {
  browserStorage(t)
  const one = card({ name: 'Setup', id: 'one', thumb, settings, revision: 1 })
  writeBrowser(undefined, one)
  const copy = { ...one, name: 'Copy', id: 'two' }
  writeBrowser(undefined, copy)
  const changed = card({ ...one, settings: { ...settings, zoom: 150 }, revision: 2 })
  writeBrowser(one, changed)
  assert.deepEqual(readBrowser().cards, [changed, copy])
  assert.throws(() => writeBrowser(one), /conflict/)
  writeBrowser(changed)
  assert.deepEqual(readBrowser().cards, [copy])
  writeBrowser(copy)
  assert.deepEqual(readBrowser(), { cards: [], damaged: false })
})

test('A full browser leaves the previous library intact and blocked reads can be retried', (t) => {
  browserStorage(t)
  const one = card({ name: 'Setup', id: 'one', thumb, settings })
  writeBrowser(undefined, one)
  localStorage.setItem = () => {
    throw new DOMException('Full', 'QuotaExceededError')
  }
  assert.throws(() => writeBrowser(one, { ...one, name: 'New' }), { name: 'QuotaExceededError' })
  const get = localStorage.getItem
  localStorage.getItem = () => {
    throw new DOMException('Denied', 'SecurityError')
  }
  assert.deepEqual(readBrowser(), { cards: [], damaged: true })
  localStorage.getItem = get
  assert.deepEqual(readBrowser(), { cards: [one], damaged: false })
})

test('Only embedded thumbnails load and model placement stays out of the preset itself', () => {
  const one = card({
    name: 'Setup',
    id: 'one',
    thumb,
    settings: { ...settings, modelPose: fittedModel, modelOriginal: true },
  })
  assert.equal('modelPose' in one, false)
  assert.equal('modelOriginal' in one, false)
  assert.deepEqual(decodeShelf([{ ...one, thumb: 'https://example.invalid/image.jpg' }, one, one]), {
    cards: [one],
    damaged: true,
  })
})

test('Browser updates protect invalid rows, older camera values, stale saves and opt-in placement', (t) => {
  const storage = browserStorage(t)
  const one = card({ name: 'My setup', id: 'test', thumb, settings, revision: 1 })
  const bad = { id: 'bad', thumb: 'bad', lights: [] }
  storage.set(shelf, JSON.stringify([bad, { ...one, camera: { ...one.camera, distance: 10 } }]))
  const loaded = readBrowser()
  assert.deepEqual(loaded, { damaged: true, cards: [one] })
  const renamed = { ...one, name: 'Renamed', revision: 2 }
  assert.deepEqual(writeBrowser(one, renamed).cards, [renamed])
  assert.throws(() => writeBrowser(one, renamed))
  const duplicate = { ...one, id: 'copy', name: copyName(renamed.name, [renamed]) }
  assert.notEqual(renamed.name, duplicate.name)
  assert.equal(writeBrowser(undefined, duplicate).cards.length, 2)
  assert.deepEqual(writeBrowser(renamed).cards, [duplicate])
  assert.deepEqual(JSON.parse(storage.get(shelf)!)[1], bad)
  assert.deepEqual(decodeShelf([null, { ...one, name: undefined }, { ...one, lights: [null] }, one]), {
    damaged: true,
    cards: [one],
  })
  storage.set(shelf, 'broken')
  assert.throws(() => writeBrowser(undefined, one))
  assert.equal(storage.get(shelf), 'broken')
  const model = { fingerprint: 'abc', hasMaterials: true } as ImportedModel
  const pose = { ...fittedModel, scale: 1.34, rx: 33 }
  rememberPlacement(model, one.id, pose, true)
  assert.deepEqual(savedPlacement(model, one.id), { pose, original: true })
  assert.equal(savedPlacement(model, duplicate.id), undefined)
  assert.equal(savedPlacement({ ...model, fingerprint: 'def' }, one.id), undefined)
  for (const scale of [4, 10]) {
    rememberPlacement(model, one.id, { ...pose, scale }, true)
    assert.equal(savedPlacement(model, one.id)?.pose.scale, scale)
  }
  for (const scale of [0.24, 10.01]) {
    rememberPlacement(model, one.id, { ...pose, scale }, true)
    assert.equal(savedPlacement(model, one.id), undefined)
  }
  forgetPlacement(one.id)
  assert.equal(savedPlacement(model, one.id), undefined)
})

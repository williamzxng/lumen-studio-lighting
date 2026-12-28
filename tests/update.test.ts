import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  applyLighting,
  cameraDefaults,
  categories,
  exposureEV,
  lensFov,
  modifier,
  presets,
  sceneChoices,
  shotRig,
  types,
  worldRig,
} from '../src/lighting.ts'
import { frameCamera } from '../src/scene/frameCamera.ts'
import { detect, languageCodes, languageOptions, matchLanguages, presetName } from '../src/i18n.ts'
import { exercise } from '../src/study.ts'
import { description, fragment, fromFragment, parseSetup, setup } from '../src/setup.ts'

const dictionary = (code: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL('../src/locales/' + code + '.json', import.meta.url), 'utf8'))

test('Every language option loads its own catalog and matches its browser code', () => {
  const folders = readdirSync(new URL('../src/locales/', import.meta.url))
  const files = folders.filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5))
  assert.equal(languageCodes.length, 80)
  assert.deepEqual(new Set(languageCodes), new Set(['en', ...files]))
  for (const code of languageCodes) assert.equal(detect([code]), code)
  assert.equal(detect(['pa-Arab-PK', 'ur-PK']), 'ur')
  assert.equal(detect(['pa-Guru-IN']), 'pa')
  assert.equal(detect(['mn-Mong-CN', 'zh-CN']), 'zh-Hans')
})

test('All native labels stay in English alphabetical order across interface languages', () => {
  const rows = (locale: (typeof languageCodes)[number]) =>
    languageOptions(locale).map(({ code, label, english }) => ({ code, label, english }))
  const en = rows('en')
  const index = en.findIndex((o) => o.code === 'en')
  assert.deepEqual(
    en.slice(index - 1, index + 2).map((o) => o.code),
    ['nl', 'en', 'et'],
  )
  const order = new Intl.Collator('en', { sensitivity: 'base' })
  const names = en.map(({ english }) => english)
  assert.ok(en.every(({ label, english }) => label.trim() && english.trim()))
  for (const code of ['af', 'en', 'fil', 'ha']) {
    const row = en.find((entry) => entry.code === code)!
    assert.equal(row.english, row.label)
  }
  assert.deepEqual(names, [...names].sort(order.compare))
  assert.deepEqual(new Set(en.map((o) => o.code)), new Set(languageCodes))
  for (const locale of languageCodes) {
    assert.deepEqual(rows(locale), en)
  }
  const chinese = en.findIndex((o) => o.code === 'zh-Hans')
  assert.equal(en[chinese + 1].code, 'zh-Hant')
  assert.equal(en.find((o) => o.code === 'fr')?.label, 'Français')
  assert.equal(en.find((o) => o.code === 'fr')?.english, 'French')
})

test('Language search accepts native and localized names, English, unaccented text and codes', () => {
  const options = languageOptions('fr')
  const codes = (q: string) => matchLanguages(options, q).map((o) => o.code)
  for (const name of ['Anglais', 'English', 'en']) assert.deepEqual(codes(name), ['en'])
  for (const name of ['Deutsch', 'allemand', 'German', ' DE ']) assert.deepEqual(codes(name), ['de'])
  assert.deepEqual(codes('espanol'), ['es'])
  assert.deepEqual(codes('es'), ['es'])
  assert.deepEqual(codes('traditional chinese'), ['zh-Hant'])
  assert.deepEqual(codes('中文').sort(), ['zh-Hans', 'zh-Hant'])
  assert.deepEqual(codes('xyzxyz'), [])
  assert.equal(codes(' ').length, languageCodes.length)
})

test('First visit selects supported languages in preference order, user names remain verbatim', () => {
  assert.equal(detect(['ru-RU', 'zh-CN']), 'ru')
  assert.equal(detect(['zh-TW']), 'zh-Hant')
  assert.equal(detect(['zh-Hant-HK']), 'zh-Hant')
  assert.equal(detect(['zh-HK']), 'zh-Hant')
  assert.equal(detect(['zh-Hans-TW']), 'zh-Hans')
  assert.equal(detect(['zh-SG']), 'zh-Hans')
  assert.equal(detect(['nl-BE']), 'nl')
  assert.equal(detect(['id-ID']), 'id')
  assert.equal(detect(['pt']), 'pt-BR')
  assert.equal(detect(['es-MX', 'de']), 'es')
  assert.equal(detect(['fi-FI']), 'fi')
  assert.equal(detect(['nb-NO']), 'no')
  assert.equal(detect(['iw']), 'he')
  assert.equal(detect(['zz-ZZ']), 'en')
  assert.equal(presetName({ ...presets[0], name: 'Rembrandt', category: 'Saved' }), 'Rembrandt')
})
test('All bundled languages cover the UI, presets, tips, fixtures and Learn, including placeholders', () => {
  const needed = new Set<string>([
    ...categories,
    ...types,
    'Aperture',
    'Shutter speed',
    'ISO',
    'Subject angle',
    'Bust angle',
    'Light',
    'Card',
    'Flag',
  ])
  for (const p of sceneChoices) {
    needed.add(p.name)
    needed.add(p.tip)
    for (const l of p.lights) {
      const item = exercise(p, l)
      for (const key of [l.name, l.aim, item.title, item.instruction]) needed.add(key)
    }
  }
  for (const file of [
    'App.tsx',
    'controls.tsx',
    'Export.tsx',
    'ImageOutput.tsx',
    'DraftRecovery.tsx',
    'Library.tsx',
    'LanguagePicker.tsx',
    'ModelDialog.tsx',
    'ModelEditor.tsx',
    'Lesson.tsx',
    'PresetRail.tsx',
    'PaneDivider.tsx',
    'scene/Studio.ts',
    'setup.ts',
    'study.ts',
  ]) {
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
    for (const match of source.matchAll(
      /(?:\btr\(\s*|\btoast\(\s*|\blabel=|\b(?:title|instruction|label): )(['"])([^'"\n]+)\1/g,
    ))
      needed.add(match[2])
  }
  for (const code of languageCodes) {
    if (code === 'en') continue
    const table: Record<string, string> = dictionary(code)
    const labels = sceneChoices.map((p) => table[p.name].trim())
    assert.equal(new Set(labels).size, labels.length, code + ' has duplicate preset names')
    for (const key of [...needed, ...Object.keys(dictionary('es'))])
      assert(table[key]?.trim(), code + ' missing ' + key)
    for (const [key, text] of Object.entries(table)) {
      const args = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort()
      assert.deepEqual(args(text), args(key), code + ' ' + key)
    }
  }
})
test('Original gate, independent digital zoom, physical distance and camera-relative rotations', () => {
  const camera = new PerspectiveCamera(),
    monitor = new PerspectiveCamera()
  const original = presets[0]
  frameCamera(camera, original, 0, 1)
  assert.equal(camera.zoom, 0.9)
  assert.equal(camera.fov, 21.9)
  assert.deepEqual(camera.position.toArray(), [0, 1.455, 2.12])
  const lens = { ...cameraDefaults, focalLength: 85 }
  frameCamera(camera, { ...original, camera: lens }, 0, 0.8)
  assert.equal(camera.zoom, 0.8 * 0.9)
  assert.equal(camera.position.z, 2.12)
  assert(camera.fov < 21.9 && lensFov(35) > 21.9)
  const rig = {
    ...original,
    camera: { ...lens, distance: 1.9, height: 1.88, tilt: 3, roll: 19 },
    cameraAngle: 71,
    sceneTurn: 42,
  }
  frameCamera(camera, shotRig(rig), 0, 1)
  frameCamera(monitor, worldRig(rig), 71, 1, 23.4)
  const y = new Vector3(0, 1, 0)
  for (const v of [new Vector3(0, 1, 0), new Vector3(0, 0, -1)]) {
    const a = v
      .clone()
      .applyQuaternion(camera.quaternion)
      .applyAxisAngle(y, (71 * Math.PI) / 180)
    const b = v.clone().applyQuaternion(monitor.quaternion)
    assert(a.distanceTo(b) < 1e-9)
  }
  assert.equal(camera.position.z, 1.9)
  assert.deepEqual(applyLighting(presets[2], rig).camera, rig.camera)
  assert.equal(applyLighting(original, original).camera, undefined)
})
test('Camera compensation applies once with neutral defaults and full stops', () => {
  const rig = presets[0]
  assert.equal(exposureEV(rig), 0)
  for (const [settings, ev] of [
    [{ iso: 200 }, 1],
    [{ shutter: 250 }, -1],
    [{ aperture: 8 }, -2],
    [{ shutter: 250, iso: 200 }, 0],
  ] as const) {
    assert.equal(exposureEV({ ...rig, exposure: 1, camera: { ...cameraDefaults, ...settings } }), ev + 1)
  }
})
test('Versioned JSON and links retain all fixture properties and exclude private data', () => {
  for (const p of sceneChoices) {
    const text = JSON.stringify(setup(p))
    assert.deepEqual(setup(parseSetup(text)), setup(p))
    assert.deepEqual(
      setup(fromFragment(fragment(p))).lights.map(({ id, ...l }) => l),
      p.lights.map(({ id, ...l }) => l),
    )
  }
  const rig = {
    ...presets[4],
    camera: { ...cameraDefaults, height: 2.2, iso: 800 },
    subjectY: 1.2,
    modelPose: { seat: 0, x: 0.02, y: 0, z: 0, rx: 10, ry: 30, rz: 0, scale: 1.4 },
    thumb: 'private',
    geometry: 'private',
    lights: [
      ...presets[4].lights.map((l, i) => ({ ...l, on: i !== 0 })),
      modifier('Black flag', 5, presets[4].lights[0]),
      modifier('Reflector', 6, presets[4].lights[1]),
    ],
  }
  const link = fragment(rig)
  assert(link.length < 1800)
  const result = fromFragment(link)
  assert.equal(result.camera?.iso, 800)
  assert.equal(result.lights[0].on, false)
  assert.equal(result.lights.length, 6)
  assert.doesNotMatch(JSON.stringify(setup(rig)), /private|modelPose|subjectY|thumb|geometry/)
  assert.match(description(rig), /Black flag/)
})
test('Untrusted data cannot install a seventh fixture, invalid fields or a remote preview', () => {
  const rig = setup(presets[0]),
    l = rig.lights[0]
  const read = (patch: object) => parseSetup(JSON.stringify({ ...rig, ...patch }))
  for (const patch of [
    { version: 2 },
    { lights: [l, l] },
    { lights: Array.from({ length: 7 }, (_, i) => ({ ...l, id: String(i) })) },
    { sweep: 'url(bad)' },
    { turn: 181 },
    { camera: { ...rig.camera, iso: 0 } },
    { lights: [{ ...l, type: 'Laser' }] },
    { lights: [{ ...l, aim: 'sky' }] },
    { lights: [{ ...l, power: 1e20 }] },
    { lights: [{ ...l, on: 'yes' }] },
    { lights: [{ ...l, type: 'Reflector' }] },
  ])
    assert.throws(() => read(patch))
  assert.equal(read({ thumb: 'http://invalid.example', category: 'Saved' }).thumb, undefined)
  assert.throws(() => fromFragment('#lumen=2.xyz'))
  assert.throws(() => fromFragment('#lumen=1.xxx'))
})

test('Country search supports smaller countries and offers multiple languages without guessing from location', () => {
  const codes = (name: string) =>
    matchLanguages(languageOptions('en'), name)
      .map((o) => o.code)
      .sort()
  assert.deepEqual(codes('Andorra'), ['ca'])
  assert.deepEqual(codes('Malta'), ['en', 'mt'])
  assert.deepEqual(codes('Luxembourg'), ['de', 'fr'])
  assert.deepEqual(codes('Lëtzebuerg'), ['de', 'fr'])
  assert.deepEqual(codes('Aotearoa'), ['en', 'mi'])
  assert.deepEqual(codes('Éire'), ['en', 'ga'])
  assert.deepEqual(codes('Wales'), ['cy'])
  assert.deepEqual(codes('Māori'), ['mi'])
  assert.deepEqual(codes('O’zbekcha'), ['uz'])
  assert.deepEqual(codes('Sri Lanka'), ['si', 'ta'])
  assert.deepEqual(codes('Nigeria'), ['en', 'ha', 'yo'])
  assert.deepEqual(codes('South Africa'), ['af', 'en', 'zu'])
  assert.deepEqual(codes('Svizra'), ['de', 'fr', 'it'])
  assert.deepEqual(codes('Singapore'), ['en', 'ms', 'ta', 'zh-Hans'])
  assert.deepEqual(codes('Ísland'), ['is'])
  assert.deepEqual(codes('Portugal'), ['pt-PT'])
  assert.deepEqual(codes('Brazil'), ['pt-BR'])
  assert.deepEqual(codes('Kenya'), ['en', 'sw'])
  assert.deepEqual(codes('Philippines'), ['en', 'fil'])
  assert.deepEqual(codes('Tagalog'), ['fil'])
  assert.deepEqual(codes('tl'), ['fil'])
  assert.deepEqual(codes('Kiswahili'), ['sw'])
  assert.equal(detect(['tl-PH']), 'fil')
  assert.equal(detect(['fil-PH']), 'fil')
  assert.equal(detect(['sw-KE']), 'sw')
  assert.equal(detect(['pt-PT']), 'pt-PT')
  assert.equal(detect(['pt-AO']), 'pt-PT')
  assert.equal(detect(['pt-BR']), 'pt-BR')
  assert.equal(detect(['is-IS']), 'is')
})

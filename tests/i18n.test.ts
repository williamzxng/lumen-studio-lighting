import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { languageCodes, languageOptions, matchLanguages } from '../src/i18n.ts'
import { lightRoles } from '../src/lightRoles.ts'

const locales = languageCodes
  .filter((code) => code !== 'en')
  .map((code) => ({
    code,
    labels: JSON.parse(
      readFileSync(new URL('../src/locales/' + code + '.json', import.meta.url), 'utf8'),
    ) as Record<string, string>,
  }))

test('Country abbreviations do not hide the Ukrainian language code', () => {
  for (const locale of ['en', 'uk', 'cy', 'ar', 'zh-Hant'] as const) {
    const options = languageOptions(locale)
    const search = (query: string) => matchLanguages(options, query).map(({ code }) => code)
    for (const name of [' UK ', 'U.K.', 'Britain', 'United Kingdom', 'Great Britain']) {
      assert.deepEqual(search(name), ['en', 'cy'], locale + ' ' + name)
    }
    assert.deepEqual(search('uk'), ['uk'])
    assert.deepEqual(search('Ukraine'), ['uk'])
  }
})

test('Controls, role names, gel colours and opposite actions stay distinct within each menu', () => {
  const groups = [
    lightRoles,
    ['Power', 'Size', 'Beam', 'Angle', 'Height', 'Distance', 'Colour', 'Position'],
    ['Scene', 'Camera', 'Podium', 'Focus point'],
    [
      'Camera height',
      'Camera distance',
      'Tilt',
      'Roll',
      'Focal length',
      'Aperture',
      'Shutter speed',
      'ISO',
      'Exposure',
      'Zoom',
    ],
    [
      'Move',
      'Rotate',
      'Scale',
      'Set',
      'Cancel',
      'Reset',
      'Reset all',
      'Reset move',
      'Reset rotation',
      'Reset scale',
      'Place on floor',
      'Place on pedestal',
      'Clay',
      'Original',
    ],
    [
      'Save preset',
      'Undo',
      'Redo',
      'Reset scene',
      'Export',
      'Import model',
      'Studio guide',
      'Import JSON',
      'Export JSON',
      'Export PNG',
      'Path-traced PNG',
      'Export camera JSON',
      'Blender lights (.usda)',
      'Copy setup link',
      'Copy lighting description',
    ],
    ['On', 'Off'],
    ['Turn on {0}', 'Turn off {0}'],
    ['Lock position', 'Unlock position'],
    ['Recover', 'Discard'],
    ['Rename', 'Update preset', 'Save a copy', 'Lighting only'],
    ['Add light', 'Edit light', 'Duplicate light', 'Remove light', 'Rename light', 'Reset light'],
    ['White', 'Warm white', 'Amber', 'Orange', 'Red', 'Pink', 'Violet', 'Blue', 'Cyan', 'Mint'],
    [
      'Softbox',
      'Octabox',
      'Stripbox',
      'Fresnel',
      'LED panel',
      'Tube',
      'Bare bulb',
      'Reflector',
      'Black flag',
    ],
    ['Learn', 'Next', 'Back', 'Finish', 'Keep edits', 'Without {0}', 'Solo'],
    ['Edit model', 'Import model', 'Replace model', 'Frame subject', 'Return to David'],
  ]
  for (const { code, labels } of locales) {
    for (const group of groups) {
      const seen = new Map<string, string>()
      for (const key of group) {
        const label = labels[key]?.normalize().trim().replace(/\s+/g, ' ').toLowerCase()
        assert(label, code + ' missing ' + key)
        assert(!seen.has(label), code + ': ' + key + ' confused with ' + seen.get(label))
        seen.set(label, key)
      }
    }
  }
})

test('Sample counts, percentages, lesson distances and angles survive translation', () => {
  // A lakh is 100,000. Japanese, Chinese and Korean often count in units of 10,000.
  const quantities = (s: string) =>
    s
      .replace(/\p{Nd}/gu, (digit) => {
        const point = digit.codePointAt(0)!
        let first = point
        while (/\p{Nd}/u.test(String.fromCodePoint(first - 1))) first--
        return String((point - first) % 10)
      })
      .replace(/দেড়|ڈیڑھ/g, '1.5')
      .replace(/ایک(?= لاکھ)/g, '1')
      .replace(/(1\.5|1|3)\s*(?:لاکھ|লাখ|લાખ|लाख|ਲੱਖ|லட்சம்|లక్ష|ಲಕ್ಷ|ലക്ഷ)/g, (_, n) =>
        String(Number(n) * 100),
      )
      .replace(/(10|15|30)\s*[万萬만]/g, (_, n) => String(Number(n) * 10))
      .replace(/(100|150|300)[, .\u00a0\u202f]?000/g, '$1')
      .match(/\d+/g)
      ?.sort()

  for (const { code, labels } of locales) {
    for (const [key, value] of Object.entries(labels)) {
      if (/48 samples|64%|0°|30 cm|0%|\{0\} MB|GLB: \{0\}/.test(key)) {
        assert.deepEqual(quantities(value), quantities(key), code + ' ' + key)
      }
    }
  }
})

test('Croatian and Slovak lessons refer to curls of hair', () => {
  const key = 'Pick out the curls'
  assert.match(locales.find(({ code }) => code === 'hr')!.labels[key], /kovrče/i)
  assert.match(locales.find(({ code }) => code === 'sk')!.labels[key], /kučery/i)
})

test('File selectors and exports retain the format names that users must recognize', () => {
  const formats = [
    'Path-traced PNG',
    'Export PNG',
    'Import JSON',
    'Export JSON',
    'Export camera JSON',
    'Blender lights (.usda)',
    'Select glTF, BIN and textures together',
    'Select OBJ, MTL and textures together',
    'Use an uncompressed static GLB with embedded textures.',
  ]
  for (const { code, labels } of locales) {
    for (const key of formats) {
      for (const format of key.match(/PNG|JSON|\.usda|GLB|glTF|BIN|OBJ|MTL|STL/g) ?? []) {
        assert(labels[key].toLowerCase().includes(format.toLowerCase()), code + ' ' + key)
      }
    }
  }
})

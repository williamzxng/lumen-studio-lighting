import { lightRoles } from './lightRoles.ts'
import type { Preset } from './lighting.ts'

export const languages = {
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  ja: '日本語',
  ko: '한국어',
  ar: 'العربية',
  nl: 'Nederlands',
  id: 'Bahasa Indonesia',
  ru: 'Русский',
  hi: 'हिन्दी',
  tr: 'Türkçe',
  pl: 'Polski',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  uk: 'Українська',
  sv: 'Svenska',
  fi: 'Suomi',
  cs: 'Čeština',
  he: 'עברית',
  el: 'Ελληνικά',
  ro: 'Română',
  hu: 'Magyar',
  fa: 'فارسی',
  bn: 'বাংলা',
  da: 'Dansk',
  no: 'Norsk',
  ms: 'Bahasa Melayu',
  ur: 'اردو',
  bg: 'Български',
  hr: 'Hrvatski',
  sr: 'Српски',
  sk: 'Slovenčina',
  sl: 'Slovenščina',
  ca: 'Català',
  lt: 'Lietuvių',
  lv: 'Latviešu',
  et: 'Eesti',
  is: 'Íslenska',
  fil: 'Filipino',
  sw: 'Kiswahili',
  ga: 'Gaeilge',
  cy: 'Cymraeg',
  eu: 'Euskara',
  gl: 'Galego',
  mt: 'Malti',
  sq: 'Shqip',
  mk: 'Македонски',
  bs: 'Bosanski',
  be: 'Беларуская',
  hy: 'Հայերեն',
  ka: 'ქართული',
  az: 'Azərbaycanca',
  kk: 'Қазақ тілі',
  uz: 'Oʻzbekcha',
  mn: 'Монгол',
  af: 'Afrikaans',
  zu: 'isiZulu',
  am: 'አማርኛ',
  ha: 'Hausa',
  yo: 'Yorùbá',
  so: 'Soomaali',
  mi: 'Te reo Māori',
  ne: 'नेपाली',
  si: 'සිංහල',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  mr: 'मराठी',
  gu: 'ગુજરાતી',
  pa: 'ਪੰਜਾਬੀ',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  km: 'ខ្មែរ',
  lo: 'ລາວ',
  my: 'မြန်မာ',
}
export type Language = keyof typeof languages
export const languageCodes = Object.keys(languages) as Language[]

function fold(name: string) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ʻʼ’']/g, '')
}

// Country names are search hints only. Several languages can match one place.
// Never guess a visitor's language from their location.
const regions: Record<Language, string> = {
  en: 'AU GB US CA NZ IE MT SG IN PH MY HK ZA NG KE GH TZ UG RW ZM ZW BW NA MU SC LS SZ SS SL GM LR CM MW PK JM BB BS TT BZ GY AG GD DM KN LC VC FJ PG VU SB WS TO TV KI NR PW MH FM',
  'zh-Hans': 'CN SG MY',
  'zh-Hant': 'TW HK MO',
  es: 'ES MX AR BO CL CO CR CU DO EC SV GQ GT HN NI PA PY PE PR UY VE',
  fr: 'FR BE CA CH LU MC HT MU SC SN CI CD CG CM BJ BF BI CF TD KM DJ GA GN MG ML NE RW TG VU',
  de: 'DE AT CH LI LU BE',
  it: 'IT SM VA CH',
  'pt-BR': 'BR',
  'pt-PT': 'PT AO CV GW MZ ST TL MO',
  ja: 'JP',
  ko: 'KR KP',
  ar: 'AE EG DZ BH IQ JO KW LB LY MA OM PS QA SA SD SY TN YE MR SO KM DJ',
  nl: 'NL BE SR AW CW',
  id: 'ID',
  ru: 'RU KZ KG BY',
  hi: 'IN',
  tr: 'TR CY',
  pl: 'PL',
  vi: 'VN',
  th: 'TH',
  uk: 'UA',
  sv: 'SE FI',
  fi: 'FI',
  cs: 'CZ',
  he: 'IL',
  el: 'GR CY',
  ro: 'RO MD',
  hu: 'HU',
  fa: 'IR',
  bn: 'BD IN',
  da: 'DK FO',
  no: 'NO',
  ms: 'MY SG BN',
  ur: 'PK',
  bg: 'BG',
  hr: 'HR BA',
  sr: 'RS BA ME',
  sk: 'SK',
  sl: 'SI',
  ca: 'AD ES',
  lt: 'LT',
  lv: 'LV',
  et: 'EE',
  is: 'IS',
  fil: 'PH',
  sw: 'TZ KE UG RW CD BI',
  ga: 'IE',
  cy: 'GB',
  eu: 'ES FR',
  gl: 'ES',
  mt: 'MT',
  sq: 'AL XK MK',
  mk: 'MK',
  bs: 'BA',
  be: 'BY',
  hy: 'AM',
  ka: 'GE',
  az: 'AZ',
  kk: 'KZ',
  uz: 'UZ',
  mn: 'MN',
  af: 'ZA NA',
  zu: 'ZA',
  am: 'ET',
  ha: 'NG NE GH',
  yo: 'NG BJ',
  so: 'SO DJ ET',
  mi: 'NZ',
  ne: 'NP IN',
  si: 'LK',
  ta: 'IN LK SG MY',
  te: 'IN',
  mr: 'IN',
  gu: 'IN',
  pa: 'IN',
  kn: 'IN',
  ml: 'IN',
  km: 'KH',
  lo: 'LA',
  my: 'MM',
}
const aliases: Partial<Record<Language, string>> = {
  bn: 'Bengali',
  fil: 'Tagalog',
  cy: 'Wales Cymru',
  eu: 'Basque Country Euskal Herria',
  gl: 'Galicia',
  mi: 'Maori',
  pa: 'Panjabi Gurmukhi',
  si: 'Sinhalese',
  my: 'Myanmar Burmese',
  km: 'Cambodian',
  uz: 'O‘zbek tili',
}
// Some browsers ship partial region data. Also cover names from languages
// that aren't available as interface translations yet.
const placeAliases: Record<string, string[]> = {
  IS: ['Ísland'],
  LU: ['Lëtzebuerg'],
  IE: ['Éire'],
  PH: ['Pilipinas'],
  CH: ['Schweiz', 'Suisse', 'Svizzera', 'Svizra'],
  CV: ['Cabo Verde', 'Cape Verde'],
  TL: ['Timor-Leste', 'East Timor'],
  TR: ['Türkiye', 'Turkey'],
  CZ: ['Česko', 'Czech Republic'],
  LK: ['ශ්‍රී ලංකාව', 'இலங்கை'],
  MM: ['Myanmar', 'Burma', 'မြန်မာ'],
  MK: ['Macedonia', 'Македонија'],
  GE: ['საქართველო'],
  AM: ['Հայաստան'],
  NZ: ['Aotearoa', 'New Zealand'],
  ZA: ['South Africa', 'Suid-Afrika', 'iNingizimu Afrika'],
  GB: ['UK', 'U.K.', 'Britain', 'Great Britain'],
}

// Keep the list recognizable even after an accidental language switch.
// Only search terms depend on the interface language.
const englishNames = new Intl.DisplayNames('en', {
  type: 'language',
  languageDisplay: 'standard',
  fallback: 'none',
})
const byEnglishName = new Intl.Collator('en', { sensitivity: 'base' })
const menuOrder = languageCodes
  .map((code) => ({ code, label: languages[code], name: englishNames.of(code) ?? languages[code] }))
  .sort((a, b) => byEnglishName.compare(a.name, b.name))

export function languageOptions(locale: Language) {
  const localized = new Intl.DisplayNames(locale, { type: 'language', languageDisplay: 'standard' })
  const english = new Intl.DisplayNames('en', { type: 'language' })
  const places = [locale, 'en'].map((lang) => new Intl.DisplayNames(lang, { type: 'region' }))
  return menuOrder.map(({ code, label, name }) => {
    const nativePlaces = new Intl.DisplayNames(code, { type: 'region' })
    return {
      code,
      label,
      english: name,
      keywords: fold([code, label, name, english.of(code), localized.of(code), aliases[code]].join(' ')),
      countries: regions[code]
        .split(' ')
        .flatMap((region) => [
          ...[...places, nativePlaces].map((names) => fold(names.of(region) ?? '')),
          ...(placeAliases[region] ?? []).map(fold),
        ]),
    }
  })
}

export function matchLanguages(options: ReturnType<typeof languageOptions>, query: string) {
  const input = query.trim()
  const term = fold(input)
  if (!term) return options
  // UK is a country abbreviation, while uk is the language code for Ukrainian.
  if (input === 'UK') return options.filter(({ countries }) => countries.includes(term))
  const exact = options.find(({ code }) => code.toLowerCase() === (term === 'tl' ? 'fil' : term))
  if (exact) return [exact]
  const country = options.filter(({ countries }) => countries.includes(term))
  if (country.length) return country
  const words = term.split(/\s+/)
  const byName = options.filter(({ keywords }) => words.every((word) => keywords.includes(word)))
  if (byName.length) return byName
  return options.filter(({ countries }) =>
    countries.some((country) => country === term || (term.length >= 3 && country.startsWith(term))),
  )
}

export function detect(preferences: readonly string[]): Language {
  for (const preference of preferences) {
    const [primary, script] = preference.toLowerCase().split('-')
    if (primary === 'nb' || primary === 'nn') return 'no'
    if (primary === 'iw') return 'he'
    if (primary === 'tl') return 'fil'
    if (['pa', 'az', 'uz'].includes(primary) && script === 'arab') continue
    if (primary === 'pa' && script === 'pk') continue
    if (primary === 'mn' && script === 'mong') continue
    if (primary === 'pt' && script && regions['pt-PT'].split(' ').includes(script.toUpperCase()))
      return 'pt-PT'
    if (primary === 'zh' && ['hant', 'tw', 'hk', 'mo'].includes(script)) return 'zh-Hant'
    const match = languageCodes.find((code) => code.split('-')[0] === primary)
    if (match) return match
  }
  return 'en'
}
const storageKey = 'lumen.language.v1'
function initialLanguage() {
  if (typeof document === 'undefined') return 'en'
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && Object.hasOwn(languages, saved)) return saved as Language
  } catch {
    /* Private browsing */
  }
  return detect(navigator.languages)
}
export let language: Language = initialLanguage()
export function setLanguage(code: Language) {
  language = code
  document.documentElement.lang = code
  document.documentElement.dir = ['ar', 'fa', 'he', 'ur'].includes(code) ? 'rtl' : 'ltr'
  document.title = 'Lumen — ' + tr('Studio lighting')
  try {
    localStorage.setItem(storageKey, code)
  } catch {
    /* Use the selection for this tab. */
  }
}
// Load only the selected dictionary. English is the source text.
const catalog: Partial<Record<Language, Record<string, string>>> = {}
const loaders =
  typeof document === 'undefined'
    ? {}
    : import.meta.glob<Record<string, string>>('./locales/*.json', { import: 'default' })
export async function loadLanguage(code: Language) {
  if (code !== 'en' && !catalog[code]) catalog[code] = await loaders['./locales/' + code + '.json']()
}
export function tr(key: string, ...args: (string | number)[]) {
  const translated = catalog[language]?.[key]
  const value = typeof translated === 'string' ? translated : key
  return args.length ? value.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : value
}
export function presetName(p: Preset) {
  return p.category === 'Saved' ? p.name : tr(p.name)
}
export function lightName(name: string) {
  const match = /^(.*) (\d+)$/.exec(name)
  const base = match?.[1] ?? name
  if (lightRoles.some((role) => role === base) || (match && ['Light', 'Card', 'Flag'].includes(base)))
    return tr(base) + (match ? ' ' + match[2] : '')
  return name
}

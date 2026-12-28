import type { Preset, Rig } from './lighting.ts'
import { restoreCameraRange, setup } from './setup.ts'

export const shelf = 'lumen.presets.v1'
export type SavedPreset = Preset & { thumb: string; revision?: number }
type LibraryRecord = {
  id: string
  name: string
  thumb: string
  settings: Rig
  revision?: number
}
export const validName = (name: string) =>
  typeof name === 'string' && !!name.trim() && name.length <= 40 && !/[\x00-\x1f]/.test(name)

export function card({ id, name, thumb, settings, revision }: LibraryRecord): SavedPreset {
  if (
    !/^[a-zA-Z0-9_-]{1,96}$/.test(id) ||
    !validName(name) ||
    typeof thumb !== 'string' ||
    !/^data:image\/(jpeg|png|webp);base64,[\w+/]+=*$/.test(thumb)
  )
    throw Error('invalid')
  return {
    ...setup(restoreCameraRange(settings)),
    id,
    name,
    thumb,
    revision,
    category: 'Saved',
    tip: 'Your saved setup. Click a light to isolate it, or drag to move it.',
  }
}

// Keep the original flat format, including for saves from before camera support.
// Keep the original array intact so saving a good card cannot erase unreadable rows.
export function decodeShelf(rows: unknown[]) {
  const cards: SavedPreset[] = []
  const seen = new Set<string>()
  for (const data of rows) {
    try {
      const p = data as SavedPreset
      if (typeof p.id !== 'string' || seen.has(p.id)) continue
      const parsed = card({ ...p, settings: p })
      seen.add(p.id)
      cards.push(parsed)
    } catch {
      // A damaged save must not prevent opening the gallery or using its neighbours.
    }
  }
  return { cards, damaged: cards.length !== rows.length }
}

function rawShelf() {
  const rows = JSON.parse(localStorage.getItem(shelf) ?? '[]')
  if (!Array.isArray(rows)) throw Error('invalid')
  return rows as unknown[]
}
export function readBrowser() {
  try {
    return decodeShelf(rawShelf())
  } catch {
    return { cards: [], damaged: true }
  }
}

export function writeBrowser(previous?: SavedPreset, next?: SavedPreset) {
  const rows = rawShelf()
  if (previous) {
    const index = rows.findIndex((row) => (row as Preset | null)?.id === previous.id)
    const current = decodeShelf([rows[index]]).cards[0]
    if (!current || current.revision !== previous.revision) throw Error('conflict')
    rows.splice(index, 1)
  }
  if (next) rows.unshift(next)
  localStorage.setItem(shelf, JSON.stringify(rows))
  return decodeShelf(rows)
}

export function copyName(proposed: string, cards: Preset[]) {
  const names = new Set(cards.map((p) => p.name))
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? '' : ' ' + i
    const name =
      proposed
        .slice(0, 40 - suffix.length)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + suffix
    if (!names.has(name)) return name
  }
}

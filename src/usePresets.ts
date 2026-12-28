import { useEffect, useMemo, useState } from 'react'
import { sceneChoices, type Rig } from './lighting'
import { card, readBrowser, shelf, writeBrowser, type SavedPreset } from './presetStorage'

export function usePresets() {
  const [{ cards: saved, damaged }, setLibrary] = useState(readBrowser)
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === shelf || event.key === null) setLibrary(readBrowser())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const choices = useMemo(() => [...sceneChoices, ...saved], [saved])

  function save(settings: Rig, name: string, thumb: string, previous?: SavedPreset) {
    const preset = card({
      name,
      thumb,
      settings,
      id: previous?.id ?? crypto.randomUUID(),
      revision: Math.max(Date.now(), (previous?.revision ?? 0) + 1),
    })
    setLibrary(writeBrowser(previous, preset))
    return preset
  }

  function remove(previous: SavedPreset) {
    setLibrary(writeBrowser(previous))
  }

  return { saved, choices, damaged, save, remove, retry: () => setLibrary(readBrowser()) }
}
export type Library = ReturnType<typeof usePresets>

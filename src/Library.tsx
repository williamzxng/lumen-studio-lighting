import { useState } from 'react'
import { Pencil, Trash2, Camera } from 'lucide-react'
import { Dialog } from './controls'
import { tr, presetName } from './i18n'
import type { Preset, Rig } from './lighting'
import type { ImportedModel } from './scene/clay'
import type { Library } from './usePresets'
import { copyName, validName, type SavedPreset } from './presetStorage'
import { forgetPlacement, rememberPlacement, savedPlacement } from './modelPlacement'
import './library.css'

export function LibraryStatus({ store }: { store: Library }) {
  if (!store.damaged) return null
  return (
    <div className="library-status" role="status">
      <span>{tr('Some saved presets could not be loaded.')}</span>
      <button type="button" className="btn" onClick={store.retry}>
        {tr('Retry')}
      </button>
    </div>
  )
}

export function SavedTools({
  preset,
  restore,
  rename,
  remove,
}: {
  preset: SavedPreset
  restore: () => void
  rename: () => void
  remove: () => void
}) {
  return (
    <div className="card-tools">
      <button
        className="icon"
        type="button"
        title={tr('Restore saved framing')}
        aria-label={tr('Restore saved framing') + ' · ' + preset.name}
        onClick={restore}
      >
        <Camera size={14} />
      </button>
      <button
        className="icon"
        type="button"
        title={tr('Rename')}
        aria-label={tr('Rename') + ' · ' + preset.name}
        onClick={rename}
      >
        <Pencil size={13} />
      </button>
      <button
        className="icon"
        type="button"
        title={tr('Remove saved preset')}
        aria-label={tr('Remove {0}', preset.name)}
        onClick={remove}
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
}

export function SaveDialog({
  store,
  base,
  rename,
  rig,
  model,
  preview,
  temporary,
  close,
  done,
}: {
  store: Library
  base: Preset
  rename?: SavedPreset
  rig: Rig
  model?: ImportedModel
  preview: string
  temporary: boolean
  close: () => void
  done: (p: SavedPreset, placementError: boolean) => void
}) {
  const existing =
    rename ??
    (base.category === 'Saved' && store.saved.some((p) => p.id === base.id)
      ? (base as SavedPreset)
      : undefined)
  const [update, setUpdate] = useState(!!existing)
  const [copy, setCopy] = useState(() => copyName(tr('{0} copy', presetName(base)), store.saved))
  const [current, setCurrent] = useState(existing?.name ?? '')
  const [error, setError] = useState('')
  const [placement, setPlacement] = useState(
    () => !!(model && existing && savedPlacement(model, existing.id)),
  )
  const target = update ? existing : undefined
  const name = (target ? current : copy).trim()
  const action = rename
    ? tr('Rename')
    : target
      ? tr('Update preset')
      : existing
        ? tr('Save a copy')
        : tr('Save preset')
  const blocked = !validName(name)
  function submit() {
    if (blocked) return
    try {
      const result = store.save(rename ?? rig, name, rename?.thumb ?? preview, target)
      let placementError = false
      if (!rename) {
        try {
          if (model && placement && rig.modelPose)
            rememberPlacement(model, result.id, rig.modelPose, !!rig.modelOriginal)
          else if (target) forgetPlacement(result.id)
        } catch {
          placementError = true
        }
      }
      done(result, placementError)
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'conflict'
          ? tr('Unable to access saved presets')
          : tr('This browser could not save the preset. Check available storage.'),
      )
    }
  }
  return (
    <Dialog name={rename ? tr('Rename') : tr('Save preset')} close={close}>
      <form
        className="preset-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="save-preview">
          <img src={rename?.thumb ?? preview} alt="" width={85} height={75} />
          <label>
            {tr('Preset name')}
            <input
              autoFocus
              required
              type="text"
              maxLength={40}

              value={target ? current : copy}
              onChange={(e) => (target ? setCurrent : setCopy)(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        </div>
        {!rename && existing && (
          <div className="settings-nav save-mode">
            <button
              type="button"
              aria-pressed={!!target}

              onClick={() => {
                setUpdate(true)
                setError('')
              }}
            >
              {tr('Update preset')}
            </button>
            <button
              type="button"
              aria-pressed={!target}

              onClick={() => {
                setUpdate(false)
                setError('')
              }}
            >
              {tr('Save a copy')}
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {!rename && (
          <>
            <p>{tr('Stored locally with the original gel colours and current framing.')}</p>
            {temporary && (
              <p>{tr('Save includes the full lighting setup, without temporary previews.')}</p>
            )}
            {model && <p>{tr('The thumbnail shows your model. Reopen the file to use it again.')}</p>}
            {model?.fingerprint && (
              <label className="save-placement">
                <input
                  type="checkbox"
                  checked={placement}

                  onChange={(e) => setPlacement(e.target.checked)}
                />
                {tr('Remember placement and material in this browser')}
              </label>
            )}
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={close}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" disabled={blocked} type="submit">
            {action}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

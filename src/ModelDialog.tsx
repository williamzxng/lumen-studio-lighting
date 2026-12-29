import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowLeftRight, ChevronDown, FolderOpen, LoaderCircle, Move, Scan, Undo2 } from 'lucide-react'
import { Dialog } from './controls'
import { language, tr } from './i18n'
import { modelAccept, modelFiles } from './scene/modelFiles'
import { loadLocalModel } from './scene/loadLocalModel'
import {
  maxModelMiB,
  ModelImportError,
  maxTriangles,
  maxVertices,
  type ImportedModel,
} from './scene/clay'

const modelError = 'Cannot load this model. Check the format and limits.'

function useModelPicker(
  apply: (model: ImportedModel) => void,
  error: (message: string) => void,
  waiting = false,
) {
  const input = useRef<HTMLInputElement>(null)
  const [selection, setSelection] = useState<File[]>()
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  const load = useEffectEvent(async (files: File[]) => {
    if (job.current) return
    const controller = (job.current = new AbortController())
    try {
      const model = await loadLocalModel(modelFiles(files), controller.signal)
      if (!input.current || controller.signal.aborted) return model.geometry.dispose()
      try {
        apply(model)
      } catch (error) {
        model.geometry.dispose()
        throw error
      }
    } catch (reason) {
      if (input.current && !controller.signal.aborted)
        error(
          reason instanceof ModelImportError
            ? [tr(reason.message, maxModelMiB), reason.detail].filter(Boolean).join(' · ')
            : modelError,
        )
    } finally {
      job.current = null
      if (input.current) setSelection(undefined)
    }
  })
  // Keep the selection in the dialog until the portrait can accept a
  // replacement. Closing the dialog also discards a pending selection.
  useEffect(() => {
    if (selection && !waiting) void load(selection)
  }, [selection, waiting])
  const picker = (
    <input
      ref={input}
      hidden
      type="file"
      multiple
      accept={modelAccept}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? [])
        e.target.value = ''
        if (files.length) setSelection(files)
      }}
    />
  )
  return { picker, busy: !!selection, choose: () => input.current?.click() }
}

export function ReplaceModelButton({
  apply,
  error,
}: {
  apply: (model: ImportedModel) => void
  error: (message: string) => void
}) {
  const { picker, busy, choose } = useModelPicker(apply, error)
  return (
    <>
      {picker}
      <button
        className="change-model"
        title={tr('Replace model')}
        aria-label={busy ? tr('Preparing model…') : tr('Replace model')}
        aria-busy={busy}
        disabled={busy}
        onClick={choose}
      >
        {busy ? <LoaderCircle className="preparing-model" size={15} /> : <ArrowLeftRight size={15} />}
        <span>{tr('Replace model')}</span>
      </button>
    </>
  )
}

export function ModelDialog({
  close,
  waiting,
  apply,
  custom,
  edit,
  frame,
}: {
  close: () => void
  waiting: boolean
  apply: (subject?: ImportedModel) => void
  custom: boolean
  edit: () => void
  frame: () => void
}) {
  const [failure, setFailure] = useState('')
  const { picker, busy, choose } = useModelPicker(apply, setFailure, waiting)
  return (
    <Dialog name={tr('Import model')} close={close}>
      <div className="model-picker">
        {picker}
        <button
          className="btn primary"
          disabled={busy}
          onClick={choose}
          aria-busy={busy}
          aria-describedby="model-formats"
        >
          {busy ? (
            <LoaderCircle className="preparing-model" size={17} />
          ) : custom ? (
            <ArrowLeftRight size={17} />
          ) : (
            <FolderOpen size={17} />
          )}
          <span aria-live="polite">
            {busy ? tr('Preparing model…') : custom ? tr('Replace model') : tr('Choose model')}
          </span>
        </button>
        {failure && !busy && <p role="alert">{tr(failure)}</p>}
        <dl className="model-formats" id="model-formats">
          <dt>GLB</dt>
          <dd>{tr('One file with embedded textures')}</dd>
          <dt>glTF</dt>
          <dd>{tr('Select glTF, BIN and textures together')}</dd>
          <dt>FBX</dt>
          <dd>{tr('Include any separate textures')}</dd>
          <dt>OBJ</dt>
          <dd>{tr('Select OBJ, MTL and textures together')}</dd>
          <dt>STL</dt>
          <dd>{tr('One file without texture maps')}</dd>
        </dl>
        <details className="import-details">
          <summary>
            {tr('Import details')}
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <p>
            {tr(
              'Static models only. Up to {0} MB total and {1} vertices.',
              maxModelMiB,
              maxVertices.toLocaleString(language),
            )}{' '}
            {tr('Up to {0} triangles.', maxTriangles.toLocaleString(language))}
          </p>
          <p dir="ltr">glTF / FBX / OBJ · PNG / JPEG</p>
          <p>{tr('Dense models are simplified automatically. Your file stays unchanged.')}</p>
          <p>
            {tr(
              'Local only. Reselect after reloading or opening a link. Saved setups exclude the model.',
            )}
          </p>
        </details>
        {custom && (
          <div className="light-picker menu-list">
            <button disabled={busy} onClick={edit}>
              <Move size={17} />
              {tr('Edit model')}
            </button>
            <button disabled={busy} onClick={frame}>
              <Scan size={17} />
              {tr('Frame subject')}
            </button>
            <button disabled={busy} onClick={() => apply()}>
              <Undo2 size={17} />
              {tr('Return to David')}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}

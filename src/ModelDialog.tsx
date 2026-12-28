import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Box, LoaderCircle, Move, Scan, Undo2 } from 'lucide-react'
import { Dialog } from './controls'
import { language, tr } from './i18n'
import { loadLocalModel } from './scene/loadLocalModel'
import {
  fitsSourceBudget,
  modelSizeError,
  maxModelMiB,
  ModelImportError,
  maxTriangles,
  maxVertices,
  type ImportedModel,
} from './scene/clay'

const modelError = 'Cannot load this model. Check the format and limits.'

function useModelPicker(apply: (model: ImportedModel) => void, error: (message: string) => void) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  async function load(files: File[]) {
    if (job.current) return
    const controller = (job.current = new AbortController())
    setBusy(true)
    try {
      const models = files.filter((f) => /\.(glb|obj|stl)$/i.test(f.name))
      const file = models[0]
      if (models.length !== 1) throw new ModelImportError('Choose one GLB, OBJ or STL file.')
      if (!fitsSourceBudget(files)) return error(tr(modelSizeError, maxModelMiB))
      if (files.length > 1 && !/\.obj$/i.test(file.name))
        throw new ModelImportError('Only OBJ accepts separate material and texture files.')
      if (files.length > 66 || files.some((f) => f !== file && !/\.(mtl|png|jpe?g)$/i.test(f.name)))
        throw new Error()
      const model = await loadLocalModel([file, ...files.filter((f) => f !== file)], controller.signal)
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
      if (input.current) setBusy(false)
    }
  }
  const picker = (
    <input
      ref={input}
      hidden
      type="file"
      multiple
      accept=".glb,.obj,.stl,.mtl,.png,.jpg,.jpeg"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? [])
        e.target.value = ''
        if (files.length) void load(files)
      }}
    />
  )
  return { picker, busy, choose: () => input.current?.click() }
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
  apply,
  custom,
  edit,
  frame,
}: {
  close: () => void
  apply: (subject?: ImportedModel) => void
  custom: boolean
  edit: () => void
  frame: () => void
}) {
  const [failure, setFailure] = useState('')
  const { picker, busy, choose } = useModelPicker(apply, setFailure)
  return (
    <Dialog name={tr('Import model')} close={close}>
      <div className="light-picker menu-list">
        {picker}
        {custom && (
          <button disabled={busy} onClick={edit}>
            <Move size={17} />
            {tr('Edit model')}
          </button>
        )}
        <button disabled={busy} onClick={choose} aria-busy={busy}>
          {busy ? (
            <LoaderCircle className="preparing-model" size={17} />
          ) : custom ? (
            <ArrowLeftRight size={17} />
          ) : (
            <Box size={17} />
          )}
          <span aria-live="polite">
            {busy ? tr('Preparing model…') : custom ? tr('Replace model') : tr('Choose model')}
          </span>
        </button>
        {custom && (
          <>
            <button disabled={busy} onClick={frame}>
              <Scan size={17} />
              {tr('Frame subject')}
            </button>
            <button disabled={busy} onClick={() => apply()}>
              <Undo2 size={17} />
              {tr('Return to David')}
            </button>
          </>
        )}
      </div>
      {failure && !busy && <p role="alert">{tr(failure)}</p>}
      <p>
        {tr(
          'Static models only. Up to {0} MB total and {1} vertices.',
          maxModelMiB,
          maxVertices.toLocaleString(language),
        )}{' '}
        {tr('Up to {0} triangles for GLB, OBJ and STL.', maxTriangles.toLocaleString(language))}
      </p>
      <p>{tr('Dense models are simplified automatically. Your file stays unchanged.')}</p>
      <details className="menu-notes">
        <summary>OBJ · MTL</summary>
        <p>{tr('For OBJ, select the MTL and textures together. Models without materials use clay.')}</p>
      </details>
      <p>
        {tr('Local only. Reselect after reloading or opening a link. Saved setups exclude the model.')}
      </p>
    </Dialog>
  )
}

import { ImageOutput } from './ImageOutput'
import { nativeOutput, type Output } from './output'
import { useRef, useState } from 'react'
import type { PerspectiveCamera } from 'three'
import {
  type CameraFrame,
  cameraFile,
  parseCamera,
  setup,
  description,
  fragment,
  parseSetup,
  setupLimit,
} from './setup'
import { tr } from './i18n'
import { Box, Download, FileJson, Link2, Copy, Upload } from 'lucide-react'
import { Dialog } from './controls'
import { passive, type Rig, type Preset } from './lighting'
import { blenderLights } from './usd'

export function downloadFile(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'Lumen - ' + name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export function ImportJSON({
  load,
  loadCamera,
}: {
  load: (value: Preset) => void
  loadCamera: (frame: CameraFrame) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState(false)
  async function read(file: File) {
    try {
      if (file.size > setupLimit) throw new Error()
      const text = await file.text()
      if (!input.current) return
      if (JSON.parse(text).kind === 'lumen.camera') loadCamera(parseCamera(text))
      else load(parseSetup(text))
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void read(file)
        }}
      />
      <button onClick={() => input.current?.click()}>
        <Upload size={17} />
        {tr('Import JSON')}
      </button>
      {error && <p role="alert">{tr('Invalid setup')}</p>}
    </>
  )
}

export function Export({
  source,
  rig,
  name,
  close,
  png,
  quick,
  trace,
  supported,
  quality,
  viewport,
  toast,
}: {
  rig: Rig
  name: string
  close: () => void
  source: HTMLCanvasElement
  png: (trace: boolean, output: Output) => void
  quick: boolean
  trace: boolean
  supported: boolean
  quality: boolean
  viewport?: PerspectiveCamera
  toast: (msg: string) => void
}) {
  const [output, setOutput] = useState(nativeOutput)
  const [manual, setManual] = useState('')
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied')
      close()
    } catch {
      setManual(text)
    }
  }
  const emitters = rig.lights.filter((l) => l.on && !passive(l.type))
  return (
    <Dialog name={tr('Export')} close={close}>
      <div className="light-picker menu-list">
        <button
          aria-label={tr('Blender lights (.usda)')}
          disabled={!emitters.length}
          onClick={() => {
            const text = blenderLights(name, rig)
            if (text) downloadFile(name + '.usda', new Blob([text], { type: 'text/plain' }))
            close()
          }}
        >
          <Box size={17} />
          <span>{tr('Blender lights (.usda)')}</span>
          <small>{emitters.length}</small>
        </button>
        <button disabled={!quick} onClick={() => png(false, output)}>
          <Download size={17} />
          {tr('Export PNG')}
        </button>
        {supported && (
          <button
            disabled={!trace}
            title={
              quality
                ? tr('Render a full-resolution still with two diffuse bounces')
                : tr('Enable HD lighting first')
            }
            onClick={() => png(true, output)}
          >
            <Download size={17} />
            <span>{tr('Path-traced PNG')}</span>
            <small>{tr('48 samples')}</small>
          </button>
        )}
        <ImageOutput source={source} options={output} change={setOutput} />
        <hr />
        <button
          onClick={() => {
            downloadFile(
              name + '.json',
              new Blob([JSON.stringify(setup(rig), null, 2)], { type: 'application/json' }),
            )
            close()
          }}
        >
          <FileJson size={17} />
          {tr('Export JSON')}
        </button>
        <button
          onClick={() => {
            downloadFile(
              'Camera.json',
              new Blob([JSON.stringify(cameraFile(rig, viewport), null, 2)], {
                type: 'application/json',
              }),
            )
            close()
          }}
        >
          <FileJson size={17} />
          {tr('Export camera JSON')}
        </button>
        <hr />
        <button onClick={() => copy(location.origin + location.pathname + fragment(rig))}>
          <Link2 size={17} />
          {tr('Copy setup link')}
        </button>
        <button onClick={() => copy(description(rig))}>
          <Copy size={17} />
          {tr('Copy lighting description')}
        </button>
      </div>
      {manual && (
        <textarea
          className="manual-copy"
          aria-label={tr('Copy')}
          value={manual}
          readOnly
          autoFocus
          onFocus={(e) => e.target.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
      {rig.subjectY !== undefined && (
        <p>
          {tr('Local only. Reselect after reloading or opening a link. Saved setups exclude the model.')}
        </p>
      )}
      {!emitters.length && <p role="status">{tr('Add or enable a light to export to Blender.')}</p>}
      <details className="menu-notes">
        <summary>Blender · USD</summary>
        <p>
          {tr(
            'USD includes enabled lights with original gels. It skips previews, geometry, camera, world and backdrop. Power and shapes are approximate.',
          )}
        </p>
        {rig.lights.some((l) => passive(l.type)) && <p>{tr('Flags and reflectors are omitted.')}</p>}
        <p>
          {tr(
            'Blender → File → Import → Universal Scene Description. Enable Create Collection, disable Set Frame Range and move the parent Empty to your subject.',
          )}
        </p>
      </details>
    </Dialog>
  )
}

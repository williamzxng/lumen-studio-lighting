import { finishModel, ModelImportError, type PreparedMesh } from './clay.ts'

type Reply = { mesh?: PreparedMesh; message?: string; detail?: string }

export async function loadLocalModel(files: File[], signal: AbortSignal) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./prepareModel.worker.ts', import.meta.url), { type: 'module' })
  let timer: ReturnType<typeof setTimeout>
  const mesh = await new Promise<PreparedMesh>((resolve, reject) => {
    signal.onabort = () => reject(signal.reason)
    timer = setTimeout(() => reject(new Error('Model preparation timed out')), 60000)
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.mesh) resolve(data.mesh)
      else
        reject(
          data.message ? new ModelImportError(data.message, data.detail) : new Error('Invalid model'),
        )
    }
    worker.onerror = worker.onmessageerror = () => reject(new Error('Could not prepare model'))
    worker.postMessage(files)
  }).finally(() => {
    worker.terminate()
    clearTimeout(timer)
    signal.onabort = null
  })
  signal.throwIfAborted()
  return finishModel(mesh)
}

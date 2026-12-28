import { BufferAttribute, type BufferGeometry } from 'three'
import type { bakeLighting } from './importLighting.ts'
import type { bakeField } from './importField.ts'
import type { refineSurface } from './importSurface.ts'

type Lighting = ReturnType<typeof bakeLighting>
export type SurfaceBake = Lighting & {
  field: ReturnType<typeof bakeField>
  surface: ReturnType<typeof refineSurface>
}
type Bake = Lighting | SurfaceBake
const completed = new WeakMap<BufferGeometry, SurfaceBake>()
export const surfaceBake = (geometry: BufferGeometry) => completed.get(geometry)
const pending = new WeakMap<BufferGeometry, Promise<boolean>>()
export const pendingLighting = (geometry: BufferGeometry) => pending.get(geometry)

// One entry, in memory only. Never cache a source file, scene, pose or texture.
let last: { fingerprint: string; data: Bake } | undefined

export function prepareLighting(geometry: BufferGeometry, fingerprint: string) {
  if (typeof Worker === 'undefined') return
  const color = geometry.getAttribute('color')
  const count = color.count
  const bounce = new BufferAttribute(new Uint8Array(count * 4), 4, true)
  geometry.setAttribute('importBounce', bounce)
  function apply(data: Bake) {
    if ('field' in data) completed.set(geometry, data)
    for (let i = 0; i < count; i++) {
      color.setX(i, data.ao[i] / 255)
      if ('surface' in data) {
        color.setY(i, data.surface.relief[i * 2] / 255)
        color.setZ(i, data.surface.relief[i * 2 + 1] / 255)
      }
    }
    bounce.array.set(data.bounce)
    bounce.needsUpdate = color.needsUpdate = true
  }
  if (fingerprint && last?.fingerprint === fingerprint && last.data.ao.length === count) {
    apply(last.data)
    return
  }
  // The first frame uses the regular live shaders. A zero mean disables
  // bounce until all coefficients are ready, including on worker failure.
  const ready = new Promise<boolean>((resolve) => {
    let worker: Worker | undefined
    let finished = false
    const cancel = () => finish()
    const timeout = setTimeout(cancel, 30000)
    function finish(data?: Bake) {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      worker?.terminate()
      geometry.removeEventListener('dispose', cancel)
      if (data) {
        apply(data)
        if (fingerprint) last = { fingerprint, data }
      }
      resolve(!!data)
    }
    geometry.addEventListener('dispose', cancel)
    try {
      worker = new Worker(new URL('./importLighting.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<Bake>) => finish(data)
      worker.onerror = (event) => {
        event.preventDefault()
        cancel()
      }
      worker.onmessageerror = cancel
      // Structured clone keeps the original arrays usable by both renderers.
      worker.postMessage({
        position: geometry.getAttribute('position').array,
        normal: geometry.getAttribute('normal').array,
        index: geometry.index!.array,
      })
    } catch {
      cancel()
    }
  })
  pending.set(geometry, ready)
  void ready.then(() => pending.delete(geometry))
}

import { bakeLighting, type BakeMesh } from './importLighting'
import { bakeField } from './importField'
import { refineSurface } from './importSurface'

self.onmessage = ({ data }: MessageEvent<BakeMesh>) => {
  const lighting = bakeLighting(data)
  const transfer = Object.values(lighting).map((a) => a.buffer)
  // Keep the exact triangle renderer available if a pathological mesh
  // exceeds the distance field's work budget.
  try {
    const field = bakeField(data)
    const surface = refineSurface(data)
    self.postMessage(
      { ...lighting, field, surface },
      {
        transfer: [...transfer, field.data.buffer, ...Object.values(surface).map((a) => a.buffer)],
      },
    )
  } catch {
    self.postMessage(lighting, { transfer })
  }
}

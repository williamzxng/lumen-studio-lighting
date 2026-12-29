import {
  fitsSourceBudget,
  maxModelBytes,
  modelSizeError,
  ModelImportError,
  prepareConverted,
  prepareGlb,
  prepareGltf,
  type PreparedMesh,
} from './clay.ts'
import { convertMesh } from './importMesh.ts'
import { imageSize } from './materials.ts'

async function read(file: File) {
  return { name: file.name, data: await file.arrayBuffer() }
}

// Process one large photo at a time, before allocating the mesh.
// Read only a header to check the dimensions. Never pass an unbounded image
// to the decoder or build a full-resolution canvas.
async function prepareMaps(files: File[]) {
  let total = files.reduce((sum, file) => sum + file.size, 0)
  let pixelsLeft = 128 * 1024 * 1024
  const result: File[] = []
  for (const file of files) {
    result.push(file)
    if (!/\.(png|jpe?g)$/i.test(file.name)) continue
    const type = /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg'
    try {
      const header = new Uint8Array(
        await file.slice(0, type === 'image/png' ? 24 : 131072).arrayBuffer(),
      )
      const [width, height] = imageSize(header, type)
      const extent = Math.max(width, height)
      if (!width || !height || extent > 8192 || width * height > pixelsLeft) continue
      if (extent <= 2048 || (extent <= 4096 && total <= maxModelBytes)) continue
      pixelsLeft -= width * height
      const w = Math.max(1, Math.round((2048 * width) / extent))
      const h = Math.max(1, Math.round((2048 * height) / extent))
      const canvas = new OffscreenCanvas(w, h)
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      const bitmap = await createImageBitmap(file, {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'high',
      })
      try {
        ctx.drawImage(bitmap, 0, 0, w, h)
      } finally {
        bitmap.close()
      }
      const blob = await canvas.convertToBlob({ type, quality: 0.96 })
      if (blob.type !== type || (extent <= 4096 && blob.size >= file.size)) continue
      result[result.length - 1] = new File([blob], file.name, { type })
      total += blob.size - file.size
    } catch {
      // Unsupported maps still go through the normal material / clay fallback.
    }
  }
  if (total > maxModelBytes) throw new ModelImportError(modelSizeError)
  return result
}

async function prepare(files: File[]): Promise<PreparedMesh> {
  if (!fitsSourceBudget(files)) throw new ModelImportError(modelSizeError)
  const [model, ...companions] = await prepareMaps(files)
  const file = await read(model)
  if (/\.glb$/i.test(file.name)) return prepareGlb(file.data)
  const assets = await Promise.all(companions.map(read))
  if (/\.gltf$/i.test(file.name)) {
    const { convertGltf } = await import('./importGltf.ts')
    const { doc, data, missing } = await convertGltf(file, assets)
    return { ...(await prepareGltf(doc, data, file.data)), missing }
  }
  const { doc, data, missing } = /\.fbx$/i.test(file.name)
    ? await (await import('./importFbx.ts')).convertFbx(file, assets)
    : convertMesh(file, assets)
  return { ...(await prepareConverted(doc, data, file.data)), missing }
}

// The source File stays local. Transfer the fitted buffers once, then release
// the parser, simplifier's WebAssembly heap and any oversized source arrays.
self.onmessage = async ({ data }: MessageEvent<File[]>) => {
  try {
    const mesh = await prepare(data)
    const buffers = [mesh.position.buffer, mesh.normal.buffer, mesh.index.buffer]
    if (mesh.surface) {
      const { uv, second, tint, binary } = mesh.surface
      buffers.push(uv.buffer, second.buffer, tint.buffer, binary.buffer)
    }
    self.postMessage({ mesh }, { transfer: buffers })
  } catch (error) {
    self.postMessage(
      error instanceof ModelImportError ? { message: error.message, detail: error.detail } : {},
    )
  }
}

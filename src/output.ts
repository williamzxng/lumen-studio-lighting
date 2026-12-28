// Both export paths use the same centre crop as the preview. Never resize
// the live renderer or interrupt its progressively accumulated samples.
export type Output = { aspect: number; width: number }
export const nativeOutput: Output = { aspect: 0, width: 0 }

export function outputFrame(w: number, h: number, { aspect, width }: Output = nativeOutput) {
  const ratio = aspect || w / h
  const sw = Math.min(w, h * ratio),
    sh = Math.min(h, w / ratio)
  const maxWidth = Math.floor(Math.min(4096, 4096 * ratio, Math.sqrt(5760000 * ratio)))
  const dw = Math.max(1, Math.min(maxWidth, Math.round(width || sw)))
  const dh = Math.max(1, Math.round(dw / ratio))
  return {
    sx: (w - sw) / 2,
    sy: (h - sh) / 2,
    sw,
    sh,
    maxWidth,
    width: !aspect && !width ? w : dw,
    height: !aspect && !width ? h : dh,
  }
}

export function drawFrame(
  source: HTMLCanvasElement,
  destination: HTMLCanvasElement,
  output: Output,
  preview = false,
) {
  const f = outputFrame(source.width, source.height, output)
  const scale = preview ? Math.min(1, 600 / f.width, 300 / f.height) : 1
  destination.width = Math.max(1, Math.round(f.width * scale))
  destination.height = Math.max(1, Math.round(f.height * scale))
  const ctx = destination.getContext('2d')
  if (!ctx) return false
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, f.sx, f.sy, f.sw, f.sh, 0, 0, destination.width, destination.height)
  return true
}

export function encodePNG(source: HTMLCanvasElement, done: BlobCallback, output: Output = nativeOutput) {
  try {
    if (!output.aspect && !output.width) return source.toBlob(done, 'image/png')
    const canvas = document.createElement('canvas')
    if (!drawFrame(source, canvas, output)) return done(null)
    canvas.toBlob(done, 'image/png')
  } catch {
    done(null)
  }
}

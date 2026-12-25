// Keep shading at one resolution during and after edits. Use the larger
// pixel budget for the display transform and full-quality offline export.
export function renderSize(w: number, h: number, pixelRatio: number, fast = false) {
  const ratio = Math.min(Math.max(3, pixelRatio), Math.sqrt(5_760_000 / (w * h)), 4096 / Math.max(w, h))
  const width = Math.max(1, Math.round(w * ratio)),
    height = Math.max(1, Math.round(h * ratio))
  const interactive = Math.min(1, Math.sqrt((fast ? 980000 : 2520000) / (width * height)))
  return {
    width,
    height,
    previewWidth: Math.max(1, Math.round(width * interactive)),
    previewHeight: Math.max(1, Math.round(height * interactive)),
  }
}

// The small portrait shares its frame with two floating toolbars. Reserve
// room for David's crown at the default lens, even on a short phone.
export function portraitScale(width: number, height: number) {
  const margin = 0.96 + 0.04 * smooth((width - 390) / 90)
  const short = 1 - Math.max(0, Math.min(0.32, (53 / height - 0.07) * 2.34))
  // In landscape the preset strip leaves a short frame. Clear the two
  // toolbars until the gap between them is wide enough for the curls.
  const safeArea = 1 - (1 - short) * (1 - smooth((width - 470) / 120))
  return Math.min(1, width / height / 0.76) * Math.min(margin, safeArea)
}
function smooth(x: number) {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

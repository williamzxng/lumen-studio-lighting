import { fittedModel, modelScaleLimits, type ModelPose } from './lighting.ts'
import type { ImportedModel } from './scene/clay.ts'

// A placement is an explicit browser-only opt-in per preset. Neither the digest
// nor the transform belongs in a shared link or recovery draft.
const key = (id: string) => 'lumen.placement.v1.' + id

export function rememberPlacement(model: ImportedModel, id: string, pose: ModelPose, original: boolean) {
  if (!model.fingerprint) return
  localStorage.setItem(key(id), JSON.stringify({ fingerprint: model.fingerprint, pose, original }))
}
export function forgetPlacement(id: string) {
  localStorage.removeItem(key(id))
}
export function savedPlacement(model: ImportedModel, id: string) {
  if (!model.fingerprint) return
  try {
    const stored = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    if (!stored || stored.fingerprint !== model.fingerprint) return
    const pose = { ...fittedModel }
    for (const k of Object.keys(fittedModel) as (keyof ModelPose)[]) {
      const value = stored.pose[k]
      if (!Number.isFinite(value)) return
      if (k === 'scale') {
        if (value < modelScaleLimits.min || value > modelScaleLimits.max) return
      } else if (Math.abs(value) > (k.startsWith('r') ? 360 : 2)) return
      pose[k] = value
    }
    if (Math.hypot(pose.x, pose.z) > 0.851 || Math.abs(pose.y) > 0.851) return
    return { pose, original: model.hasMaterials && stored.original === true }
  } catch {
    return
  }
}

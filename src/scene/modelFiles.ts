import { fitsSourceBudget, ModelImportError, modelSizeError } from './clay.ts'

const formats = {
  glb: [],
  gltf: ['bin', 'glbin', 'glbuf', 'png', 'jpg', 'jpeg'],
  fbx: ['png', 'jpg', 'jpeg'],
  obj: ['mtl', 'png', 'jpg', 'jpeg'],
  stl: [],
} satisfies Record<string, string[]>

export const modelAccept = [...new Set([...Object.keys(formats), ...Object.values(formats).flat()])]
  .map((ext) => '.' + ext)
  .join(',')

function extension(file: File) {
  return file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? ''
}

// Browsers can order a multi-selection by filename, putting textures or the
// BIN first. The worker always receives one model followed by its sidecars.
export function modelFiles(files: File[]) {
  const models = files.filter((f) => Object.hasOwn(formats, extension(f)))
  if (models.length !== 1) throw new ModelImportError('Choose one model file.')
  if (!fitsSourceBudget(files)) throw new ModelImportError(modelSizeError)
  const file = models[0]
  const accepted: string[] = formats[extension(file) as keyof typeof formats]
  const companions = files.filter((f) => f !== file)
  if (companions.length > 65 || companions.some((f) => !accepted.includes(extension(f))))
    throw new ModelImportError('Cannot load this model. Check the format and limits.')
  return [file, ...companions]
}

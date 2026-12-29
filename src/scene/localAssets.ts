import type { FileData } from './importMesh.ts'
import { maxModelBytes, ModelImportError, modelSizeError } from './clay.ts'

// The browser grants access to the selected files only. A path in a model
// is a lookup key, never a URL to load. FBX also stores Windows paths.
function leaf(path: string) {
  return path.slice(1 + Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))).normalize('NFC')
}

export function basename(uri: string) {
  const path = uri.split(/[?#]/, 1)[0]
  try {
    return leaf(decodeURIComponent(path))
  } catch {
    return leaf(path)
  }
}

export function localFiles(files: FileData[]) {
  const names = new Map<string, FileData | null>()
  for (const file of files) {
    const key = leaf(file.name).toLowerCase()
    names.set(key, names.has(key) ? null : file)
  }
  return (uri: string) => {
    const decoded = basename(uri).toLowerCase()
    const file = names.has(decoded) ? names.get(decoded) : names.get(leaf(uri).toLowerCase())
    if (file === null)
      throw new ModelImportError(
        'Select the model and its supporting files together.',
        decoded.slice(0, 80),
      )
    return file
  }
}

// Both ASCII FBX and glTF can carry inline image data. Bound the decoded
// size before allocating, and never send a model-provided URI to fetch().
export function decodeDataUri(uri: string, limit = maxModelBytes): FileData {
  const comma = uri.indexOf(',')
  if (comma < 5 || comma > 128) throw new Error('Invalid data URI')
  const [mime, encoding, extra] = uri.slice(5, comma).toLowerCase().split(';')
  const suffix =
    mime === 'image/png'
      ? 'png'
      : /^image\/jpe?g$/.test(mime)
        ? 'jpg'
        : /^(application\/(octet-stream|gltf-buffer))?$/.test(mime)
          ? 'bin'
          : null
  if (!suffix || !/^data:/i.test(uri) || extra !== undefined) throw new Error('Unsupported data URI')
  const payload = uri.slice(comma + 1)
  let raw: string
  if (encoding === 'base64') {
    const str = payload.replace(/[\r\n\t ]/g, '')
    if (str.length > 4 * Math.ceil(limit / 3)) throw new ModelImportError(modelSizeError)
    raw = atob(str)
  } else {
    if (encoding || payload.length > limit * 3) throw new Error('Invalid inline buffer')
    raw = payload.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  }
  if (raw.length > limit) throw new ModelImportError(modelSizeError)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return { name: 'embedded.' + suffix, data: bytes.buffer }
}

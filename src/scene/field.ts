import * as T from 'three'

// One byte per voxel. A zero distance is encoded by level 128, with
// logarithmic precision concentrated in the first millimetres of plaster.
export async function distanceField() {
  const response = await fetch(import.meta.env.BASE_URL + 'models/david.sdf')
  if (!response.ok || !response.body) throw Error('Missing distance field')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const data = new Uint8Array(await new Response(stream).arrayBuffer())
  return decodeField(data)
}

const width = 320,
  height = 456,
  depth = 320

// Expand the delta stream in-place to avoid a second 45 MiB allocation.
export function decodeField(data: Uint8Array<ArrayBuffer>) {
  if (data.byteLength !== width * height * depth) throw Error('Invalid distance field')
  let value = 0
  for (let i = 0; i < data.length; i++) {
    value = (value + data[i]) & 255
    data[i] = value
  }
  return fieldTexture(data, width, height, depth)
}

export function fieldTexture(data: Uint8Array, width: number, height: number, depth: number) {
  const field = new T.Data3DTexture(data, width, height, depth)
  field.format = T.RedFormat
  field.type = T.UnsignedByteType
  field.minFilter = field.magFilter = T.LinearFilter
  field.unpackAlignment = 1
  field.needsUpdate = true
  return field
}

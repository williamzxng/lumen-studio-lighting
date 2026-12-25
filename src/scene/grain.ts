import * as T from 'three'

// A seamless volume rather than a UV map. Alpha is plaster height. RGB stores
// its signed central differences. Offsets wrap inside each axis so a surface
// can cross the texture boundary without changing the normal field.
export function grainField() {
  const n = 64
  const mask = n - 1
  const data = new Uint8Array(n * n * n * 4)
  let seed = 97217
  for (let i = 3; i < data.length; i += 4) {
    seed = (seed + 0x9e3779b9) >>> 0
    let bits = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b)
    bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
    data[i] = (bits ^ (bits >>> 16)) >>> 24
  }
  const height = (x: number, y: number, z: number) =>
    data[4 * ((x & mask) + n * ((y & mask) + n * (z & mask))) + 3]
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = 4 * (x + n * (y + n * z))
        data[i] = (256 + height(x + 1, y, z) - height(x - 1, y, z)) >> 1
        data[i + 1] = (256 + height(x, y + 1, z) - height(x, y - 1, z)) >> 1
        data[i + 2] = (256 + height(x, y, z + 1) - height(x, y, z - 1)) >> 1
      }
    }
  }
  const tex = new T.Data3DTexture(data, n, n, n)
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

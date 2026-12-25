import * as T from 'three'

// Sampled from Blender's OCIO pipeline with scripts/colour.py. The texture
// already contains sRGB display values. A second sRGB conversion is incorrect.
export async function displayTransform() {
  const response = await fetch(import.meta.env.BASE_URL + 'agx.bin')
  if (!response.ok) throw new Error('Missing display transform')
  const rgb = new Uint8Array(await response.arrayBuffer())
  const n = 48
  if (rgb.length !== n ** 3 * 3) throw new Error('Invalid AgX data')
  const rgba = new Uint8Array(n ** 3 * 4)
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgba[j] = rgb[i]
    rgba[j + 1] = rgb[i + 1]
    rgba[j + 2] = rgb[i + 2]
    rgba[j + 3] = 255
  }
  const lut = new T.Data3DTexture(rgba, n, n, n)
  lut.minFilter = lut.magFilter = T.LinearFilter
  lut.needsUpdate = true
  return lut
}

// Directional transfer for fitted meshes in object space, in metres. Matching
// scripts/bounce.cpp, each record holds visibility followed by nine moments:
// the vector, mean, and the xx, yy, xy, xz, yz entries of a traceless tensor.
export type BakeMesh = { position: Float32Array; normal: Float32Array; index: Uint32Array }

const fields = 10
const originBias = 0.00022
const reflectance = 0.65

// Visit the spherical Fibonacci spiral in bit-reversed order so even a
// shortened bake covers both poles and the horizon instead of one band.
function directionOrder(samples: number) {
  const order: number[] = []
  const size = 2 ** Math.ceil(Math.log2(samples))
  for (let i = 0; i < size; i++) {
    let k = 0
    for (let bit = 1; bit < size; bit *= 2) k = 2 * k + Number(!!(i & bit))
    if (k < samples) order.push(k)
  }
  return order
}

export function bakeLighting({ position, normal, index }: BakeMesh) {
  const count = position.length / 3
  // Keep the hit and weight arrays under 34 MiB even for unindexed CAD.
  // Budget both rays and projected triangles. One projection covers both
  // hemispheres; each vertex takes the direction above its own tangent.
  const samples = Math.max(1, Math.min(512, Math.floor(4400000 / Math.max(count, index.length / 6))))
  const hits = new Int32Array(count * samples).fill(-1)
  const weights = new Float32Array(hits.length)
  const total = new Float32Array(count)
  const light = new Float32Array(fields * count)
  const grid = Math.min(512, Math.max(16, Math.ceil(Math.sqrt(count) * 1.6)))
  const cells = grid * grid
  const first = new Int32Array(2 * cells),
    next = new Int32Array(count)
  const u = new Float32Array(count),
    v = new Float32Array(count),
    depth = new Float32Array(count)
  const rayU = new Float32Array(count),
    rayV = new Float32Array(count),
    rayDepth = new Float32Array(count),
    limit = new Float32Array(count)

  // Layered CAD exports can place thousands of triangles over the same
  // rays. Bound both cell visits and intersection tests, and use only
  // complete projections in the two gathers. This is independent of CPU speed.
  let cellsLeft = 400_000_000
  let testsLeft = 150_000_000
  let completed = 0
  // Bin the offset ray origins, then test exact triangle intersections in
  // each occupied cell. The grid is only a broad phase, not a depth map.
  sampling: for (const s of directionOrder(samples)) {
    const y = (s + 0.5) / samples,
      phi = 2.39996323 * s
    const r = Math.sqrt(1 - y * y),
      c = Math.cos(phi),
      t = Math.sin(phi)
    const x = r * c,
      z = r * t
    let minU = Infinity,
      minV = Infinity,
      maxU = -Infinity,
      maxV = -Infinity
    const offset = completed * count
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const a = position[j],
        b = position[j + 1],
        d = position[j + 2]
      const nx = normal[j],
        ny = normal[j + 1],
        nz = normal[j + 2]
      u[i] = a * t - d * c
      v[i] = (a * c + d * t) * y - b * r
      depth[i] = a * x + b * y + d * z
      const cosine = nx * x + ny * y + nz * z
      weights[offset + i] = cosine
      rayU[i] = u[i] + originBias * (nx * t - nz * c)
      rayV[i] = v[i] + originBias * ((nx * c + nz * t) * y - ny * r)
      rayDepth[i] = depth[i] + originBias * cosine
      minU = Math.min(minU, rayU[i])
      maxU = Math.max(maxU, rayU[i])
      minV = Math.min(minV, rayV[i])
      maxV = Math.max(maxV, rayV[i])
    }
    const scaleU = (grid - 0.01) / Math.max(1e-6, maxU - minU)
    const scaleV = (grid - 0.01) / Math.max(1e-6, maxV - minV)
    first.fill(-1)
    limit.fill(1)
    for (let i = 0; i < count; i++) {
      u[i] = (u[i] - minU) * scaleU
      v[i] = (v[i] - minV) * scaleV
      rayU[i] = (rayU[i] - minU) * scaleU
      rayV[i] = (rayV[i] - minV) * scaleV
      // Keep opposite-facing origins in separate lists, so a receiver
      // only visits front-facing rays in its bounding box.
      const side = weights[offset + i] > 0 ? 0 : cells
      const bin = side + Math.floor(rayV[i]) * grid + Math.floor(rayU[i])
      next[i] = first[bin]
      first[bin] = i
    }
    for (let j = 0; j < index.length; j += 3) {
      const a = index[j],
        b = index[j + 1],
        d = index[j + 2]
      const au = u[a],
        av = v[a],
        bu = u[b] - au,
        bv = v[b] - av,
        du = u[d] - au,
        dv = v[d] - av
      const det = bu * dv - bv * du
      if (Math.abs(det) < 1e-14 * scaleU * scaleV) continue
      const inv = 1 / det
      const left = Math.max(0, Math.floor(Math.min(au, u[b], u[d]))),
        right = Math.min(grid - 1, Math.floor(Math.max(au, u[b], u[d])))
      const top = Math.max(0, Math.floor(Math.min(av, v[b], v[d]))),
        bottom = Math.min(grid - 1, Math.floor(Math.max(av, v[b], v[d])))
      if (left > right || top > bottom) continue
      cellsLeft -= (right - left + 1) * (bottom - top + 1)
      if (cellsLeft < 0) break sampling
      // U cross V points opposite to the sample direction.
      const side = det > 0 ? 0 : cells
      for (let row = side + top * grid; row <= side + bottom * grid; row += grid) {
        for (let cell = row + left; cell <= row + right; cell++) {
          for (let i = first[cell]; i >= 0; i = next[i]) {
            if (--testsLeft < 0) break sampling
            const fu = rayU[i] - au,
              fv = rayV[i] - av
            const h = (fu * dv - fv * du) * inv
            if (h < 0 || h > 1) continue
            const k = (fv * bu - fu * bv) * inv
            if (k < 0 || h + k > 1) continue
            const g = 1 - h - k
            const delta = depth[a] * g + depth[b] * h + depth[d] * k - rayDepth[i]
            const distance = det > 0 ? delta : -delta
            if (distance <= 1e-5 || distance >= limit[i]) continue
            limit[i] = distance
            hits[offset + i] = g > h && g > k ? a : h > k ? b : d
          }
        }
      }
    }
    // Uniform directions require an explicit cosine weight. Reversing a
    // direction negates only the linear term of its order-two projection.
    const xx = 0.625 * (3 * x * x - 1),
      yy = 0.625 * (3 * y * y - 1),
      xy = 1.875 * x * y,
      xz = 1.875 * x * z,
      yz = 1.875 * y * z
    for (let i = 0, p = 0; i < count; i++, p += fields) {
      const cosine = weights[offset + i]
      const w = Math.abs(cosine)
      total[i] += w
      if (hits[offset + i] !== -1) continue
      light[p] += w
      light[p + 1] += cosine * x * 0.75
      light[p + 2] += cosine * y * 0.75
      light[p + 3] += cosine * z * 0.75
      light[p + 4] += w * 0.25
      light[p + 5] += w * xx
      light[p + 6] += w * yy
      light[p + 7] += w * xy
      light[p + 8] += w * xz
      light[p + 9] += w * yz
    }
    completed++
  }
  for (let i = 0; i < count; i++) {
    const inv = total[i] > 0 ? 1 / total[i] : 0
    for (let k = 0; k < fields; k++) light[i * fields + k] *= inv
    if (!inv) light[i * fields] = 1
    total[i] = inv * reflectance
  }

  // Gather twice with the same nearest-hit paths. Keep AO separate and
  // reuse the direct moments' storage for the sum of both reflections.
  const once = new Float32Array(light.length)
  function reflect(source: Float32Array, result: Float32Array) {
    for (let s = 0; s < completed; s++) {
      const offset = s * count
      for (let i = 0; i < count; i++) {
        const hit = hits[offset + i]
        if (hit < 0) continue
        const w = Math.abs(weights[offset + i]) * total[i]
        for (let k = 1; k < fields; k++) result[i * fields + k] += source[hit * fields + k] * w
      }
    }
  }
  reflect(light, once)
  for (let i = 0; i < count; i++) once[i * fields] = light[i * fields]
  light.set(once)
  reflect(once, light)
  smooth(light, once, index, normal, total)
  return pack(light, count)
}

// Same directed one-ring filter and five passes as scripts/pack-museum.mjs.
// Retain more local contrast in AO than in the low-frequency bounce field.
function smooth(
  light: Float32Array,
  sum: Float32Array,
  index: Uint32Array,
  normal: Float32Array,
  total: Float32Array,
) {
  const weights = new Float32Array(index.length)
  total.fill(0)
  for (let i = 0; i < index.length; i++) {
    const a = index[i],
      b = index[i % 3 === 2 ? i - 2 : i + 1]
    const dot =
      normal[3 * a] * normal[3 * b] +
      normal[3 * a + 1] * normal[3 * b + 1] +
      normal[3 * a + 2] * normal[3 * b + 2]
    const w = 1 / (1 + Math.max(0, 1 - dot) * 9)
    weights[i] = w
    total[a] += w
  }
  for (let pass = 0; pass < 5; pass++) {
    sum.fill(0)
    for (let i = 0; i < index.length; i++) {
      const a = index[i],
        b = index[i % 3 === 2 ? i - 2 : i + 1]
      const w = weights[i] / total[a]
      for (let k = 0; k < fields; k++) sum[a * fields + k] += light[b * fields + k] * w
    }
    for (let i = 0; i < total.length; i++) {
      if (!total[i]) continue
      for (let k = 0; k < fields; k++) {
        const p = i * fields + k
        light[p] += (k === 0 ? 0.27 : 0.66) * (sum[p] - light[p])
      }
    }
  }
}

const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)))
const signed = (x: number, range: number) =>
  byte(128 + 127 * Math.sign(x) * Math.sqrt(Math.abs(x) / range))

function pack(light: Float32Array, count: number) {
  const ao = new Uint8Array(count)
  const bounce = new Uint8Array(count * 4)
  const tensor = new Uint8Array(count * 4)
  const axial = new Uint8Array(count)
  for (let i = 0, p = 0; i < count; i++, p += fields) {
    ao[i] = byte(light[p] * 255)
    for (let k = 0; k < 3; k++) bounce[i * 4 + k] = signed(light[p + k + 1], 0.255)
    bounce[i * 4 + 3] = byte(255 * Math.sqrt(Math.max(0, light[p + 4]) / 0.155))
    axial[i] = signed(light[p + 5], 0.18)
    for (let k = 0; k < 4; k++) tensor[i * 4 + k] = signed(light[p + k + 6], 0.16)
  }
  return { ao, bounce, tensor, axial }
}

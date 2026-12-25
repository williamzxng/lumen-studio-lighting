import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { baseHeight, plinthRadius } from '../src/lighting.ts'
import { pedestalGeometry } from '../src/scene/pedestal.ts'

for (const view of ['studio', 'monitor'] as const) {
  test(`The ${view} pedestal is closed and has outward-facing bevels`, () => {
    const g = pedestalGeometry(view)
    const p = g.getAttribute('position')
    const normal = g.getAttribute('normal')
    const index = g.index!
    const edges = new Set<number>()
    const a = new T.Vector3(),
      b = a.clone(),
      c = a.clone(),
      n = a.clone()
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      a.fromBufferAttribute(p, tri[0])
      b.fromBufferAttribute(p, tri[1])
      c.fromBufferAttribute(p, tri[2])
      const face = b.sub(a).cross(c.sub(a)).normalize()
      for (let j = 0; j < 3; j++) {
        const v = tri[j],
          next = tri[(j + 1) % 3]
        n.fromBufferAttribute(normal, v)
        assert.ok(Math.abs(n.length() - 1) < 1e-5 && face.dot(n) > 0.5)
        // An edge shared by two faces must occur once in each direction.
        if (!edges.delete(next * p.count + v)) {
          assert.ok(!edges.has(v * p.count + next))
          edges.add(v * p.count + next)
        }
      }
    }
    assert.equal(edges.size, 0)
    assert.ok(index.count / 3 < (view === 'studio' ? 26000 : 8000))
  })

  test(`The ${view} pedestal keeps a flat, centred seat and stopped flutes`, () => {
    const mesh = new T.Mesh(pedestalGeometry(view), new T.MeshBasicMaterial())
    const ray = new T.Raycaster()
    const origin = new T.Vector3(),
      down = new T.Vector3(0, -1, 0),
      radial = new T.Vector3()
    const radii = (height: number) => {
      const samples = []
      for (let i = 0; i < 32; i++) {
        const a = (Math.PI * i) / 16
        radial.set(Math.sin(a), 0, Math.cos(a))
        origin.copy(radial).setY(height)
        ray.set(origin, radial.negate())
        samples.push(1 - ray.intersectObject(mesh)[0].distance)
      }
      return [Math.min(...samples), Math.max(...samples)]
    }
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI * i) / 8
      origin.set(0.15 * Math.cos(a), baseHeight + 0.1, 0.15 * Math.sin(a))
      ray.set(origin, down)
      const [top] = ray.intersectObject(mesh)
      assert.ok(Math.abs(top.point.y - baseHeight) < 1e-6 && top.face!.normal.y > 0.9999)
    }
    const [low, land] = radii(0.21)
    const [high, upperLand] = radii(0.81)
    assert.ok(land - low > 0.006 && upperLand - high > 0.006 && high < low)
    for (const y of [0.028, 1.01]) {
      const [inner, outer] = radii(y)
      assert.ok(outer - inner < 0.0001 && Math.abs(outer - plinthRadius) < 0.0001)
    }
    mesh.geometry.dispose()
    mesh.material.dispose()
  })
}

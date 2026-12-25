import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Point = [number, number, number]
export const vertical = new T.Vector3(0, 1, 0)

function surface(
  hex: number,
  roughness: number,
  metal: number,
  emission = 0,
  fibre?: 'cloth' | 'carbon',
) {
  return { colour: new T.Color(hex), roughness, metal, emission, fibre }
}
export type Finish = Omit<ReturnType<typeof surface>, 'fibre'> & { fibre?: 'cloth' | 'carbon' }

// Distinct finishes share one shader. Dark woven nylon, powder-coated
// aluminium and rubber need to read differently against the charcoal floor.
export const finishes = {
  fabric: surface(0x35363b, 0.73, 0.01, 0, 'cloth'),
  fabricEdge: surface(0x2c2e33, 0.72, 0.02, 0, 'cloth'),
  binding: surface(0x1e2025, 0.62, 0.03, 0, 'cloth'),
  piping: surface(0x555861, 0.57, 0.06),
  silver: surface(0xbec4cf, 0.5, 0.43),
  black: surface(0x1a1b1f, 0.43, 0.38),
  rubber: surface(0x151619, 0.79, 0.01),
  carbon: surface(0x313236, 0.39, 0.28, 0, 'carbon'),
  graphite: surface(0x383a3f, 0.43, 0.47),
  satin: surface(0x53565e, 0.37, 0.56),
  metal: surface(0x999fa6, 0.32, 0.8),
  chrome: surface(0xced0d3, 0.25, 0.9),
  brass: surface(0xd29b60, 0.35, 0.65),
  lens: surface(0x182b43, 0.16, 0.35),
  monitor: surface(0x24495b, 0.26, 0.13, 0.54),
  lamp: surface(0x9ad9ff, 0.25, 0.22, 0.69),
  red: surface(0xe3543c, 0.38, 0.12, 0.28),
} as const

function gearMaterial() {
  const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide })
  // Carry finish and weave in the same draw as the other rigid parts.
  // Local coordinates keep the pattern attached when a lamp moves.
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec4 finish; varying vec4 vFinish; varying vec3 partPoint;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvFinish = finish; partPoint=position;',
      )
    shader.fragmentShader =
      'varying vec4 vFinish; varying vec3 partPoint;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          float roughnessFactor = vFinish.x;
          float pixel = max(length(dFdx(partPoint)),length(dFdy(partPoint)));
          // Keep the average finish as the threads become smaller than a pixel.
          float detail = 1. - smoothstep(.00065,.0025,pixel);
          if (detail > .001 && vFinish.z == 0.) {
            vec3 q = fract(floor(partPoint*862.) * vec3(.1031,.1030,.0973));
            q += dot(q,q.yzx+33.33);
            float grain = (fract((q.x+q.y)*q.z)-.5)*detail;
            roughnessFactor += .064*grain;
            diffuseColor.rgb *= 1.+.108*grain;
          }
          if (vFinish.w > .1) {
            bool carbon = vFinish.w > .75;
            float resolved = 1.-smoothstep(.001,.0037,pixel);
            vec2 thread = vec2(partPoint.x+partPoint.z,partPoint.y)*(carbon?930.:670.);
            float twill = sin(thread.x+thread.y)*sin(thread.x-thread.y);
            diffuseColor.rgb *= 1.+resolved*twill*(carbon?.32:.12);
            roughnessFactor += resolved*twill*(carbon?.054:.036);
          }
        `,
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
        .replace(
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += vFinish.z * diffuseColor.rgb;',
        )
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `
          #include <lights_fragment_end>
          // The work lights are point and directional sources. Soften their
          // pin highlights on powder coat, retaining the broad panel reflections.
          vec3 pin = reflectedLight.directSpecular;
          float peak = max(pin.x,max(pin.y,pin.z));
          float finishValue = max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
          float rolloff = .295 + 1.36*smoothstep(.028,.32,finishValue);
          reflectedLight.directSpecular *= rolloff / (rolloff + peak);
          `,
        )
  }
  return m
}

// Assemble rigid parts once. Each assembled mesh costs a single draw,
// whether it contains a single clamp or the full camera and lens assembly.
export class Parts {
  private shapes: T.BufferGeometry[] = []

  // Cache one CPU template per hardware design, never per position or
  // lamp setting. Clones own their WebGL buffers and can be freed separately.
  static template<K = void>(assemble: (design: K) => Parts) {
    const cache = new Map<K, T.BufferGeometry>()
    return (design: K) => {
      let shape = cache.get(design)
      if (!shape) {
        shape = assemble(design).geometry()
        cache.set(design, shape)
      }
      const instance = new Parts()
      instance.shapes.push(shape.clone())
      return instance
    }
  }

  add(g: T.BufferGeometry, finish: Finish, pos?: Point) {
    g.deleteAttribute('uv')
    if (!g.hasAttribute('normal')) g.computeVertexNormals()
    if (pos) g.translate(...pos)
    const count = g.getAttribute('position').count
    if (!g.index) {
      const indices = new Uint16Array(count)
      for (let i = 0; i < count; i++) indices[i] = i
      g.setIndex(new T.BufferAttribute(indices, 1))
    }
    const col = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const properties = new T.BufferAttribute(new Uint8Array(count * 4), 4, true)
    const { colour, roughness, metal, emission } = finish
    const fibre = finish.fibre === 'carbon' ? 1 : finish.fibre === 'cloth' ? 0.5 : 0
    for (let i = 0; i < count; i++) {
      col.setXYZ(i, colour.r, colour.g, colour.b)
      properties.setXYZW(i, roughness, metal, emission, fibre)
    }
    g.setAttribute('color', col)
    g.setAttribute('finish', properties)
    this.shapes.push(g)
    return g
  }

  box(p: Point, size: Point, c: Finish, radius = 0) {
    return this.add(
      radius ? new RoundedBoxGeometry(...size, 1, radius) : new T.BoxGeometry(...size),
      c,
      p,
    )
  }

  rod(a: Point, b: Point, r: number, c: Finish, sides = 10, open = false) {
    const from = new T.Vector3(...a)
    const axis = new T.Vector3(...b).sub(from)
    const g = new T.CylinderGeometry(r, r, axis.length(), sides, 1, open)
    const centre = from.addScaledVector(axis, 0.5)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(vertical, axis.normalize()))
    return this.add(g, c, centre.toArray())
  }

  barrel(z: number, d: number, r: number, c: Finish, sides = 24) {
    return this.add(new T.CylinderGeometry(r, r, d, sides).rotateX(Math.PI / 2), c, [0, 0, z])
  }

  // A revolved flange or bevel with a hollow centre. Each pair is [radius, z].
  flange(profile: [number, number][], c: Finish, sides = 24) {
    const points = profile.map(([r, z]) => new T.Vector2(r, z))
    return this.add(new T.LatheGeometry(points, sides).rotateX(Math.PI / 2), c)
  }

  cable(points: Point[], r = 0.006, segments = 18) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    return this.add(new T.TubeGeometry(path, segments, r, 6), finishes.rubber)
  }

  // Return the combined mesh data and release the individual shapes.
  geometry() {
    // A few parts carry printed faces. Unprinted parts in the same draw
    // sample the blank white corner, so their vertex colours pass through.
    if (this.shapes.some((g) => g.hasAttribute('uv'))) {
      for (const shape of this.shapes) {
        if (!shape.hasAttribute('uv')) {
          const n = shape.getAttribute('position').count
          shape.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2))
        }
      }
    }
    const g = this.shapes.length === 1 ? this.shapes[0] : mergeGeometries(this.shapes)!
    this.shapes = []
    // Enable the inexpensive local box test in Mesh.raycast before
    // testing thousands of tiny component triangles on pointer hover.
    if (!g.boundingBox) g.computeBoundingBox()
    return g
  }

  repeat(parent: T.Object3D, name: string, count: number) {
    const m = new T.InstancedMesh(this.geometry(), gearMaterial(), count)
    m.name = name
    m.castShadow = m.receiveShadow = true
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    // The owning fixture releases geometry when it leaves the set.
    // Release the per-instance GPU buffers in the same operation.
    m.geometry.addEventListener('dispose', () => m.dispose())
    parent.add(m)
    return m
  }

  build(parent: T.Object3D, name: string) {
    const m = new T.Mesh(this.geometry(), gearMaterial())
    m.name = name
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    return m
  }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { convertFbx } from '../src/scene/importFbx.ts'
import { prepareConverted } from '../src/scene/clay.ts'

const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
)

// A minimal ASCII FBX exercises the actual loader, including its image handler.
function triangle(path: string, creator = 'Test') {
  const scene = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXVersion: 7400
	Creator: "${creator}"
}
Objects:  {
	Geometry: 1, "Geometry::Triangle", "Mesh" {
		Vertices: *9 {
			a: 0,0,0,1,0,0,0,1,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
		LayerElementUV: 0 {
			MappingInformationType: "ByPolygonVertex"
			ReferenceInformationType: "Direct"
			UV: *6 {
				a: 0,0,1,0,0,1
			}
		}
	}
	Model: 2, "Model::Triangle", "Mesh" {
		Version: 232
	}
	Material: 3, "Material::Paint", "" {
		ShadingModel: "phong"
		Properties70:  {
			P: "DiffuseColor", "Color", "", "A",0.4,0.1,0.8
			P: "Shininess", "Number", "", "A",16
			P: "ReflectionFactor", "Number", "", "A",0.2
		}
	}
	Texture: 4, "Texture::Paint", "" {
		FileName: "${path}"
		RelativeFilename: "${path}"
	}
	Video: 5, "Video::Paint", "Clip" {
		Filename: "${path}"
		RelativeFilename: "${path}"
	}
}
Connections:  {
	C: "OO",1,2
	C: "OO",2,0
	C: "OO",3,2
	C: "OO",5,4
	C: "OP",4,3,"DiffuseColor"
}
`
  return { name: 'triangle.fbx', data: new TextEncoder().encode(scene).buffer }
}

test('FBX resolves a local map by basename and flips the texture once', async () => {
  const { doc, data, missing } = await convertFbx(triangle('C:\\maps\\Paint.png'), [
    { name: 'paint.PNG', data: png.buffer },
  ])
  assert.deepEqual(missing, [])
  const map = doc.materials![0].pbrMetallicRoughness!.baseColorTexture!
  assert.deepEqual(map.extensions?.KHR_texture_transform, { scale: [1, -1], offset: [0, 1] })
  const model = await prepareConverted(doc, data)
  const start = doc.bufferViews[doc.images![0].bufferView].byteOffset!
  assert.deepEqual(model.surface!.binary.slice(start, start + png.length), png)
  assert.deepEqual([...model.surface!.uv], [0, 0, 1, 0, 0, 1])
})

test('FBX keeps Blender material factors and reports missing textures without fetching them', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'))
  const file = triangle('https://example.invalid/Paint.png', 'Blender (stable FBX IO)')
  const { doc, missing } = await convertFbx(file, [])
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(missing, ['Paint.png'])
  const pbr = doc.materials![0].pbrMetallicRoughness!
  assert.equal(pbr.baseColorTexture, undefined)
  for (const [i, v] of [0.4, 0.1, 0.8, 1].entries())
    assert(Math.abs(pbr.baseColorFactor![i] - v) < 0.001)
  assert.equal(pbr.roughnessFactor, 0.6)
  assert.equal(pbr.metallicFactor, 0.2)
})

test('a failed FBX parse restores the worker environment', async () => {
  const create = URL.createObjectURL
  const before = globalThis.window
  await assert.rejects(convertFbx({ name: 'bad.fbx', data: new ArrayBuffer(24) }, []))
  assert.equal(URL.createObjectURL, create)
  assert.equal(globalThis.window, before)
})

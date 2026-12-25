"""Enhance the local relief of the plaster cast before baking. Blender Python."""
import numpy as np
import bpy


def refine(bust):
    mesh = bust.data
    count = len(mesh.vertices)

    def read(prop):
        values = np.empty(count * 3, np.float32)
        mesh.vertices.foreach_get(prop, values)
        return values.reshape(count, 3).astype(np.float64)

    verts, normals = read("co"), read("normal")
    edges = np.empty(len(mesh.edges) * 2, np.int32)
    mesh.edges.foreach_get("vertices", edges)
    src, dst = edges, edges.reshape(-1, 2)[:, ::-1].ravel()

    # Area-independent graph diffusion. Inverse length weights stop sparse
    # triangles on the flat neck cut from distorting neighbouring fine detail.
    length = np.linalg.norm(verts[dst] - verts[src], axis=1)
    weights = 1.0 / np.maximum(length, 0.0004)
    weights /= np.maximum(np.bincount(src, weights, minlength=count)[src], 1e-6)

    def smooth(points, steps):
        for i in range(steps):
            neighbours = np.column_stack([
                np.bincount(src, weights * points[dst, axis], minlength=count)
                for axis in range(3)
            ])
            points = points * 0.4 + neighbours * 0.6
        return points

    fine = smooth(verts, 2)
    broad = smooth(fine, 20)
    # Enhance only the band between these scales. Limit displacement to
    # 1.1 mm at the working scale and attenuate changes on the flat base.
    band = ((fine - broad) * normals).sum(axis=1)
    delta = 0.00225 * np.tanh(band * 235)
    delta *= np.clip((verts[:, 2] - 0.03) / 0.42, 0.0, 1.0)
    coords = verts + normals * delta[:, None]
    mesh.vertices.foreach_set("co", coords.astype(np.float32).ravel())
    mesh.update()
    # Smooth silhouettes without erasing the creases. Retain the most
    # curved regions when reducing the subdivided mesh for the GPU.
    mod = bust.modifiers.new(name="Refine", type="SUBSURF")
    mod.levels = 1
    mod.subdivision_type = 'CATMULL_CLARK'
    bpy.ops.object.modifier_apply(modifier=mod.name)
    mod = bust.modifiers.new(name="Adaptive triangulation", type="DECIMATE")
    mod.ratio = 1/3
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth()
    print('Enhanced mesh', len(bust.data.polygons), bust.dimensions)

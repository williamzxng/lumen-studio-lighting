"""Build the close-up surface from the baked cast. Run in Blender after prepare-scan."""
import bpy
import numpy as np
import os
import sys

folder = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(folder,'david.glb'))
bust = bpy.context.selected_objects[0]
bpy.context.view_layer.objects.active = bust
mesh = bust.data
count = len(mesh.vertices)

def vertices(key):
    data = np.empty(count*3, np.float32)
    mesh.vertices.foreach_get(key, data)
    return data.reshape(-1,3).astype(np.float64)

p = vertices('co')
normals = vertices('normal')
edge = np.empty(len(mesh.edges)*2, np.int32)
mesh.edges.foreach_get('vertices',edge)
src, dst = edge, edge.reshape(-1,2)[:,::-1].ravel()
w = 1/np.maximum(.0005,np.linalg.norm(p[src]-p[dst],axis=1))
w /= np.maximum(1.e-8,np.bincount(src, w, minlength=count)[src])
def diffuse(field, iterations):
    for _ in range(iterations):
        mean = np.column_stack([np.bincount(src,w*field[dst,axis],minlength=count) for axis in range(3)])
        field = .33*field + .67*mean
    return field

# Two signed scales of curvature from the actual cast. Suppress isolated
# scanner spikes before boosting ridges and carving back the hollows.
near = diffuse(p,2)
mid = diffuse(near,7)
far = diffuse(mid,46)
def relief(a,b,scale):
    return np.tanh(np.sum((a-b)*normals,axis=1)*scale)

fine = relief(near,mid,950)
broad = relief(mid,far,210)
up = np.argmax(np.ptp(p,axis=0))
fade = np.clip((p[:,up]-p[:,up].min()-.04)/.45,0,1)
# At 0.49 metres per unit keep the displacement below 0.55 mm. The
# original 600k surface remains the proxy for ray intersections.
p += normals*(fade*(.00050*fine+.00060*broad))[:,None]
mesh.vertices.foreach_set("co",p.astype(np.float32).ravel())
mesh.update()
ao = mesh.color_attributes.active_color
print('Surface', count,ao.domain,ao.data_type,len(ao.data),up)
data = np.empty((count,4),np.float32)
if ao.domain == 'CORNER':
    # Reimported glTF may store a copy of each vertex colour per loop.
    loops = np.empty(len(mesh.loops),np.int32)
    mesh.loops.foreach_get('vertex_index',loops)
    corner = np.empty((len(loops),4),np.float32)
    ao.data.foreach_get('color',corner.ravel())
    data[loops] = corner
    mesh.color_attributes.remove(ao)
    ao = mesh.color_attributes.new(name='Surface',type='BYTE_COLOR',domain='POINT')
    mesh.color_attributes.active_color = ao
else:
    ao.data.foreach_get('color',data.ravel())
# Retain vertex occlusion in red. Store signed relief in green and blue.
data[:,1] = .5+.5*fine*fade
data[:,2] = .5+.5*broad*fade
ao.data.foreach_set('color',data.ravel())
mod=bust.modifiers.new(name="Close-up surface",type="SUBSURF")
mod.levels=1
bpy.ops.object.modifier_apply(modifier=mod.name)
mod=bust.modifiers.new(name="Preserve contours",type="DECIMATE")
mod.ratio=0.5
mod.use_collapse_triangulate=True
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.shade_smooth()
print('Close-up triangles',len(bust.data.polygons))
bpy.ops.export_scene.gltf(filepath=os.path.join(folder,'david-hd.glb'),
     export_materials='NONE',export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True,
     export_texcoords=False,export_normals=True)

"""Bake ambient visibility for the live preview. Run in Blender (see README)."""
import bpy, sys, os

source, folder = sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(source))
bust=bpy.context.selected_objects[0]
bpy.context.view_layer.objects.active=bust
bpy.ops.object.shade_smooth()
sys.path.insert(0, os.path.dirname(__file__))
from detail import refine
refine(bust)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=96
bust.data.materials.clear()
m=bpy.data.materials.new("David")
m.use_nodes=True
bust.data.materials.append(m)
ao=bust.data.color_attributes.new(name="Occlusion",type="BYTE_COLOR",domain="POINT")
bust.data.color_attributes.active_color=ao
scene.render.bake.target='VERTEX_COLORS'
bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
print('AO',len(ao.data),list(ao.data[11010].color))
for size in ['david','stand-in']:
    if size=='stand-in':
        mod=bust.modifiers.new(name='Studio',type='DECIMATE')
        mod.ratio=64800 / len(bust.data.polygons)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.shade_smooth()
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(os.path.join(folder,size+'.glb')),
         export_materials='NONE',export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True,
         export_texcoords=False,export_normals=True)

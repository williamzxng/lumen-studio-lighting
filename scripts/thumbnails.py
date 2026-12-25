"""Render the preset library in Cycles from the same fixture data as the browser."""
import bpy as b, math, os, sys, json
from mathutils import Vector
from math import radians,sin,cos,pi
path, data, dest, *modes = sys.argv[sys.argv.index('--')+1:]
presets = json.load(open(data))
reference = 'reference' in modes
if reference:
    presets = [p for p in presets if p['id'] in ('three', 'low', 'aqua')]
os.makedirs(dest, exist_ok=True)
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=os.path.abspath(path))
subject=b.context.selected_objects[0]
subject.rotation_mode='XYZ'
subject.scale=(.49,)*3

s=b.context.scene
s.render.engine='CYCLES'
s.cycles.max_bounces=4
s.cycles.use_denoising=True
s.cycles.samples=96 if reference else 24
s.render.resolution_percentage=100
s.render.resolution_x=1024 if reference else 340
s.render.resolution_y=1024 if reference else 300
s.render.image_settings.file_format='JPEG'
s.render.image_settings.quality=94
s.world=b.data.worlds.new('World')
s.world.use_nodes=True
room = s.world.node_tree.nodes.get('Background')
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.view_settings.exposure=0.55

def aim(o,pt):
    o.rotation_euler=(Vector(pt)-o.location).to_track_quat('-Z','Y').to_euler()
def rgb(h):
    values = [int(h[x:x+2],16)/255 for x in (1,3,5)]
    return [v/12.92 if v < .04045 else ((v+.055)/1.055)**2.4 for v in values]
def mat(name,col):
    m=b.data.materials.new(name)
    m.use_nodes=True
    m.node_tree.nodes.get("Principled BSDF").inputs['Base Color'].default_value=(*col,1)
    return m
subject.data.materials.clear()
plaster=mat('Plaster',(.68,.655,.62))
subject.data.materials.append(plaster)
nt=plaster.node_tree
bsdf=nt.nodes.get("Principled BSDF")
bsdf.inputs['Roughness'].default_value=.56
noise=nt.nodes.new('ShaderNodeTexNoise')
noise.inputs['Scale'].default_value=245
noise.inputs['Detail'].default_value=2
tex=nt.nodes.new('ShaderNodeTexCoord')
nt.links.new(tex.outputs['Object'],noise.inputs['Vector'])
bump=nt.nodes.new('ShaderNodeBump')
bump.inputs['Strength'].default_value=.2
bump.inputs['Distance'].default_value=.0016
nt.links.new(noise.outputs['Fac'],bump.inputs['Height'])
nt.links.new(bump.outputs['Normal'],bsdf.inputs['Normal'])
b.ops.mesh.primitive_cylinder_add(vertices=112,radius=presets[0]['plinthRadius'],depth=1.04,location=(0,0,.52))
b.context.object.data.materials.append(mat('Plinth',rgb('#65666a')))
for p in subject.data.polygons:p.use_smooth=True
yz=[(-6,0),(1.85,0)]+[(1.85+.7*sin(pi*i/64),.7-.7*cos(pi*i/64)) for i in range(1,33)]+[(2.55,5)]
v=[(x,y,z) for y,z in yz for x in (-6,6)]
mesh=b.data.meshes.new('cove')
mesh.from_pydata(v,[],[(i,i+1,i+3,i+2) for i in range(0,len(v)-2,2)])
cyc=b.data.objects.new('cyclorama',mesh)
s.collection.objects.link(cyc)
sweep=mat('Sweep',(.2,.2,.2))
mesh.materials.append(sweep)
for p in mesh.polygons:p.use_smooth=True
axis=presets[0]["axis"]
b.ops.object.camera_add(location=(axis,-2.12,1.46))
cam=s.camera=b.context.object
cam.data.lens=111
if reference:
    cam.location=(axis,-2.12,1.455)
    cam.data.sensor_fit='VERTICAL'
    cam.data.lens=cam.data.sensor_height/(2*math.tan(radians(21.9)/2))
def zup(v):return (v[0],-v[2],v[1])
for preset in presets:
    room.inputs['Color'].default_value = (*preset['ambient'], 1.)
    subject.rotation_euler[2]=radians(preset['turn'])
    x,y,z=preset['focus']
    subject.location=(x,-z,1.04)
    aim(cam,(x,-z,y if reference else 1.442))
    sweep.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*rgb(preset['sweep']),1)
    for l in [o for o in s.objects if o.type=='LIGHT']:b.data.objects.remove(l,do_unlink=True)
    for l in preset['lights']:
        spot=l['type']=='Fresnel'
        b.ops.object.light_add(type='SPOT' if spot else 'AREA',location=zup(l['at']))
        o=b.context.object
        aim(o,zup(l['to']))
        o.data.color=rgb(l['color'])
        o.data.energy=l['power']*((1.95 if l["aim"]=="Backdrop" else .82) if spot else .014*pi*pi)
        if spot:
            o.data.spot_size=radians(l['beam'])
            o.data.spot_blend=.92
            o.data.shadow_soft_size=l['size'][0]/2
        else:
            o.data.shape='DISK' if l['type']=='Octabox' else 'RECTANGLE'
            o.data.size=l['size'][0]
            if o.data.shape=='RECTANGLE': o.data.size_y=l['size'][1]
    s.render.filepath=os.path.abspath(os.path.join(dest,preset['id']+'.jpg'))
    b.ops.render.render(write_still=True)

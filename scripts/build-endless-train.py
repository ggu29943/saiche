"""Generate original low-poly conventional and high-speed railway meshes using Blender.
Run: blender --background --factory-startup --python scripts/build-endless-train.py
The GLBs use metre units, +Z forward, +Y up in Three.js.
"""
import bpy
import math
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'scenery'
OUT.mkdir(parents=True, exist_ok=True)

def reset():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

def mat(name, color, metal=0, rough=.65, emission=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bp = m.node_tree.nodes.get('Principled BSDF')
    bp.inputs['Base Color'].default_value = (*color, 1)
    bp.inputs['Metallic'].default_value = metal
    bp.inputs['Roughness'].default_value = rough
    if emission:
        key = 'Emission Color' if 'Emission Color' in bp.inputs else 'Emission'
        bp.inputs[key].default_value=(*color,1)
        bp.inputs['Emission Strength'].default_value=emission
    return m

def finish(o, material, name):
    o.name=name
    o.data.materials.append(material)
    return o

def cube(name, pos, size, material, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o=finish(bpy.context.object,material,name)
    o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        mod=o.modifiers.new('Edge chamfer','BEVEL')
        mod.width=bevel;mod.segments=1
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return o

def cyl(name,pos,radius,width,material,rotation=(0,math.pi/2,0), vertices=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=width,location=pos,rotation=rotation)
    return finish(bpy.context.object,material,name)

def loft(name, sections, material):
    # Blender X transverse, Y longitudinal (negative Y is forward), Z height.
    points=[]; faces=[]
    for y,width,z0,z1 in sections:
        w=width/2
        points.extend([(-w+.20,y,z0), (w-.20,y,z0), (w,y,z0+.20),
                       (w,y,z1-.36), (w-.35,y,z1),(-w+.35,y,z1),
                       (-w,y,z1-.36),(-w,y,z0+.20)])
    # outward winding; sections are in ascending Y.
    faces.append(tuple(range(8)))
    for i in range(len(sections)-1):
        for j in range(8):
            a=8*i+j; b=8*i+(j+1)%8
            faces.append((a,a+8,b+8,b))
    faces.append(tuple(reversed(range(8*(len(sections)-1),8*len(sections)))))
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(points,[],faces);mesh.update()
    o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);o.data.materials.append(material)
    # Normalize outward normals regardless of section winding.
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=o;o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False); return o

def wheels(length, dark, steel):
    for y in [-length*.32,length*.32]:
        cube('bogie',(0,y,.63),(2.5,3.4,.46),dark,.06)
        for axle in [y-1.05,y+1.05]:
            cyl('axle',(0,axle,.50),.10,1.9,steel)
            for x in [-.76,.76]:
                cyl('wheel',(x,axle,.50),.50,.28,dark)
                cyl('wheel-hub',(x+(.15 if x>0 else -.15),axle,.50),.25,.045,steel)

def model(is_engine):
    reset()
    dark=mat('Undercarriage',(.055,.065,.073),.3)
    steel=mat('Steel wheels',(.23,.26,.29),.75,.4)
    paint=mat('Rail blue',(.055,.23,.33)) if is_engine else mat('Coach cream',(.65,.69,.63))
    roof=mat('Roof',(.20,.24,.25),.16)
    glass=mat('Glazing',(.035,.072,.095),.28,.27)
    stripe=mat('Muted ivory stripe',(.83,.78,.61))
    lights=mat('Headlights',(.97,.93,.75),.05,.27,2)
    length=18 if is_engine else 20
    half=length/2
    wheels(length,dark,steel)
    cube('chassis',(0,0,.95),(2.7,length-1,.28),dark,.07)
    if is_engine:
        loft('locomotive body',[(-9,2.75,1.05,3.00),(-7.6,3.1,1.03,3.65),
             (8.5,3.1,1.03,3.65),(9,2.93,1.03,3.45)],paint)
        cube('roof equipment',(0,1.1,3.77),(2.3,9.8,.28),roof,.10)
        # Frontal dark glazing follows the bevelled nose, plus side cab windows.
        for x in [-.64,.64]:
            o=cube('front glazing',(x,-8.88,2.73),(1.10,.12,.62),glass,.065)
            o.rotation_euler[0]=-.14
            cube('headlight',(x,-9.02,1.53),(.50,.10,.20),lights,.04)
        for side in [-1,1]:
            x=side*1.557
            cube('cab side glass',(x,-6.4,2.86),(.04,1.7,.70),glass,.06)
            for y in [-2.7,-.1,2.5,5.1]:
                cube('vent',(x,y,2.72),(.045,1.65,.53),roof,.035)
            cube('side stripe',(x,0,1.63),(.035,15.6,.32),stripe)
    else:
        loft('passenger car',[(-10,2.85,1.05,3.47),(-9.5,3.04,1.05,3.72),(9.5,3.04,1.05,3.72),(10,2.85,1.05,3.47)],paint)
        for side in [-1,1]:
            x=side*1.527
            cube('window band',(x,0,2.69),(.055,18.9,.90),glass,.045)
            for y in [-8,-6,-4,-2,0,2,4,6,8]:
                cube('window divider',(x+side*.035,y,2.69),(.025,.12,.9),paint)
            cube('belt stripe',(x,0,1.90),(.04,19.0,.19),stripe)
            for y in [-9,9]:
                cube('door',(x+side*.04,y,2.11),(.035,.80,2.02),roof,.03)
        cube('roof HVAC',(0,0,3.8),(1.9,5.3,.22),roof,.08)
    for y in [-half-.22,half+.22]:
        cube('coupler',(0,y,1.08),(.72,.48,.36),dark,.08)
    export_model('endless-locomotive.glb' if is_engine else 'endless-coach.glb')

def export_model(filename):
    # Combine by material for a small fixed draw-call count per vehicle.
    bpy.ops.object.select_all(action='DESELECT')
    buckets={}
    for obj in list(bpy.context.scene.objects):
        if obj.type=='MESH':
            buckets.setdefault(obj.data.materials[0].name,[]).append(obj)
    for name,objects in buckets.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objects:o.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        if len(objects)>1:bpy.ops.object.join()
        o=bpy.context.object;o.name=name
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=str(OUT/filename), export_format='GLB', use_selection=True)
    print('EXPORTED',filename,(OUT/filename).stat().st_size)
    assert (OUT/filename).stat().st_size>1000


def high_speed_model(cab):
    reset()
    dark = mat('EMU undercarriage',(.07,.085,.10),.28)
    steel = mat('EMU steel wheels',(.23,.26,.29),.75,.4)
    paint = mat('EMU pearl white',(.82,.85,.86),.18,.44)
    blue = mat('EMU blue belt',(.025,.18,.48),.30,.48)
    glass = mat('EMU dark windows',(.022,.047,.07),.28,.22)
    roof = mat('EMU roof equipment',(.23,.27,.30),.18,.55)
    lights = mat('EMU lamps',(.94,.98,1.),.05,.3,1.7)
    length=25
    wheels(length,dark,steel)
    if cab:
        # A long, multi-section aerodynamic nose, not the box locomotive.
        loft('streamlined power car',[
            (-12.5,.82,1.05,1.64),(-11.7,1.45,1.05,1.92),
            (-10.4,2.2,1.04,2.40),(-9.1,2.74,1.03,3.04),
            (-7.65,3.02,1.02,3.52),(-5.8,3.15,1.02,3.78),
            (12.15,3.15,1.02,3.78),(12.5,3.0,1.02,3.62)],paint)
        # Follow the actual nose loft's central roof slope with dark glazing.
        mesh=bpy.data.meshes.new('Sloping windscreen')
        mesh.from_pydata([(-.61,-9.8,2.724),(.61,-9.8,2.724),
                          (-.80,-9.1,3.075),(.80,-9.1,3.075),
                          (-.90,-7.72,3.531),(.90,-7.72,3.531)],[],[(0,1,3,2),(2,3,5,4)])
        mesh.update()
        o=bpy.data.objects.new('Sloping windscreen',mesh)
        bpy.context.collection.objects.link(o)
        o.data.materials.append(glass)
        for x in [-.22,.22]:
            cube('nose headlight',(x,-12.51,1.34),(.24,.10,.14),lights,.03)
        # Transparent dark cab side windows and passenger compartment.
        for side in [-1,1]:
            x=side*1.58
            cube('cab side glass',(x,-5.2,2.77),(.06,1.22,.60),glass,.04)
            for y in [-2.5,-.5,1.5,3.5,5.5,7.5,9.5]:
                cube('passenger window',(x,y,2.65),(.045,1.57,.66),glass,.035)
            cube('side belt',(x,2.9,1.86),(.043,17.8,.23),blue)
            cube('cab rear door',(x,11.0,2.1),(.055,.82,2.0),roof,.03)
        cube('power-car underframe',(0,2.25,.95),(2.7,19.5,.26),dark,.07)
    else:
        loft('streamlined passenger car',[
            (-12.5,3.0,1.02,3.62),(-12.1,3.15,1.02,3.78),
            (12.1,3.15,1.02,3.78),(12.5,3.0,1.02,3.62)],paint)
        cube('underframe',(0,0,.95),(2.7,24,.26),dark,.07)
        for side in [-1,1]:
            x=side*1.58
            for y in range(-9,10,2):
                cube('passenger window',(x,y,2.67),(.045,1.55,.66),glass,.035)
            cube('side belt',(x,0,1.86),(.043,24,.23),blue)
            for y in [-11.2,11.2]:
                cube('entry door',(x,y,2.12),(.055,.83,2.05),roof,.04)
        cube('low-profile roof HVAC',(0,0,3.82),(1.9,5.0,.19),roof,.06)
    if not cab:
        cube('coupler',(0,-12.67,1.05),(.70,.38,.31),dark,.06)
    cube('coupler',(0,12.67,1.05),(.70,.38,.31),dark,.06)
    export_model('endless-highspeed-cab.glb' if cab else 'endless-highspeed-coach.glb')

# CI generates missing assets only; ordinary train assets already checked in
# are not re-exported or changed when adding the high-speed service.
missing_only='--missing-only' in sys.argv
for filename,build in [
    ('endless-locomotive.glb',lambda:model(True)),
    ('endless-coach.glb',lambda:model(False)),
    ('endless-highspeed-cab.glb',lambda:high_speed_model(True)),
    ('endless-highspeed-coach.glb',lambda:high_speed_model(False)),
]:
    if not missing_only or not (OUT/filename).is_file() or (OUT/filename).stat().st_size<=1000:
        build()

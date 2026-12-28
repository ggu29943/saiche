"""Generate the two original low-poly railway meshes using Blender.
Run: blender --background --factory-startup --python scripts/build-endless-train.py
The two GLBs use metre units, +Z forward, +Y up in Three.js.
"""
import bpy
import math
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
    filename='endless-locomotive.glb' if is_engine else 'endless-coach.glb'
    bpy.ops.export_scene.gltf(filepath=str(OUT/filename), export_format='GLB', use_selection=True)
    print('EXPORTED',filename,(OUT/filename).stat().st_size)
    assert (OUT/filename).stat().st_size>1000

model(True)
model(False)

"""Blender 4.3 finishing pass for the three APEX LINE production models.

Run via scripts/models/generate.mjs. Set APEX_BLEND_DIR to retain editable Blender scenes.
"""
import os
import sys
import math
from pathlib import Path
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).parent))
from meshwork import Assembly
from optics import face, exhaust, mirrors
from panels import flanks
from running_gear import running_gear
from tail import tail
from surfacing import form_body


def finish_materials():
    # Metallic and roughness are linear. Keep the original paint swatch and
    # alpha coverage. The game can still replace the pigment per player.
    finishes = {
        'paint': (.43, .202), 'glass': (.045, .071), 'headlamp_cover': (.12, .075),
        'satin_graphite': (.38, .31), 'weatherstrip': (.01, .60),
        'satin_aluminium': (.79, .26), 'polished_trim': (.89, .153),
        'tyre_rubber': (0., .77), 'wheel_recess': (.04, .68), 'lamp_housing': (.62, .23),
        'machined_alloy': (.84, .23), 'cast_graphite': (.70, .32),
        'competition_white': (.39,.335), 'rotor_steel': (.81,.365),
        'ruby_lens': (.21,.15), 'wheelhouse_liner': (.0,.87),
        'caliper_oxide': (.42,.28), 'caliper_gold': (.50,.275),
    }
    for mat in bpy.data.materials:
        if mat.name not in finishes:
            continue
        node = next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        node.inputs['Metallic'].default_value, node.inputs['Roughness'].default_value = finishes[mat.name]
        if mat.name=='paint':
            node.inputs['Coat Roughness'].default_value = .068


def bake_occlusion():
    # Local hemisphere visibility only. Do not bake a sun direction, road
    # shadow, or one wheel position into an object that turns and rolls.
    ignore = {'glass', 'light_tail', 'light_head', 'light_brake', 'headlamp_cover',
              'heated_glass_traces'}
    targets, points, faces = [], [], []
    for ob in bpy.data.objects['body'].children:
        if ob.type!='MESH' or ob.active_material.name in ignore:
            continue
        mesh = ob.data
        first = len(points)
        points.extend(v.co.copy() for v in mesh.vertices)
        faces.extend(tuple(i+first for i in poly.vertices) for poly in mesh.polygons)
        targets.append(ob)
    tree = BVHTree.FromPolygons(points,faces)
    # Cosine-weighted, low-discrepancy sample pattern. Attenuate short contacts
    # and filter two rings along the *same* topology so seams stay crisp.
    samples = []
    for i in range(14):
        t = (i+.5)/14
        a = i*math.pi*(3-math.sqrt(5))
        samples.append((math.sqrt(t)*math.cos(a), math.sqrt(t)*math.sin(a), math.sqrt(1-t)))
    for ob in targets:
        mesh = ob.data
        ao = []
        for v in mesh.vertices:
            n = v.normal
            u = n.orthogonal().normalized()
            w = n.cross(u)
            origin = v.co + n*.0017
            covered = 0.
            for dx,dy,dz in samples:
                distance = tree.ray_cast(origin,u*dx + w*dy + n*dz,.235)[3]
                if distance is not None:
                    covered += (1-distance/.235)**2
            ao.append(1.-.68*covered/len(samples))
        adjacent = [[] for x in ao]
        for e in mesh.edges:
            a,b = e.vertices
            adjacent[a].append(b)
            adjacent[b].append(a)
        for _ in range(2):
            ao = [(3*v+sum(ao[k] for k in neighbors))/(3+len(neighbors))
                  for v,neighbors in zip(ao,adjacent)]
        color = mesh.color_attributes.new(name='Contact',type='BYTE_COLOR',domain='POINT')
        color.data.foreach_set('color',[c for v in ao for c in (v,v,v,1.)])
        mesh.color_attributes.active_color = color


def main(car, source, target):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source, merge_vertices=False, import_shading='NORMALS')
    objects = bpy.data.objects
    w = objects['wheel_FL']
    envelope = max(v.co.x for obj in objects['body'].children if 'mirror' not in obj.name
                   for v in obj.data.vertices)
    parts = Assembly()
    flanks(parts, car, -w.location.y, w.location.z, envelope)
    tail(parts, car)
    mirrors(car)
    face(parts, car)
    exhaust(parts, car)
    running_gear(car)
    parts.finish()
    form_body(car)
    finish_materials()
    bake_occlusion()
    bpy.context.view_layer.update()
    for obj in bpy.context.scene.objects:
        if obj.type=='EMPTY':
            obj.empty_display_size = .08
    bpy.ops.export_scene.gltf(filepath=target, export_format='GLB', export_yup=True,
                              export_apply=False, export_animations=False,
                              export_vertex_color='ACTIVE',export_cameras=False)
    if 'APEX_BLEND_DIR' in os.environ:
        output = Path(os.environ['APEX_BLEND_DIR']).resolve()
        output.mkdir(parents=True,exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(output / (car+'.blend')), compress=True)


if __name__=='__main__':
    main(*sys.argv[sys.argv.index('--')+1:])

"""Finish each wheel once; link the same mesh to the other axle on that side."""
import bpy
from math import pi, cos, sin, hypot
from meshwork import Part, game, samples, Vector


def join_shared(owner, finish, extra):
    target = next(o for o in owner.children if o.active_material.name == finish)
    old = target.data
    linked = [ob for ob in bpy.context.scene.objects if ob.data==old]
    if len(linked)>1:
        target.data = old.copy()
    part = extra.object('Mill', target.active_material, owner)
    with bpy.context.temp_override(active_object=target, object=target,
                                   selected_editable_objects=[target, part]):
        bpy.ops.object.join()
    for ob in linked:
        ob.data = target.data
    if not old.users:
        bpy.data.meshes.remove(old)


def running_gear(car):
    ratio = {'hatch':.706,'coupe':.755,'rally':.652}[car]
    for sign in [-1,1]:
        side = 'L' if sign==1 else 'R'
        wheel = bpy.data.objects['wheel_F'+side]
        rubber = next(o for o in wheel.children if o.active_material.name=='tyre_rubber')
        half = max(v.co.x for v in rubber.data.vertices)
        radius = max(v.co.z for v in rubber.data.vertices)
        rim = radius*ratio
        steel, inset, dark = Part(), Part(), Part()

        def point(r,a,x):
            return (x*sign,r*cos(a),r*sin(a))

        # Fluted steel disc: paired swept evacuation slots, the swept-lining
        # witness ring, and the machined chamfer around the centre lock cover.
        for j in range(11):
            start = j*2*pi/11
            inset.sheet([[point(rim*t,start+sign*(.68*(t-.46)+k),half*.399)
                          for t in [.39,.60,.728]] for k in [-.013,.013]], (sign,0,0))
        for target, inner, outer, depth in [
            (inset,.743,.756,.395),(steel,.139,.162,.873),(steel,.917,.932,.931)]:
            target.sheet([[point(r*rim,a,half*depth) for a in samples(36,0,2*pi)[:-1]]
                          for r in [inner,outer]],(sign,0,0),True)
        # Shoulder sipes follow the rounded sidewall and never change the
        # contact diameter. Circumferential channels remain in the base tyre.
        count = 38 if car=='rally' else 26
        for i in range(count):
            for x in [-1,1]:
                a = i*2*pi/count
                inset.sheet([[point(r,a+k+lean,half*u*x) for u,r,lean in [
                    (.658,radius-.0001,0),(.775,radius-.001,.023),
                    (.919,radius-.011,.044),(.987,radius-.026,.062)]]
                    for k in [-.007,.007]], (0,cos(a),sin(a)),soft=False)
        # Engraved centre caps. Stagger the cutters for the three wheel types.
        for i in [-1,0,1]:
            x = sign*half*.882
            steel.sheet([[(x,(h+.33*i)*rim*.12,(z+h*.27)*rim*.12)
                          for z in [-.45,.45]] for h in [-.085,.085]],(sign,0,0))
        # Raised radial mould marks on the sidewall, modelled inside max width.
        for j in range(16):
            a = pi*(.15+j*.032) + (.74 if j>=8 else 0)
            dark.sheet([[point(r,a+k,half*u) for r,u in [
                ((radius+rim)*.5,.967),(radius*.885,.999)]]
                for k in [-.008,.008]], (sign,0,0))
        join_shared(wheel,'machined_alloy',steel)
        join_shared(wheel,'wheel_recess',inset)
        join_shared(wheel,'cast_graphite',dark)

        # Alloy ribs and the bleed screw attach to the upright, never to the
        # rolling wheel. Keep a single painted casting per brake caliper.
        caliper = bpy.data.objects['caliper_F'+side]
        casting = Part()
        for j in range(3):
            a = 1.05+.20*j
            casting.block(point(.707*rim,a,.639*half),(.008,.029,.040),.002,1,a-1.57)
        for a in [.999,1.54]:
            casting.puck(point(.674*rim,a,.661*half),.007,.006,0,8)
        join_shared(caliper,caliper.children[0].active_material.name,casting)

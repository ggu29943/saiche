"""Press the existing skins, retaining the original perimeter, shut lines and mounts."""
import math
import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from meshwork import smooth, Skin, samples


def stamp_pocket(obj, center):
    # Put real loops into the old sparse bumper, only around the number plate.
    # Interpolate split normals from the source before changing the surface.
    mesh = obj.data
    vertices = [v.co.copy() for v in mesh.vertices]
    triangles = [tuple(f.vertices) for f in mesh.polygons]
    shading = [[mesh.corner_normals[i].vector.copy() for i in f.loop_indices] for f in mesh.polygons]
    source = BVHTree.FromPolygons(vertices, triangles, all_triangles=True)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for axis, stations in (
        (0, [s*x for x in (.125,.234,.252,.267,.278,.293,.313,.339,.38)
             for s in (-1, 1)]),
        (2, [center+y for y in (-.093,-.083,-.077,-.069,-.06,-.042,0,
                                .046,.058,.065,.071,.077,.084,.093)])
    ):
        for location in stations:
            normal = Vector()
            normal[axis] = 1
            faces = [f for f in bm.faces if any(abs(v.co.x)<.41 and
                     abs(v.co.z-center)<.112 for v in f.verts)]
            edges = {e for f in faces for e in f.edges}
            selected = {v for e in edges for v in e.verts}
            bmesh.ops.bisect_plane(bm, geom=[*faces, *edges, *selected],
                                   dist=.00002, plane_co=normal*location, plane_no=normal)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts)>3])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    # Moulded recess with a wider shoulder at the top. The original bumper's
    # widest point at the belt is outside the press, keeping overall length.
    def depth(x,h):
        side = abs(x)-.246-.23*h
        top = abs(h)-.046
        distance = math.hypot(max(side,0), max(top,0)) + min(0, max(side,top))
        pocket = (.044+.06*h)*(1-smooth(.010,.041,distance))
        sill = .005*smooth(-.10,-.074,h)*(1-smooth(-.074,-.042,h))
        return pocket + sill*(1-smooth(.45,.63,abs(x)))

    # Preserve the original analytic normals on the flanks. Rotate them with
    # the press instead of averaging across the long, narrow bisected faces.
    shading_at = []
    for v in mesh.vertices:
        hit, _, face, _ = source.find_nearest(v.co)
        a,b,c = triangles[face]
        n = barycentric_transform(hit,vertices[a],vertices[b],vertices[c],*shading[face])
        x,h = v.co.x, v.co.z-center
        n.x += n.y*(depth(x+.0005,h)-depth(x-.0005,h))*1000
        n.z += n.y*(depth(x,h+.0005)-depth(x,h-.0005))*1000
        shading_at.append(n.normalized())
        v.co.y -= depth(x,h)
    mesh.update()
    normals = [shading_at[loop.vertex_index] for loop in mesh.loops]
    mesh.normals_split_custom_set(normals)


def flanks(parts, car, axle, radius, half):
    body = bpy.data.objects
    skin = Skin([body['body_paint'],body['body_satin_graphite']])
    paint, rubber = parts['paint'], parts['weatherstrip']
    alloy, graphite = parts['satin_aluminium'], parts['satin_graphite']
    is_rally = car=='rally'
    sill = {'rally':.185,'coupe':.115,'hatch':.145}[car]
    opening = radius + (.094 if is_rally else .065)
    for s in (-1, 1):
        def side(y,z,offset=0):
            point = skin.side(s,y,z,offset)
            point.x = s*min(abs(point.x),half-.0045)
            return point
        # A three-return rocker: painted outer blade, alloy highlight, folded black underside.
        end = axle-opening-.012
        stations = samples(28,-end,end)
        def rocker(z,y,inset):
            t = (abs(z)/end)**4
            line = (end-z)/(2*end)
            rise = (.055 if car=='coupe' else .027)*smooth(.63,1.,line)
            # Fold the rising sill into the trailing arch instead of running
            # a bright straight extrusion between the two wheel cut-outs.
            y += rise*smooth(.014,.077,y)
            return Vector((s*((.90 if is_rally else half)-inset-.03*t), sill+y+.022*t, z))
        for target, profile in [
                (paint, [(.095,.085),(.072,.043),(.059,.028),(.05,.021),(.026,.014),(.02,.015)]),
                (graphite, [(.021,.015),(.012,.009),(.001,.008),(-.002,.052),(.04,.10)])]:
            target.sheet([[rocker(z,h,d) for z in stations] for h,d in profile], (s,0,0))
        if car=='coupe':
            alloy.tube([rocker(z,.022,.014) for z in stations[1:-1]],.0024,5)
        # Return the lower door edge and carry the belt reveal out to the arch.
        rubber.tube([side(sill+.113+.006*z,z,.0013) for z in samples(32,-end+.022,end-.022)],.003,5)
        # Fender lip and concentric reveal. The top of the original opening,
        # the sill and the tyre envelope do not move.
        for a in (-axle,axle):
            def arch(angle, delta):
                return side(radius+(opening+delta)*math.sin(angle),
                            a+(opening+delta)*math.cos(angle),.0014)
            angles = samples(42,.16,math.pi-.16)
            # Keep inboard of the original outermost crown.
            rim = .031 if is_rally else .017
            rubber.tube([arch(t,rim+.005) for t in angles],.002,4)
            if is_rally:
                for j in range(0,43,6):
                    p = arch(angles[j],.022)
                    p.x = s*min(half-.0015, abs(p.x))
                    alloy.puck(p,.004,.0025,0,8)
        if car=='hatch':
            # Leave a clean, uninterrupted door skin. A red blade returns
            # upward from the black sill just ahead of the rear axle.
            paint.sheet([[rocker(z,.016+v*.011,.007) for z in stations[1:-1]]
                         for v in (0,1)],(s,0,0))
            continue
        # Long, swept intake on the GT, upright punched slots on the rally car.
        z = end-.104
        h = .485 if car=='coupe' else .54
        def vent(t,k,lift):
            taper = max(0,1-t**4)**.32
            if is_rally:
                return side(h-.119*t,z+.057*k*taper-.044*t,lift)
            return side(h+.057*k*taper*(1-t*.42)+.047*t, z-.158*t-.048+.024*k*taper, lift)
        for target,inner,outer,lift in [(rubber,-1,1,.002),(graphite,-.79,.79,.003)]:
            target.sheet([[vent(t,k,lift) for t in samples(16,-.995,.995)]
                          for k in samples(6,inner,outer)],(s,0,0))
        if is_rally:
            for t in [-.61,-.25,.11,.47,.79]:
                graphite.sheet([[vent(t+v,k,.004+.005*math.sin(v*22)) for k in samples(6,-.88,.88)]
                                for v in [0,.061,.118]],(s,0,0))
        else:
            for k in [-.45,.32]:
                alloy.tube([vent(t,k,.0048) for t in samples(10,-.82,.68)],.0033,5)

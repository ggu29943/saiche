"""Body shop tools. All hardpoints are in metres, X left, Y up, Z forward.

Keep the sketches in the car coordinate system. Transform to Blender Z-up only
when touching a Blender mesh. All geometry lives in its rigid assembly's frame.
"""
from math import cos, sin, pi
from collections import defaultdict
import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def blender(p):
    return Vector((p[0], -p[2], p[1]))


def game(p):
    return Vector((p[0], p[2], -p[1]))


def smooth(lo, hi, v):
    t = min(1., max(0., (v-lo)/(hi-lo)))
    return t*t*(3-2*t)


def samples(n, a=0., b=1.):
    return [a+(b-a)*i/n for i in range(n+1)]


def path(points, steps=5):
    """A short Hermite fillet through the given styling stations."""
    points = list(map(Vector, points))
    result = []
    for i, (b, c) in enumerate(zip(points, points[1:])):
        a, d = points[max(0, i-1)], points[min(i+2, len(points)-1)]
        for t in samples(steps)[:-1]:
            result.append(b.lerp(c, t*t*(3-2*t)) +
                          ((c-a)*(1-t) - (d-b)*t)*(.5*t*(1-t)))
    return result + [points[-1]]


def rounded(x, y, width, height, radius, steps=5, taper=0):
    """Clockwise when viewed from behind a vehicle travelling along +Z."""
    outline = []
    for i, (a, b) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for theta in samples(steps, pi*i/2, pi*(i+1)/2):
            v = (height/2-radius)*b + radius*sin(theta)
            u = (width/2-radius)*a + radius*cos(theta)
            outline.append((x + u*(1+taper*v/height), y+v))
    return outline


class Skin:
    """Ray-project a trim sketch onto the actual evaluated panel triangles."""
    def __init__(self, objects):
        vertices, faces = [], []
        for ob in objects:
            if not ob or ob.type != 'MESH':
                continue
            mesh, first = ob.data, len(vertices)
            vertices.extend(game(v.co) for v in mesh.vertices)
            faces.extend(tuple(first + j for j in f.vertices) for f in mesh.polygons)
        self.tree = BVHTree.FromPolygons(vertices, faces)

    def at(self, start, direction, lift=0):
        p, _, _, _ = self.tree.ray_cast(start, direction)
        if p is None:
            raise ValueError(f'Sketch missed panel at {start}, {direction}')
        return p - Vector(direction)*lift

    def rear(self, x, y, lift=0):
        return self.at((x, y, -3.), (0, 0, 1), lift)

    def front(self, x, y, lift=0):
        return self.at((x, y, 3.), (0, 0, -1), lift)

    def side(self, sign, y, z, lift=0):
        return self.at((sign*1.4, y, z), (-sign, 0, 0), lift)


class Part:
    """A set of islands sharing one PBR finish. Split creases, smooth rolled edges."""
    def __init__(self):
        self.points = []
        self.faces = []
        self.soft = []

    def add(self, verts, faces, smooth_faces=True):
        base = len(self.points)
        self.points.extend(blender(p) for p in verts)
        for face in faces:
            self.faces.append(tuple(i+base for i in face))
            self.soft.append(smooth_faces)

    def sheet(self, rows, normal=None, loop=False, soft=True, cap=False):
        """Loft a ribbon or a stack of closed sections."""
        n = len(rows[0])
        verts = [Vector(p) for row in rows for p in row]
        faces = []
        for i in range(len(rows)-1):
            for j in range(n if loop else n-1):
                a, b = i*n+j, i*n+(j+1) % n
                faces.append((a, b, b+n, a+n))
        if normal is not None:
            a, b, _, d = faces[len(faces)//2]
            if (verts[b]-verts[a]).cross(verts[d]-verts[a]).dot(Vector(normal)) < 0:
                faces = [tuple(reversed(f)) for f in faces]
        if cap:
            faces.append(tuple(reversed(range(n))))
            faces.append(tuple(range(len(verts)-n, len(verts))))
        self.add(verts, faces, soft)

    def tube(self, line, radius, sides=6, closed=False):
        line = list(map(Vector, line))
        rings = []
        normal = None
        for i, p in enumerate(line):
            a = line[i-1] if i or closed else p
            b = line[(i+1) % len(line)] if i+1 < len(line) or closed else p
            d = (b-a).normalized()
            if normal is None:
                normal = d.orthogonal()
            normal = (normal - d*normal.dot(d)).normalized()
            v = d.cross(normal)
            rings.append([p + (normal*cos(t)+v*sin(t))*radius
                          for t in samples(sides, 0, 2*pi)[:-1]])
        if closed:
            rings.append(rings[0])
        self.sheet(rings, loop=True)

    def block(self, center, size, bevel=0, segments=2, tilt=0, yaw=0):
        """Machine a solid blank with a real rolled edge, not a drawn highlight."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector(tuple(a*b for a, b in zip(v.co, size)))
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments,
                             affect='EDGES', clamp_overlap=True)
        bm.verts.index_update()
        pts = []
        for v in bm.verts:
            x, y, z = v.co
            y, z = cos(tilt)*y-sin(tilt)*z, sin(tilt)*y+cos(tilt)*z
            pts.append((center[0]+cos(yaw)*x+sin(yaw)*z, center[1]+y,
                        center[2]+cos(yaw)*z-sin(yaw)*x))
        self.add(pts, [tuple(v.index for v in f.verts) for f in bm.faces], False)
        bm.free()

    def puck(self, center, radius, depth, axis=2, n=12):
        rings = []
        for side in [-1, 1]:
            ring = []
            for t in samples(n, 0, 2*pi)[:-1]:
                pt = Vector(center)
                pt[axis] += side * depth/2
                pt[(axis+1) % 3] += radius*cos(t)
                pt[(axis+2) % 3] += radius*sin(t)
                ring.append(pt)
            rings.append(ring)
        self.sheet(rings, loop=True, soft=False, cap=True)

    def object(self, name, material, parent):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.polygons.foreach_set('use_smooth', self.soft)
        mesh.materials.append(material)
        mesh.update()
        item = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(item)
        item.parent = parent
        return item


class Assembly(defaultdict):
    """Group parts by finish and reuse existing batches on the same rigid link."""
    def __init__(self, parent='body'):
        super().__init__(Part)
        self.owner = bpy.data.objects[parent]

    def finish(self):
        for finish, batch in self.items():
            if not batch.faces:
                continue
            existing = next((obj for obj in self.owner.children if obj.type == 'MESH'
                             and obj.name == self.owner.name+'_'+finish), None)
            mat = bpy.data.materials[finish]
            item = batch.object(self.owner.name + '_details_' + finish, mat, self.owner)
            if existing:
                # Keep the original inspection nodes, vertex normals and pivots.
                with bpy.context.temp_override(active_object=existing, object=existing,
                                               selected_editable_objects=[existing, item]):
                    bpy.ops.object.join()

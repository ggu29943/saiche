"""Small indexed surface builder for the two trains. Metres, Y up, Z forward.

Each finish is one indexed mesh. Colours and contact darkening live in COLOR_0.
Only mechanisms that actually move have their own pivots.
"""
from functools import lru_cache
from math import tau, cos, sin, sqrt
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ORIGIN = (0, 0, 0)
X, Y, Z = range(3)
SIDES = (-1, 1)


@lru_cache(None)
def rgb(hexcode):
    def linear(x):
        v = x / 255
        return v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4
    return tuple(linear((hexcode >> k) & 255) for k in (16, 8, 0))


def rounded(width, height, r, n=3):
    """CCW rounded rectangle, beginning on its right edge."""
    a, b = width / 2, height / 2
    if not r:
        return [(a, b), (-a, b), (-a, -b), (a, -b)]
    r = min(r, a * .999, b * .999)
    return [(x * (a - r) + r * cos(t), y * (b - r) + r * sin(t))
            for i, (x, y) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))
            for t in (tau / 4 * (i + j / n) for j in range(n + 1))]


def place(p, axis, a, b, d):
    x, y, z = p
    if axis == X:
        return x + d, y + a, z + b
    if axis == Y:
        return x + b, y + d, z + a
    return x + a, y + b, z + d


def material(name, metal, rough, light=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    p = nodes.get('Principled BSDF')
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Livery'
    m.node_tree.links.new(attr.outputs['Color'], p.inputs['Base Color'])
    if light:
        p.inputs['Emission Color'].default_value = (*rgb(light), 1)
        p.inputs['Emission Strength'].default_value = 2.3
    return m


class Surface:
    def __init__(self, name, finish, origin=ORIGIN):
        self.name, self.finish, self.origin = name, finish, origin
        self.tilt = 0
        self.instances = []
        self.points, self.faces, self.colours, self.smooth = [], [], [], []

    def add(self, points, colour, shade=1):
        i = len(self.points)
        self.points.extend(points)
        c = (*[v * shade for v in rgb(colour)], 1)
        self.colours.extend([c] * (len(self.points)-i))
        return list(range(i, len(self.points)))

    def polygon(self, ids, smooth=False, flip=False):
        self.faces.append(ids[::-1] if flip else ids)
        self.smooth.append(smooth)

    def face(self, points, colour, flip=False):
        self.polygon(self.add(points, colour), flip=flip)

    def skin(self, rows, colour, loop=True, caps=True, smooth=True, flip=False, shades=None):
        """CCW rows in increasing axial order. Caps are always flat."""
        last = None
        for i, row in enumerate(rows):
            ids = self.add(row, colour, 1 if shades is None else shades[i])
            if last is None:
                if caps:
                    self.polygon(ids, flip=not flip)
            else:
                assert len(last) == len(ids)
                for k in range(0 if loop else 1, len(ids)):
                    self.polygon([last[k-1], last[k], ids[k], ids[k-1]], smooth, flip)
            last = ids
        if caps:
            self.polygon(last, flip=flip)

    def box(self, p, size, colour, radius=0, axis=Z, n=2, bevel=0):
        w, h = size[(axis+1) % 3], size[(axis+2) % 3]
        half = size[axis] / 2
        b = min(bevel, half*.93, w*.45, h*.45)
        rings = [(-half, b), (-half+b, 0), (half-b, 0), (half, b)] if b else [(-half, 0), (half, 0)]
        self.skin(([place(p, axis, x, y, d)
                    for x, y in rounded(w-2*r, h-2*r, max(.0001, radius-r) if radius else 0, n)]
                   for d, r in rings), colour, smooth=bool(radius))

    def lathe(self, p, axis, profile, colour, n=20, caps=True, shades=None):
        self.skin(([place(p, axis, r*cos(a*tau/n), r*sin(a*tau/n), d)
                    for a in range(n)] for d, r in profile), colour, caps=caps, shades=shades)

    def cylinder(self, p, axis, r, length, colour, n=16, edge=0, caps=True):
        h = length/2
        e = min(h*.9, r*.95, edge)
        profile = [(-h, r-e), (-h+e, r), (h-e, r), (h, r-e)] if e else [(-h, r), (h, r)]
        self.lathe(p, axis, profile, colour, n, caps)

    def bar(self, start, end, w, colour, depth=None, sides=0):
        """Box girder or round pipe. Prefer the car's transverse axis for width."""
        a, b = Vector(start), Vector(end)
        t = (b-a).normalized()
        v = t.cross(Vector((1, 0, 0)) if abs(t.x) < .92 else Vector((0, 0, 1))).normalized()
        u = v.cross(t)
        section = ([(w*.5*cos(tau*i/sides), w*.5*sin(tau*i/sides)) for i in range(sides)]
                   if sides else rounded(w, depth or w, 0))
        self.skin(([p + u*x + v*y for x, y in section] for p in (a, b)),
                  colour, smooth=bool(sides), caps=not sides)

    def finish_object(self, rear_limit):
        if not self.faces:
            return
        # Catch misplaced arguments (e.g. a paint value in a length slot)
        # before a single outlier spoils quantisation of the entire part.
        for point in self.points:
            x, y, z = (a + b for a, b in zip(point, self.origin))
            if not (abs(x) < 1.88 and -.01 <= y <= 6.91 and rear_limit < z < 13):
                raise ValueError(f'{self.name} outside railway clearance: {point}')
        mesh = bpy.data.meshes.new(self.name)
        # Convert game coordinates to Blender exactly once, maintaining handedness.
        mesh.from_pydata([(a, -c, b) for a, b, c in self.points], [], self.faces)
        mesh.polygons.foreach_set('use_smooth', self.smooth)
        tint = mesh.color_attributes.new(name='Livery', type='BYTE_COLOR', domain='POINT')
        tint.data.foreach_set('color', [component for c in self.colours for component in c])
        mesh.update()
        if mesh.validate():
            raise ValueError('Invalid geometry in '+self.name)
        mesh.materials.append(self.finish)
        # Linked axles share topology in the Blender file and in the GLB.
        def link(name, origin, tilt):
            ob = bpy.data.objects.new(name, mesh)
            bpy.context.collection.objects.link(ob)
            x, y, z = origin
            ob.location = x, -z, y
            ob.rotation_euler.x = tilt
            return ob

        original = link(self.name, self.origin, self.tilt)
        for instance in self.instances:
            link(*instance)
        return original


class Vehicle:
    def __init__(self, title, light, rear_limit=-13, brightwork=(.59,.27)):
        self.rear_limit = rear_limit
        self.parts = []
        self.paint = self.part(title, material('Enamel', .22, .35))
        self.steel = self.part(title+'Steel', material('Brightwork', *brightwork))
        self.glass = self.part(title+'Glass', material('CoatedGlass', .37, .125))
        self.lamp = self.part(title+'Beams', material('Headlights', .16, .17, light))

    def part(self, name, finish, origin=ORIGIN):
        result = Surface(name, finish, origin)
        self.parts.append(result)
        return result

    def build(self):
        objects = [part.finish_object(self.rear_limit) for part in self.parts]
        # Contact lighting only. Don't imprint the wheels, rods or reflective
        # glazing on the paint, since they move relative to the rest of the car.
        opaque = [ob.data for ob in objects if ob and ob.name in (self.paint.name, self.steel.name)]
        contact_shade(opaque)


def contact_shade(meshes):
    points, faces = [], []
    for mesh in meshes:
        start = len(points)
        points.extend(v.co.copy() for v in mesh.vertices)
        faces.extend(tuple(start + i for i in p.vertices) for p in mesh.polygons)
    tree = BVHTree.FromPolygons(points, faces)
    samples = []
    for i in range(16):
        t, a = (i+.5)/16, i*2.3999632
        samples.append((sqrt(t)*cos(a), sqrt(t)*sin(a), sqrt(1-t)))
    for mesh in meshes:
        colors = mesh.color_attributes['Livery'].data
        for v in mesh.vertices:
            n = v.normal
            u = n.orthogonal().normalized()
            w = n.cross(u)
            origin = v.co + n*.012
            blocked = 0.
            for x, y, z in samples:
                d = tree.ray_cast(origin, u*x+w*y+n*z, .42)[3]
                if d is not None:
                    blocked += (1-d/.42)**2
            c = colors[v.index]
            k = 1-.54*blocked/len(samples)
            c.color = (*[k*a for a in c.color[:3]], 1)

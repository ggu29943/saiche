"""Headlight light pipes seated inside the optical covers and functional aero trim."""
from math import cos, sin, pi, sqrt
import bpy
from mathutils import Vector
from meshwork import Skin, Part, samples, game, blender
from tail import badge


def mirrors(car):
    # Give each pod a blade-like planform. Warp lens, backplate and housing
    # together, preserving the stock mount and the widest point of the pod.
    objs = bpy.data.objects
    cap = objs['body_mirror_paint']
    outer = [game(v.co) for v in cap.data.vertices if v.co.x>0]
    x,y,z = [(.5*min(q)+.5*max(q)) for q in zip(*outer)]
    for name in ['paint','weatherstrip','satin_aluminium']:
        ob = objs['body_mirror_'+name]
        me = ob.data
        for v in me.vertices:
            p = game(v.co)
            u = (abs(p.x)-x)/.114
            # Square off the ends of the mirror and lower the parting
            # shoulder around its lens. Keep the mounting spigot embedded.
            p.x += (.019 if car=='rally' else .011)*u*(1-u*u)*(1 if p.x>0 else -1)
            p.z -= (.046 if car=='coupe' else .027)*u
            p.y += .008*u-.006*max(0.,-u)**2
            vheight = (p.y-y)/.065
            p.y = y + (p.y-y)*(1.08 if p.y>y else .87) + .012*vheight*(1-vheight*vheight)
            if car=='coupe':
                p.y = y + (p.y-y)*(.94-.14*u)
            v.co = blender(p)
        me.update()
        me.normals_split_custom_set_from_vertices([v.normal for v in me.vertices])
    skin = Skin([cap])
    dark,strip = Part(),Part()
    for sign in [-1,1]:
        def point(t,dy,lift):
            a = (x+.094*t)
            return skin.front(sign*a,y+.009*t-.011+dy,lift)
        dark.sheet([[point(t,dy,.0012) for t in samples(26,-.85,1)]
                   for dy in [-.013,-.006,.005]], (0,0,1))
        strip.tube([point(t,.001,.0026) for t in samples(24,-.32,1)],.003,5)
    for part, material in [(dark,'weatherstrip'),(strip,'satin_aluminium')]:
        obj = objs['body_mirror_'+material]
        trim = part.object('pod_trim',obj.active_material,obj.parent)
        with bpy.context.temp_override(active_object=obj,object=obj,
                                       selected_editable_objects=[obj,trim]):
            bpy.ops.object.join()


def face(parts, car):
    objects = bpy.data.objects
    glass = objects['body_headlamp_cover']
    shell = Skin([glass])
    nose = Skin([objects['body_'+name] for name in ('front_bumper','satin_graphite',
                                                     'weatherstrip','lamp_housing')])
    chrome = parts['polished_trim']
    satin = parts['satin_aluminium']
    light = parts['light_head']
    vertices = [game(v.co) for v in glass.data.vertices]
    edges = [tuple(vertices[i] for i in e.vertices) for e in glass.data.edges]
    inside = min(v.x for v in vertices if v.x>0)
    outside = max(v.x for v in vertices)
    # Find the real lens boundary at each station. Do not project onto the
    # painted bumper or place the DRL on the outer side of the cover.
    def section(t):
        x = inside+(outside-inside)*t
        ys = [a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x) for a,b in edges
              if min(a.x,b.x)<=x<max(a.x,b.x)]
        return x,min(ys),max(ys)
    sections = [section(t) for t in samples(38,.068,.923)]
    for sign in [-1,1]:
        def drl(i,v,offset=-.005):
            x,y0,y1=sections[i]
            return shell.front(sign*x,y0+(y1-y0)*v,offset)
        # Three distinct signatures that still fit the original optics.
        count=len(sections)
        if car=='hatch':
            line = [drl(i,.19) for i in range(6,count-4)]
            line.extend(drl(count-4+j,.19+j*.12) for j in [1,2,3])
        elif car=='rally':
            line = [drl(i,.835) for i in range(1,count)]
            line.extend(drl(count-j,.835-j*.130) for j in [1,2,3])
        else:
            # The cut-off in each projector follows the rake of the cover.
            # Five inset cells sit below one unbroken blade, narrowing towards
            # the centre of the car. Dark hoods separate the reflectors.
            line = [drl(i,.81+.04*i/count) for i in range(count)]
            line += [drl(count-1-j,.85-.16*j) for j in (1,2)]
            for j in range(5):
                start=8+j*5
                band=range(start,start+5)
                low=.31-.023*j
                for mat,profile in [
                    (parts['weatherstrip'],[(low,-.022),(.637,-.012),(.703,-.003)]),
                    (satin,[(low,-.006),(low+.06,-.011),(.583,-.022)]),
                    (light,[(low+.096,-.012),(.552,-.012)])]:
                    mat.sheet([[drl(i,v,d) for i in band] for v,d in profile], (0,0,1))
            satin.tube([drl(i,.705,-.004) for i in range(7,count-5)],.002,5)
        light.tube(line,.0062 if car=='coupe' else .0052,7)
        chrome.tube([drl(i,.112,-.007) for i in range(2,count)],.002,5)
        for i in {'hatch': (3,5,7), 'coupe': (2,4), 'rally': ()}[car]:
            satin.tube([drl(i,.33,-.011),drl(i+2,.63,-.010)],.0038,5)
    # The lower mesh remains open between the vanes.
    h = {'hatch':.601,'rally':.593,'coupe':.524}[car]
    def shield(x,y,d):
        return nose.front(x,y,d)
    span=.115
    for i in (-1,0,1):
        parts['satin_graphite'].sheet([[shield(span*(.345*i+u+.45*v),h+v*span,.003)
                                         for u in [-.145,.145]] for v in [-.116,.116]],(0,0,1))
    badge(parts,lambda x,y:shield(x,y,.005),(0,h),span,(0,0,1))


def exhaust(parts, car):
    # Determine the actual pipe axes from the existing flange, including the
    # twin offset outlets on the hatch. Keep every lip inboard of body length.
    objects = bpy.data.objects
    mesh = objects['body_polished_trim'].data
    pts = [game(v.co) for v in mesh.vertices if v.co.y>1.5 and v.co.z<.38]
    groups=[]
    for p in sorted(pts,key=lambda p:p.x):
        if not groups or p.x-groups[-1][-1].x>.013:
            groups.append([])
        groups[-1].append(p)
    tip = max(v.co.y for v in objects['body_rear_bumper'].data.vertices)
    for group in groups:
        x,y,_ = [(max(q)+min(q))/2 for q in zip(*group)]
        r = max(p.y-y for p in group)
        if r<.025:
            raise ValueError('Open exhaust trim')
        z = max(min(p.z for p in group)-.0004,-tip+.003)
        def ring(k,d):
            return [(x+cos(a)*k,y+sin(a)*k,z+d)
                    for a in samples(44,0,2*pi)[:-1]]
        parts['satin_aluminium'].sheet([ring(r+.001,.018),ring(r+.001,0),
                                         ring(r-.002,-.0015),ring(r-.004,0),
                                         ring(r-.004,.010)],(0,0,-1),True)
        parts['weatherstrip'].sheet([ring(r-.005,.004),ring(r-.008,.011),ring(r-.009,.039)],
                                    (0,0,-1),True)

"""Moulded back panels and model-specific, optically layered tail furniture."""
import bpy
from math import pi, cos, sin
from meshwork import Vector, Skin, samples, rounded, path, smooth
from panels import stamp_pocket


def lettering(part, word, center, height, thickness, projection):
    # A tiny geometric alphabet keeps the plate legible and independent of OS fonts.
    strokes = {
        'A': [[(0,0),(.37,1),(.74,0)],[(.15,.39),(.59,.39)]],
        'P': [[(0,0),(0,1),(.61,1),(.72,.86),(.72,.60),(.61,.50),(0,.50)]],
        'E': [[(.70,1),(0,1),(0,0),(.70,0)],[(0,.52),(.59,.52)]],
        'X': [[(0,1),(.74,0)],[(0,0),(.74,1)]],
        'L': [[(0,1),(0,0),(.68,0)]], 'I': [[(.35,0),(.35,1)]],
        'N': [[(0,0),(0,1),(.70,0),(.70,1)]],
    }
    for i, glyph in enumerate(word):
        for stroke in strokes.get(glyph, ()):
            for p,q in zip(stroke,stroke[1:]):
                a,b = Vector(p),Vector(q)
                d = (b-a).normalized()
                n = Vector((-d.y,d.x))*(thickness/height/2)
                v = d*(thickness/height/2)
                def place(point):
                    x = center[0] - (point.x+point.y*.18+i-len(word)/2+.03)*height
                    return projection(x,center[1]+(point.y-.5)*height)
                part.sheet([[place(a-v-n),place(b+v-n)],[place(a-v+n),place(b+v+n)]],(0,0,-1))


def badge(parts, project, center, scale, normal):
    # Three cuts borrow the silhouette of the three slashes above the title.
    for i in range(3):
        x,y = center
        x += (i-1)*scale*.345
        part = parts['ruby_lens' if i==0 else 'polished_trim']
        part.sheet([[project(x+scale*(u+v*.45), y+v*scale)
                     for u in [-.129,.129]] for v in [-.088,.088]],normal)


def tail(parts, car):
    objects = bpy.data.objects
    panel = objects['body_rear_bumper']
    tip = max(v.co.y for v in panel.data.vertices)
    hatch, coupe = car=='hatch',car=='coupe'
    plate_y = {'hatch':.551, 'coupe':.547, 'rally':.603}[car]
    stamp_pocket(panel, plate_y)
    skin = Skin([objects['body_'+k] for k in ['rear_bumper','rear_deck','tail_lamp_seal',
                 'light_tail','light_brake','ruby_lens','weatherstrip','satin_graphite']])
    def rear(x,y,lift=0):
        p = skin.rear(x,y,lift)
        p.z = max(p.z,-tip+.00015)
        return p
    dark, gasket, chrome = parts['satin_graphite'],parts['weatherstrip'],parts['polished_trim']
    alloy, ruby = parts['satin_aluminium'],parts['ruby_lens']
    # The pressed pocket goes well into the skin. Two return lips, an undercut
    # above the plate and machined fasteners catch light from different angles.
    plate = -tip+.023
    gasket.block((0,plate_y,plate+.012),(.504,.119,.035),.006)
    dark.block((0,plate_y,plate-.004),(.475,.105,.008),.003)
    alloy.tube([(x,y,plate-.0085) for x,y in rounded(0,plate_y,.461,.093,.006)],.0018,5,True)
    lettering(chrome,'APEX LINE',(0,plate_y),.040,.0075,lambda x,y:(x,y,plate-.010))
    for sign in [-1,1]:
        chrome.puck((sign*.213,plate_y,plate-.009),.005,.003)
    # Sweep the panel gap across the centre under the moulding, then around the
    # optical carrier. Avoid a black line drawn across the middle of the bars.
    h = plate_y-.083
    def shut(x,y,lift=.0009):
        # The longitudinal hardpoint can't grow; place the seam slightly above it.
        p = rear(x,y,lift)
        p.z = max(p.z,-tip+.0026)
        return p
    gasket.tube([shut(x,h+.004*(x/.46)**4) for x in samples(54,-.46,.46)],.0024,5)
    for s in [-1,1]:
        outside = .745 if hatch else .786 if coupe else .737
        route = path([(.46,h+.004),(.585,h+.034),(outside-.06,h+.108),
                      (outside,.609 if coupe else .64), (outside+.018,.785 if car=='rally' else .746),
                      (outside-.004,.834 if car=='rally' else .799)],7)
        gasket.tube([shut(s*x,y) for x,y in route],.0026,5)
    # The lowest centre is part of the pressed steel bumper itself.
    zline = max(-tip+.0029, plate-.013)
    dark.block((0,plate_y+.067,zline+.004),(.40,.012,.016),.003)
    # Light channels. Optics retain their original electrical material names.
    # Short split return bars on the hatch, long continuous high-line on coupe,
    # castellated reflectors with an amber end cell on the rally car.
    y0 = {'coupe':.69,'hatch':.704,'rally':.755}[car]
    center = {'hatch':.536,'coupe':0.,'rally':.535}[car]
    width = {'hatch':.350,'coupe':1.70,'rally':.300}[car]
    half = {'hatch':.04,'coupe':.0325,'rally':.05}[car]
    def ref(x):
        return y0+(.023*(abs(x)/.85)**3 if coupe else .007*min(1,max(0,(abs(x)-center+width*.5)/width)))
    for s in ([1] if coupe else [-1,1]):
        def rail(x,y,lift=.004):
            return rear(s*x,ref(x)+y,lift)
        lo,hi = center-width/2,center+width/2
        xs = samples(112 if coupe else 36,lo+.008,hi-.008)
        for edge in [-1,1]:
            # Section turns through a narrow satin reveal into a ruby bezel.
            ring = [(half-.005,.003),(half+.001,.005),(half+.010,.005),
                    (half+.018,.003),(half+.021,-.001)]
            ruby.sheet([[rail(x,edge*k,lift) for x in xs] for k,lift in ring], (0,0,-1))
            gasket.tube([rail(x,edge*(half+.018),.0022) for x in xs], .003,5)
        for x in [lo+.009,hi-.009]:
            ruby.tube([rail(x,h,.004) for h in samples(10,-half-.012,half+.012)],.009,6)
        for x in samples(48 if coupe else 14,lo+.024,hi-.024):
            # The vertical facets divide the brake segment, leaving the running
            # light above it continuous at chase-camera distance.
            d = (.004 if coupe else .007)*(-1 if x<0 else 1)
            ruby.sheet([[rail(x+u+d*t,t*half*.47-.012,.005)
                         for u in [-.0025,.0025]] for t in [-1,1]],(0,0,-1))
        if not coupe:
            # Swept outer edge meets a dark side reflector.
            for part, u0,u1,lift in [(gasket,.007,.084,.002),(ruby,.007,.078,.005),
                                     (parts['light_tail'],.014,.061,.006)]:
                def edge(u,t):
                    x = hi-.010+u+.009*t
                    return rail(x, t*(half+.018)*(1-u*7)+u*.18, lift)
                part.sheet([[edge(u,t) for u in samples(7,u0,u1)]
                            for t in samples(6,-.18 if part==parts['light_tail'] else -1,
                                             .32 if part==parts['light_tail'] else 1)],(0,0,-1))
            for j in range(4):
                alloy.tube([rail(lo+.036+.015*j+.008*t,t*.010-half-.005,.006)
                            for t in samples(3,-.65,.65)],.0026,5)
    # Rolled upper tail edge and integrated third stop light.
    badge(parts,lambda x,y:rear(x,y,.003),(0,.763 if coupe else y0+.004),.155,(0,0,-1))
    edge_y = {'coupe':.823,'rally':.901,'hatch':.844}[car]
    def lip(x):
        return edge_y-.045*(x/.795)**4
    profile = [(-.008,-.006),(0,.007),(.008,.008),(.013,.001),(.016,-.004)]
    upper = samples(56,-.735,.735)
    parts['paint'].sheet([[rear(x,lip(x)+h,l) for x in upper] for h,l in profile],(0,.6,-1))
    if hatch:
        parts['ruby_lens'].block((0,1.431,-1.665),(.462,.022,.025),.005)
        parts['light_brake'].block((0,1.430,-1.679),(.42,.013,.007),.003)
    if car=='rally':
        for s in (-1,1):
            dark.block((s*.834,1.207,-1.91),(.017,.088,.212),.006,2,-.10)
            for z in (-1.971,-1.853):
                alloy.puck((s*.844,1.21,z),.004,.004,0,8)

    # Plan-view profile is sampled along the original bumper. Dark inserts at
    # the sides and a scalloped diffuser articulate the previously flat apron.
    floor = {'coupe':.150,'hatch':.145,'rally':.185}[car]
    for s in [-1,1]:
        def inlet(u,t,lift):
            x = (.504+.292*u+.022*t) if not coupe else (.44+.392*u+.018*t)
            y = floor+.139+.017*u+.066*(1-u)**2+t*(.094-.030*u)
            return rear(s*x,y,lift)
        # These details sit below the old bumper belt. Retain outlet openings.
        for target, a,b,lo,hi,lift in [(gasket,0,1,0,1,.001),(dark,.02,.975,.07,.93,.003),
                                       (ruby,.22,.92,.53,.88,.005)]:
            target.sheet([[inlet(u,t,lift) for u in samples(16,a,b)]
                           for t in samples(5,lo,hi)],(0,0,-1))
        for k in [.17,.36]:
            line = [inlet(u,k,.0045) for u in samples(14,.12,.89)]
            alloy.tube(line,.002,4)
    # Fade the diffuser back into the lower valance before the exhausts.
    span = .473 if coupe else .344
    def diffuser(x,k):
        inset = (x/span)**4
        y = floor+.004+k*(.168-.046*inset)
        return rear(x,y,.002+.004*k)
    xs = samples(32,-span,span)
    dark.sheet([[diffuser(x,k) for x in xs] for k in samples(8,0,1)],(0,0,-1))
    chrome.tube([diffuser(x,.96) for x in xs],.003,5)
    for x in [-span*.92,-span*.53,-span*.20,span*.20,span*.53,span*.92]:
        # Stepped vanes run into the undertray instead of ending in open air.
        rings = []
        for u in samples(7):
            p = diffuser(x,u*.80)
            overhang = .017+.027*(1-u)**2
            p.z = max(-tip+.003,p.z-overhang)
            p.y -= .022*(1-u)**3
            rings.append([p+Vector((a,0,z)) for a,z in [(-.004,0),(-.004,.116),(.004,.116),(.004,0)]])
        gasket.sheet(rings,loop=True,soft=False,cap=True)
    # Even the round cross section of a lens seal must stay inside the measured
    # rear extreme. In Blender local +Y points towards the rear of the car.
    for batch in parts.values():
        for p in batch.points:
            p.y = min(p.y,tip-.00015)

"""Moulded back panels and model-specific, optically layered tail furniture."""
import bpy
from math import pi, cos, sin
from meshwork import Vector, Skin, samples, rounded, path, smooth
from panels import stamp_pocket
from valance import lower_body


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
        if hatch:
            # Turn the eyebrow down around the outer edge and taper back
            # under the light. Both surfaces follow the actual pressed skin.
            for mat,w,d in [(ruby,.019,.009),(parts['light_tail'],.007,.012)]:
                curve=path([(.694,.021),(.728,.015),(.739,-.010),
                            (.722,-.049),(.564,-.062),(.413,-.074)],6)
                mat.sheet([[rail(x,y+k*w*(.22+.78*smooth(.414,.692,x)),d)
                            for x,y in curve] for k in [-1,0,1]],(0,0,-1))
        elif not coupe:
            # Four inset projector cups. Faceted reflectors behind two
            # concentric red lens mouldings, inside the original recess.
            dark.sheet([[rail(x,y,.008) for x in samples(20,lo+.006,hi-.006)]
                        for y in samples(7,-.048,.028)],(0,0,-1))
            for center_x in [.467,.604]:
                def ring(r,a,d):
                    return rail(center_x+r*cos(a),r*sin(a)-.011,d)
                angles = samples(24,0,2*pi)
                for mat,profile in [
                        (ruby,[(.059,.005),(.056,.011),(.053,.014),(.041,.016),(.033,.010)]),
                        (parts['light_tail'],[(.051,.016),(.048,.017),(.040,.017)]),
                        (parts['light_brake'],[(.032,.011),(.026,.014),(.003,.015)])]:
                    mat.sheet([[ring(r,a,d) for a in angles] for r,d in profile],(0,0,-1))
                for j in range(8):
                    angle=j*pi/4
                    ruby.sheet([[ring(r,angle+k,.016) for k in [0,.092]]
                                for r in [.008,.032]],(0,0,-1))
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
    if car=='rally':
        # A folded wing endplate, filleted cambers and exposed fasteners.
        # Follow the swept-back airfoil's tip (z=-1.912, y=1.231).
        for s in (-1,1):
            outline = [(1.184,-2.058),(1.276,-2.07),(1.292,-1.992),(1.268,-1.820),
                       (1.246,-1.784),(1.195,-1.817),(1.182,-1.916)]
            dark.sheet([[(s*x,y,z) for y,z in outline[::s]] for x in (.852,.864)],
                       loop=True,cap=True,soft=False)
            for z in (-1.985,-1.85):
                alloy.puck((s*.865,1.239,z),.005,.005,0,8)
            # The upper face of the lip catches the sun without a chrome wing.
            parts['paint'].tube([(s*.86,y,z) for y,z in outline[1:5]],.005,6)

    lower_body(parts,car,rear,tip)
    # Even the round cross section of a lens seal must stay inside the measured
    # rear extreme. In Blender local +Y points towards the rear of the car.
    for batch in parts.values():
        for p in batch.points:
            p.y = min(p.y,tip-.00015)

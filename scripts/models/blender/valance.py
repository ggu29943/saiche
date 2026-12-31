"""Rear aerodynamics. Sample the pressed panel before running the final forming die."""
from math import sin, pi
from meshwork import Vector, samples, smooth


def lower_body(parts, car, rear, tip):
    normal = (0,0,-1)
    graphite = parts['satin_graphite']
    rubber = parts['weatherstrip']
    satin = parts['satin_aluminium']
    red = parts['ruby_lens']
    tourer = car == 'coupe'
    hatch = car == 'hatch'
    floor = {'coupe':.150,'hatch':.145,'rally':.185}[car]

    # Roll the painted flanks in around the insert. Locate the sockets from
    # the bumper, keeping their leading edge above the actual tail pipes.
    for side in (-1,1):
        def reveal(u,h,depth=0):
            if tourer:
                # A narrow horizontal outlet, widening towards the rear wheel.
                x = .365+.461*u+.030*(1.-h)
                y = .344-.033*u+.014*u**4+h*(.031+.069*u)
            elif hatch:
                # Two short, upright cheeks taper into the kicked-up sill.
                x = .635+.141*u+.040*h
                y = .265+.021*(1.-u)+h*(.163-.035*u)+.019*u
            else:
                # The gravel guard turns in above the lower corner of the shell.
                x = .507+.301*u+.027*h
                y = .324-.029*u+h*(.12+.068*u)
            return rear(side*x,y,depth)
        for mat, left, right, bottom, top, d in [
                (rubber,0,1,0,1,.0013),(graphite,.018,.968,.051,.94,.0036)]:
            mat.sheet([[reveal(u,t,d) for u in samples(14,left,right)]
                       for t in samples(5,bottom,top)],normal)
        # Full-size, rolled lip catches sky light over a recessed vent.
        edge = samples(16)
        parts['paint'].sheet([[reveal(u,t,d*sin(u*pi)**.42) for u in edge]
                              for t,d in [(1.16,-.001),(1.05,.006),(1.,.008),(.982,.003)]],normal)
        if hatch:
            ribbon = lambda t,u: reveal(.64+.21*t,u,.006)
        else:
            ribbon = lambda t,u: reveal(.103+.802*u,.71+.157*t,.006)
        red.sheet([[ribbon(t,u) for u in samples(13,.065,.961)] for t in samples(5)],normal)
        for j in range(3 if not hatch else 2):
            def slat(u,k):
                if hatch:
                    return reveal(.085+.425*u,.219+.281*j+.10*k+.083*u,.004+sin(k*pi)*.012)
                return reveal(.069+.868*u,.116+.17*j+.09*k,.004+sin(k*pi)*(.013 if tourer else .010))
            graphite.sheet([[slat(u,k) for u in samples(12)] for k in (0,.38,.73,1)], normal)
            if j == 0:
                satin.tube([slat(u,.55) for u in samples(13)],.0017,4)

    # A deep GT venturi, a compact moulded hatch valance, and a broad
    # aluminium gravel shield with ribs follow different cross sections.
    span = .483 if tourer else .344 if hatch else .384
    def lip(x):
        u = abs(x/span)
        if tourer:
            return floor+.15+.034*smooth(.26,.83,u)-.074*smooth(.81,1.,u)
        if hatch:
            return floor+.205-.046*u**3
        return floor+.218-.075*smooth(.70,1.,u)
    def shell(x,h,d=0):
        return rear(x, floor+.003 + h*(lip(x)-floor-.003),d)
    xs = samples(40,-span,span)
    graphite.sheet([[shell(x,k,.003+.003*k) for x in xs] for k in samples(8)],normal)
    reveal = [(1.047,.001),(1.01,.008),(.977,.011),(.951,.006)]
    (parts['paint'] if hatch else graphite).sheet([[shell(x,h,d) for x in xs] for h,d in reveal],normal)
    if tourer:
        parts['polished_trim'].tube([shell(x,.962,.010) for x in xs],.0024,5)
    elif hatch:
        for j in range(3):
            rubber.sheet([[shell(x,(j+.90)*.168+.22+h*.123,.007+.005*sin(h*pi))
                           for x in samples(21,-.316,.316)] for h in [0,.55,1]],normal)
    else:
        shield = [(.00,.02),(.095,.021),(.263,.016),(.43,.012),(.54,.006)]
        span_ribs = samples(39,-.352,.352)
        satin.sheet([[shell(x,k,d) for x in span_ribs] for k,d in shield],normal)
        for x in (-.257,-.179,-.10,.10,.179,.257):
            graphite.tube([shell(x,k,.020) for k in samples(6,.125,.412)],.004,5)
        # Rear red fog lens. It is a reflector, not a third running light.
        for part,w,a,b,d in [(rubber,.098,.49,.905,.009),(red,.080,.53,.834,.012)]:
            part.sheet([[shell(x,k,d) for x in samples(12,-w,w)] for k in samples(4,a,b)],normal)

    fins = [.97,.73,.35,.13] if tourer else [.99,.74] if hatch else [.985]
    for side in (-1,1):
        for t in fins:
            rings = []
            for u in samples(7):
                x=side*span*t*(1.-.10*u if tourer else 1.)
                p = shell(x,u*.89)
                overhang = (.025+.029*(1-u)**2) if tourer else .013+.016*(1-u)**2
                p.z = max(-tip+.003,p.z-overhang)
                p.y -= (.022 if tourer else .009)*(1-u)**3
                rings.append([p+Vector((a,0,z)) for a,z in
                              [(-.004,0),(-.004,.116),(.004,.116),(.004,0)]])
            rubber.sheet(rings,loop=True,soft=False,cap=True)

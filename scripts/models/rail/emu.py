"""Arrow. Original twin-ended electric unit, in metres, positive Z leads.

The glass, lamp bezels, stream lines and access panels all use the tooling
surface, including the transition from vertical carriage sides to the nose.
"""
from functools import lru_cache
from math import atan2, sin, cos, sqrt, pi
from mesh import Vehicle, X, Y, Z, SIDES
from stock import bogie, vestibule

PEARL, SILVER, CERAMIC = 0xeff2ef, 0xb9c7d1, 0xd3dbde
INK, NAVY, GRAPHITE, STEEL = 0x0d141d, 0x14253a, 0x273340, 0x556574
GLAZING, NIGHT, STRIPE, COPPER, ICE = 0x264057, 0x16283b, 0xda3926, 0xec8851, 0xf1fbff

# Station, half breadth, sole, waist, roof, superellipse exponent.
# The fairing descends *between* the headlights, then tucks under the
# coupling hatch. The bottom section stays full almost to the pilot tip.
LINES = [
    (0.,  1.643, .670, 1.986, 3.882, 4.6),
    (4.6, 1.643, .670, 1.986, 3.882, 4.6),
    (5.7, 1.641, .667, 1.973, 3.867, 4.35),
    (6.5, 1.627, .649, 1.946, 3.809, 3.96),
    (7.3, 1.608, .611, 1.894, 3.663, 3.59),
    (8.3, 1.565, .54, 1.808, 3.357, 3.15),
    (9.4, 1.485, .478, 1.692, 2.921, 2.84),
    (10.6,1.398, .426, 1.524, 2.412, 2.78),
    (11.6,1.208, .423, 1.341, 1.994, 2.87),
    (12., 1.081, .445, 1.252, 1.792, 3.02),
    (12.27,.905, .526, 1.197, 1.608, 3.16),
    (12.43,.68, .703, 1.144, 1.425, 3.12),
    (12.49,.363, .902, 1.124, 1.248, 2.65),
    (12.5,.065, 1.056, 1.119, 1.147, 2.09),
]


def slope(i, j):
    if i in (0, len(LINES)-1):
        return 0
    a, b, c = LINES[i-1:i+2]
    l = (b[j]-a[j]) / (b[0]-a[0])
    r = (c[j]-b[j]) / (c[0]-b[0])
    return 0 if l*r <= 0 else 2*l*r/(l+r)


def blend(a, b, t):
    return a+(b-a)*t


def smooth(a, b, x):
    k = min(1., max(0., (x-a)/(b-a)))
    return k*k*(3-2*k)


def steps(n, a=0., b=1.):
    return [blend(a,b,k/n) for k in range(n+1)]


@lru_cache(maxsize=2048)
def station(z):
    if z <= 0:
        return LINES[0][1:]
    i = next(k for k in range(len(LINES)-1) if z <= LINES[k+1][0])
    a, b = LINES[i:i+2]
    dz = b[0]-a[0]
    t = (z-a[0])/dz
    return tuple(blend(a[j],b[j],t*t*(3-2*t)) +
                 t*(1-t)*dz*((1-t)*slope(i,j)-t*slope(i+1,j)) for j in range(1,6))


def width(w, h):
    # Inward tumblehome for the glazing, rolled return under the sill.
    return w*(1-.086*h*h-.032*h**3)


def shell(a, z, d=0., cab=True):
    w, keel, belt, top, p = station(z if cab else 0.)
    c, s = cos(a), sin(a)
    r = (abs(c)**p + abs(s)**p)**(-1/p)
    h = c*r
    x = width(w, h)*s*r
    y = belt+h*(top-belt if h > 0 else belt-keel)
    return x+d*s, y+d*c, z


def flank(side, y, z, d=0., cab=True):
    w, keel, belt, top, p = station(z if cab else 0.)
    h = (y-belt)/(top-belt if y > belt else belt-keel)
    x = width(w, h)*max(0.,1-abs(h)**p)**(1/p)
    return side*(x+d), y, z


def strip(part, colour, rows, flip=False, shades=None):
    part.skin(rows, colour, loop=False, caps=False, flip=flip, shades=shades)


def panel(part, colour, point, ys, xs, side, shades=None):
    strip(part, colour, ([point(y,z) for z in xs] for y in ys), side > 0, shades)


def bodyshell(car, cab):
    fairing(car, cab)
    for s in SIDES:
        def side(y, z, d=.018):
            return flank(s, y, z, d, cab)

        # A single vermilion flourish runs along the train. At the shoulders
        # it splits into two blades and turns down below the optical inlays.
        paths = [-12.48, 1.9]+(steps(30,2.,11.98) if cab else [12.48])
        for material, col, lo, hi in [(car.paint, NAVY, 0., .107),
                                      (car.paint, STRIPE, .142, .274),
                                      (car.steel, COPPER, .272, .295)]:
            def swoosh(z):
                t = smooth(2.,12.,z) if cab else 0.
                root = 1.447-.36*t
                span = (1-.53*t)*(1-.96*smooth(10.2,11.98,z)) if cab else 1.
                return [side(root+span*k, z, .024) for k in (lo,hi)]
            strip(material, col, (swoosh(z) for z in paths), s < 0)
        passenger_windows(car, s, side, cab)

    for end in SIDES:
        bogie(car, (7.21 if cab and end > 0 else 8.561)*end, 2.251)
        if not cab or end < 0:
            vestibule(car, 12.5*end, .30, True)
    roof_services(car, cab)


def passenger_windows(car, s, side, cab):
    # Flush, radiused, individually glazed openings. The change of value
    # from top to bottom comes from the overhead sun shade inside the coach.
    window_end = 3.291 if cab else 12.49
    panel(car.paint, INK, side, steps(9,2.273,3.398), [-12.49,window_end], s)
    panel(car.steel, STEEL, lambda y,z: side(y,z,.023),
          [2.261,2.282], [-12.49,window_end], s)

    def pane(z, w, h, depth, colour, trim=False):
        r = .126
        levels = sorted([j*v for j in SIDES for v in (h/2,h/2-.017,h/2-.059,h/2-r,.13)]+[0])
        def ends(y):
            span = w/2-r+sqrt(max(0.,r*r-max(0.,abs(y)-h/2+r)**2))
            return [side(2.825+y,z+u,depth) for u in (-span,span)]
        shade = [blend(.65,1.22,(y+h*.5)/h) for y in levels]
        strip(car.paint if trim else car.glass, colour,
              (ends(y) for y in levels), s > 0, shade)

    for k in range(6 if cab else 10):
        z = (k-4.5)*1.967
        pane(z, 1.748, .815, .037, GLAZING if k%4 in (1,2) else 0x2b4051)
        if k%5 in (0,3):
            panel(car.paint, GRAPHITE, lambda y,u: side(y,u,.044),
                  [3.033,3.106,3.135], [z-.797,z+.797], s)
    for z in ((-11.109, 2.756) if cab else (-11.109,11.109)):
        # The door rim, the inner panel and its livery follow the same section.
        for depth, w, lo, hi, col in [(.038, .56, 1.185, 3.583, INK),
                                     (.054, .526, 1.22, 3.55, CERAMIC),
                                     (.059, .526, 2.274, 3.398, NAVY),
                                     (.064, .53, 1.447, 1.554, NAVY),
                                     (.064, .53, 1.589, 1.742, STRIPE)]:
            panel(car.paint, col, lambda y,u: side(y,u,depth),
                  steps(max(1,round((hi-lo)*7)),lo,hi), [z-w,z+w], s)
        pane(z, .726, .956, .076, INK, True)
        pane(z, .615, .845, .085, GLAZING)
        car.steel.box(side(2.068,z+.336,.069),(.043,.178,.11),STEEL,.024,X)
        car.steel.box(side(2.102,z+.336,.095),(.019,.086,.059),SILVER,.012,X)
        car.steel.box(side(1.136,z,.025),(.158,.091,1.175),STEEL,.02,X,1)
        for k in range(3):
            z0 = z-.349+.126*k
            strip(car.paint, STRIPE,
                  ([side(2.053+h, z0+j+h*.39, .072) for j in (0.,.088)]
                   for h in (0.,.086)), s>0)
    # The service vents are inset into the lower return.
    for z in (-7.93, .21):
        for k in range(9):
            a = z+k*.084
            panel(car.steel, STEEL, lambda y,u: side(y,u,.027),
                  [1.789,1.984], [a,a+.048], s)


def fairing(car, cab):
    # Split each rib exactly at the chine. Both the white shell and the
    # pilot use that very edge, even where it turns up under the nose.
    trucks = (-8.561, 7.21 if cab else 8.561)
    zs = {-12.5,0.,12.5}
    for c in trucks:
        for s in SIDES:
            zs.update(c+s*d for d in steps(5,1.34,2.34))
    if cab:
        for a,b in zip(LINES,LINES[1:]):
            zs.update(steps(4,a[0],b[0])[1:])

    def section(z):
        _, keel, waist, _, power = station(z if cab else 0.)
        t = smooth(6.,12.,z) if cab else 0.
        lip = blend(1.248,1.017,t)+.092*(smooth(12.,12.5,z) if cab else 0.)
        h = (lip-waist)/(waist-keel)
        angle = atan2((1-abs(h)**power)**(1/power),h)
        roof = [shell(a,z,cab=cab) for a in steps(38 if cab else 28, -angle, angle)]
        width = roof[-1][0]
        cut = 1-smooth(1.34,2.34,min(abs(z-c) for c in trucks))
        rim = blend(.243+.312*cut,keel-.03,smooth(11.,12.4,z) if cab else 0.)
        # A shallow bevel and a rolled scuff guard above each truck.
        def vertex(k, u):
            return (width*k,blend(rim,lip,u),z)
        side = [roof[-1],vertex(.998,.919),vertex(.949,.178),vertex(.92,.073),
                vertex(.884,.023),vertex(.755,0.)]
        base = side+[(-x,y,z) for x,y,z in reversed(side)]
        return roof,base

    upper, lower = zip(*(section(z) for z in sorted(zs)))
    strip(car.paint,PEARL,upper,True)
    strip(car.paint,GRAPHITE,lower,True)
    for surface, colour in [(upper,PEARL),(lower,GRAPHITE)]:
        car.paint.face(surface[0],colour)
        car.paint.face(surface[-1],colour,flip=True)
    for s in SIDES:
        def trim(base):
            return [(s*(x+.008),y,z) for x,y,z in base[2:4]]
        strip(car.steel, STEEL, (trim(base) for base in lower[:-1]), s>0)
        for j in range(1,7):
            z = blend(-6.243,trucks[1]-2.34,j/7)
            _, base = section(z)
            car.paint.bar(*[(s*(x+.006),y,z) for x,y,z in base[1:3]],.017,INK)
        for z in trucks:
            car.paint.box((s*1.046,.897,z),(.265,.347,3.476),INK,.126,X)


def roof_services(car, cab):
    # Low, tapered HVAC fairing with fan screens recessed below its rim.
    z = -4.21 if cab else -.271
    length = 8.89 if cab else 12.437
    car.paint.box((0,3.856,z),(1.692,.145,length),STEEL,.061)
    car.paint.box((0,3.947,z),(1.548,.149,length-.353),CERAMIC,.069)
    for dz in (-2.55,.63):
        c = z+dz
        car.paint.box((0,4.021,c),(1.215,.026,1.678),GRAPHITE,.121,Y,2)
        for i in range(11):
            car.steel.box((0,4.04,c-.72+i*.144),(1.178,.033,.058),STEEL)
    for side in SIDES:
        car.steel.box((side*.633,4.014,z),(.062,.042,length-.502),SILVER)


def windshield(car):
    # One horseshoe-shaped brow falls away from the cab roof. A wide clear
    # centre screen has a narrower quarter light either side of the A pillars.
    def point(u, v, depth):
        r = abs(u)
        q = 1-sqrt(max(0.,1-r**12))
        fore = 10.274-1.411*r*r-2.912*r**6-.451*q
        aft = 6.96-1.613*r*r+.068*q
        return shell(1.322*u, blend(aft,fore,v),depth)

    def visor(part, col, offset, us, top, bottom, levels=12, graded=False):
        def row(t):
            return [point(u,blend(top(u),bottom(u),t),offset) for u in us]
        samples = steps(levels)
        shade = [blend(.55,1.28,t) for t in samples] if graded else None
        strip(part,col,(row(t) for t in samples),True,shade)
    visor(car.paint, INK, .021, steps(40,-1,1), lambda u:0, lambda u:1)
    visor(car.glass, GLAZING, .035, steps(28,-.594,.594),
          lambda u:.061+.037*u*u, lambda u:.946-.124*u*u, 12, True)
    visor(car.steel, STEEL, .033, steps(32,-.873,.873),
          lambda u:.986, lambda u:.999, 1)
    for s in SIDES:
        us = [s*v for v in steps(9,.639,.966)]
        visor(car.glass,NIGHT,.032,sorted(us),lambda u:.114,
              lambda u:.877-.23*smooth(.89,.966,abs(u)),8,True)
        # Tandem arms track the glass, parked inside the bottom gasket.
        def wiper(t, blade):
            u = s*(.069+.462*t)
            return point(u, (.899-.101*t) if blade else (.906-.119*t),.054)
        for i in range(6):
            car.steel.bar(wiper(i/6,True),wiper((i+1)/6,True),.026,INK)
        car.steel.bar(wiper(.07,False),wiper(.48,False),.041,INK)
        car.steel.bar(wiper(.48,False),wiper(.54,True),.035,INK)
        # Wrap the dark sill into the bottom of the quarter light. Match
        # the curved door section right up to its edge, including the roof.
        def wing(t):
            bottom = blend(2.273,2.603,smooth(.56,1.,t))
            top = blend(3.398,2.784,smooth(.58,1.,t))
            return [flank(s,y,blend(3.255,7.715,t),.014) for y in steps(8,bottom,top)]
        strip(car.paint,INK,(wing(t) for t in steps(12)),s<0)
        def frame(t):
            cut = .157*(1-sqrt(1-max(0.,(abs(t)-.65)/.35)**2))
            y = 2.844+.403*t
            return [flank(s,y,z,.032) for z in (3.545+cut,5.567-.2*t-cut)]
        strip(car.glass,GLAZING,(frame(t) for t in steps(14,-1,1)),s>0)


def headlights(car):
    # Slender double-scimitar projectors. Each inner guide hooks towards
    # the centre, so the light signature survives the end-on view.
    for s in SIDES:
        def point(t, h, depth):
            z = 9.308+2.875*t
            a = 1.386-.26*t-.365*t**3
            w = (.017+.164*sin(pi*t)**.7)*(.853+.415*t)
            return shell(s*(a+h*w),z,depth)
        def lens(part, tint, start, end, inner, outer, depth, n=24):
            def row(t):
                return [point(t,v,depth) for v in steps(4,inner,outer)]
            strip(part, tint, (row(t) for t in steps(n,start,end)),s>0)
        lens(car.paint,INK,0.,1.,-1.,1.,.021)
        lens(car.steel,STEEL,.038,.976,-.843,.843,.032)
        lens(car.glass,NIGHT,.056,.966,-.733,.737,.043)
        lens(car.lamp,ICE,.113,.939,-.748,-.478,.055)
        lens(car.lamp,ICE,.624,.943,.433,.605,.055,12)
        for i in range(4):
            t = .476+.108*i
            lens(car.steel,SILVER,t,t+.083,-.327,.304,.055,4)
            lens(car.lamp,ICE,t+.011,t+.068,-.202,.161,.059,4)

    # Small racing-stripe badge inset into the centre rib.
    for i in range(3):
        strip(car.steel, STRIPE if i==1 else NAVY,
              ([shell((i-1)*.164+k+.103*t,11.05+.43*t,.022) for k in (-.061,.061)]
               for t in steps(6)), True)


def power_car():
    car = Vehicle('Arrow', ICE)
    bodyshell(car, True)
    windshield(car)
    headlights(car)
    return car


def trailer():
    car = Vehicle('ArrowTrailer', ICE)
    bodyshell(car, False)
    # Contact wire at 7.25 m above the road, rail top at .36 m.
    gear = car.part('Collector', car.steel.finish)
    for s in SIDES:
        for z in (6.47, 8.91):
            gear.cylinder((s*.529, 3.981, z), Y, .139, .419, INK, 9)
        gear.box((s*.53, 4.242, 7.653), (.127, .125, 2.812), STEEL)
        gear.bar((s*.53, 4.28, 6.601), (s*.124, 5.546, 8.95), .109, INK)
        gear.bar((s*.13, 5.546, 8.95), (s*.452, 6.712, 6.71), .091, INK)
        gear.bar((s*.43, 4.273, 7.37), (s*.329, 5.543, 8.965), .056, STEEL)
        gear.bar((s*.214, 5.488, 8.5), (s*.424, 6.68, 6.357), .051, STEEL)
        gear.box((s*.43, 6.75, 6.541), (.091, .19, .704), INK)
    for z in (6.252, 6.827):
        gear.box((0, 6.85, z), (1.95, .08, .076), INK)
        for s in SIDES:
            gear.bar((s*.96, 6.852, z), (s*1.276, 6.69, z), .056, INK)
    return car

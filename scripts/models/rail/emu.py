"""Streamlined intercity set. All nose details follow the same swept hull."""
from math import sin, cos, tau, sqrt
from mesh import Vehicle, X, Y, Z, SIDES
from stock import bogie, vestibule

PEARL, SILVER, SHADOW = 0xe8edf0, 0xbfcbd3, 0x536575
INK, MASK, TINT, BLACK = 0x101622, 0x192c44, 0x24435e, 0x0e1821
BLUE, TURQUOISE, ICE = 0x12559c, 0x259bba, 0xeafcff

# Z, half-width, keel, roof, superellipse exponent. The section gradually
# becomes oval towards the nose. The driver sits over the leading bogie.
LINES = [
    (0, 1.642, .751, 3.844, 4.6),
    (2.5, 1.642, .751, 3.844, 4.6),
    (3.7, 1.636, .751, 3.838, 4.4),
    (4.7, 1.615, .74, 3.766, 4.03),
    (5.64, 1.59, .71, 3.525, 3.59),
    (6.8, 1.529, .686, 3.028, 3.07),
    (8.1, 1.46, .654, 2.49, 2.71),
    (9.16, 1.351, .649, 2.238, 2.54),
    (10.40, 1.183, .681, 2.082, 2.46),
    (11.42, .968, .817, 1.948, 2.27),
    (12.05, .738, .96, 1.802, 2.08),
    (12.38, .451, 1.106, 1.672, 2.),
    (12.48, .221, 1.252, 1.54, 2.),
    (12.5, .068, 1.357, 1.435, 2.),
]


def curve(i, column):
    if i == 0 or i == len(LINES)-1:
        return 0
    a, b, c = LINES[i-1:i+2]
    prev = (b[column]-a[column]) / (b[0]-a[0])
    nxt = (c[column]-b[column]) / (c[0]-b[0])
    return 0 if prev*nxt <= 0 else 2*prev*nxt/(prev+nxt)


def station(z):
    if z <= 0:
        return LINES[0][1:]
    i = next(k for k in range(len(LINES)-1) if z <= LINES[k+1][0])
    a, b = LINES[i:i+2]
    dz = b[0]-a[0]
    t = (z-a[0])/dz
    return [a[j]+(b[j]-a[j])*t*t*(3-2*t) +
            t*(1-t)*dz*((1-t)*curve(i,j)-t*curve(i+1,j)) for j in range(1, 5)]


def shell(a, z, offset=0):
    w, y0, y1, power = station(z)
    c, s = cos(a), sin(a)
    r = (abs(c)**power + abs(s)**power)**(-1/power)
    h = c*r
    return (s*r*(w+offset)*(1-.066*h-.054*h*h), .5*(y1+y0)+h*(.5*(y1-y0)+offset), z)


def side_point(side, y, z, offset):
    w, y0, y1, power = station(z)
    h = (y-.5*(y1+y0))/(.5*(y1-y0))
    width = w*max(0, 1-abs(h)**power)**(1/power)*(1-.066*h-.054*h*h)
    return side*(width+offset), y, z


def longitudinal_faces(part, colour, side, steps, lower, upper):
    part.skin(([lower(t), upper(t)] for t in steps), colour,
              loop=False, caps=False, flip=side < 0)


def pane(part, mapper, sign, centre, w, h, depth, colour):
    # A single triangulated polygon cuts back through the convex window
    # band. Follow the body in horizontal strips, including the corners.
    r = .104
    def ends(y):
        span = w/2-r+sqrt(max(0, r*r-max(0, abs(y)-h/2+r)**2))
        return [mapper(2.872+y, centre+u, depth) for u in (-span, span)]
    rows = sorted([f*y for f in SIDES for y in (h/2, h/2-.022, h/2-.058, h/2-r, h/4)]+[0])
    part.skin((ends(y) for y in rows), colour, loop=False, caps=False, flip=sign > 0)


def surface(part, colour, left, right, path, samples, rows, flip=False):
    part.skin(([path(left(t)+(right(t)-left(t))*j/samples, t)
                for j in range(samples+1)] for t in (k/rows for k in range(rows+1))),
              colour, loop=False, caps=False, flip=flip)


def windshield(cab):
    # The visor stretches forward at the spine and feathers into the side panes.
    def screen(thickness, margin):
        def point(u, t):
            u *= 1-margin
            a = u*1.23
            tip = sqrt(max(0, 1-u**12))
            near = 3.848-.775*u*u+.33*(1-tip)+2.1*margin
            far = 7.465-2.228*u*u-.589*(1-tip)-2.3*margin
            return shell(a, near+t*(far-near), thickness)
        return point

    for part, tint, offset, trim in [(cab.paint, INK, .016, 0), (cab.glass, TINT, .026, .044)]:
        surface(part, tint, lambda t: -1, lambda t: 1, screen(offset, trim), 36, 14, True)
    for s in SIDES:
        surface(cab.paint, INK, lambda t: s*(.665+.076*t)-.021,
                lambda t: s*(.665+.076*t)+.021, screen(.041, .04), 1, 14, True)
        for i in range(6):
            def wiper(k):
                return screen(.045, .045)(s*(.04+.085*k), .86-.035*k)
            cab.steel.bar(wiper(i), wiper(i+1), .032, BLACK)


def headlamps(cab):
    for s in SIDES:
        # Tapered, recessed headlight and two light guides on each cheek.
        def lens(t, width, offset, centre):
            q = abs(2*t-1)
            span = width*sqrt(max(.021, 1-q**3))
            return (shell(s*(centre+.23*t-span), 8.39+2.465*t, offset),
                    shell(s*(centre+.23*t+span), 8.39+2.465*t, offset))
        for part, colour, a, size, step, trim in [
                (cab.paint, INK, .869, .260, .024, 0),
                (cab.steel, SHADOW, .869, .215, .036, .043),
                (cab.glass, MASK, .869, .179, .047, .072),
                (cab.lamp, ICE, .787, .044, .057, .113),
                (cab.lamp, ICE, .94, .027, .057, .216)]:
            part.skin((lens(trim+(1-2*trim)*k/19, size, step, a) for k in range(20)),
                      colour, loop=False, caps=False, flip=s > 0)
        # Recessed intake under the cheek, clear of the blue stripe.
        for a, width, colour, h in [(2.15, .154, INK, .018), (2.15, .023, SHADOW, .024)]:
            def vent(t):
                d = width * (1-t)**.61
                return [shell(s*(a+x), 8.13+2.892*t, h) for x in (-d, d)]
            cab.paint.skin((vent(k/14) for k in range(14)),
                           colour, loop=False, caps=False, flip=s > 0)
        # Blue enamel wing on the upper spine.
        for off, col in [(0, BLUE), (.167, TURQUOISE)]:
            cab.paint.skin(([shell(s*a, 10.135-.398*a+off+j, .017)
                             for j in (0, .095)] for a in [0, .1, .2, .3, .4]),
                           col, loop=False, caps=False, flip=s < 0)
    # Perimeter of the removable coupler fairing.
    cab.paint.skin(([shell(i*tau/40, z, .011) for i in range(40)] for z in (11.786, 11.81)),
                   SHADOW, caps=False, flip=True)


def hull(car, cab):
    zlist = [-12.5, -12.26, -11, -8, -6, -4, -2, 0]
    if cab:
        for a, b in zip(LINES, LINES[1:]):
            zlist.extend(a[0]+(b[0]-a[0])*k/5 for k in range(1, 6))
    else:
        zlist += [2, 4, 6, 8, 11, 12.26, 12.5]
    n = 48 if cab else 32
    car.paint.skin(([shell(i*tau/n, z if cab else -abs(z))[:2]+(z,)
                     for i in range(n)] for z in zlist), PEARL, flip=True)
    for s in SIDES:
        # The blue sweep tightens, then curls around the lower nose.
        for a, b, tint, depth in [(0, .255, BLUE, .015), (.255, .319, TURQUOISE, .015)]:
            def stripe(k, band):
                if cab and k > 2:
                    t = (k-2)/9.57
                    return side_point(s, 1.744-.53*t*t + band*(1-.85*t*t), k, depth)
                return side_point(s, 1.744+band, min(0, k), depth)[:2]+(k,)
            steps = [-12.48, 2]+([2+9.57*k/33 for k in range(1, 34)] if cab else [12.48])
            longitudinal_faces(car.paint, tint, s, steps, lambda z: stripe(z, a), lambda z: stripe(z, b))
        # Continuous dark ribbon. Flush, glossier individually framed panes.
        z0, z1 = -12.482, 3.064 if cab else 12.482
        def side(y, z, d=.017):
            return side_point(s, y, z if cab else min(0, z), d)[:2]+(z,)
        car.paint.skin(([side(2.369+j*.172, z) for j in range(7)]
                        for z in (z0, z1)), MASK, loop=False, caps=False, flip=s < 0)
        for k in range(6 if cab else 10):
            z = (k-4.5)*1.964
            pane(car.glass, side, s, z, 1.715, .779, .036, TINT)
        for z in ((-11.113, 2.651) if cab else (-11.113, 11.113)):
            # Conform the door to the tapered waist rather than inset a flat slab.
            for r, depth, tint, dy in [(.563, .036, SHADOW, 0), (.526, .048, PEARL, .04)]:
                car.paint.skin(([side(1.193+dy+i*(2.356-2*dy)/14, u, depth) for i in range(15)]
                                for u in (z-r, z+r)), tint, loop=False, caps=False, flip=s < 0)
            for r, y0, y1, tint in [(.526, 1.744, 1.999, BLUE), (.526, 2.002, 2.063, TURQUOISE)]:
                longitudinal_faces(car.paint, tint, s, (z-r, z+r),
                                   lambda u: side(y0, u, .055), lambda u: side(y1, u, .055))
            for d, w, h, col in [(.072, .684, .901, INK), (.085, .576, .789, TINT)]:
                pane(car.glass, side, s, z, w, h, d, col)
            car.steel.box(side(2.21, z+.32, .063), (.04, .127, .086), SHADOW)
            car.steel.box((s*1.614, 1.12, z), (.142, .065, 1.158), SHADOW)
        # Recess the bogies into wheel wells, then close the centre skirt.
        stop = 5.56 if cab else 6.78
        car.paint.box((s*1.253, .758, -.796 if cab else 0),
                      (.464, .678, 12.37 if cab else 13.74), SHADOW, .184, X)
        car.steel.box((s*1.503, .685, -.796 if cab else 0),
                      (.042, .185, 12.388 if cab else 13.745), SILVER, .083, X)
        for i in range(1, 6):
            car.paint.box((s*1.513, .684, -6.87+(stop+6.87)*i/6), (.041, .245, .026), BLACK)
        for z in (-8.561, 7.41 if cab else 8.561):
            car.paint.box((s*1.116, .892, z), (.264, .342, 3.538), INK, .117, X)
        for z in (-7.87, .32):
            for i in range(8):
                longitudinal_faces(car.steel, SHADOW, s, [z+.097*i, z+.097*i+.056],
                                   lambda u: side(1.144, u, .025), lambda u: side(1.42, u, .025))
    for end in (-1, 1):
        bogie(car, (7.41 if cab and end > 0 else 8.561)*end, 2.251)
        if not cab or end < 0:
            vestibule(car, 12.5*end, .30, True)
    for h, w, finish in [(3.818, 1.784, SHADOW), (3.944, 1.619, SILVER)]:
        car.paint.box((0, h, -4.756 if cab else 0), (w, .171, 6.482 if cab else 11.896), finish, .073)
    for z in (-6.648, -3.744):
        for k in range(11):
            car.steel.box((0, 4.04, z+k*.124), (1.283, .032, .053), SHADOW)


def power_car():
    car = Vehicle('Arrow', ICE)
    hull(car, True)
    windshield(car)
    headlamps(car)
    return car


def trailer():
    car = Vehicle('ArrowTrailer', ICE)
    hull(car, False)
    # Contact wire at 7.25 m above the road, rail top at .36 m.
    gear = car.part('Collector', car.steel.finish)
    for s in SIDES:
        for z in (6.47, 8.91):
            gear.cylinder((s*.529, 3.981, z), Y, .139, .419, INK, 9)
        gear.box((s*.53, 4.242, 7.653), (.127, .125, 2.812), SHADOW)
        gear.bar((s*.53, 4.28, 6.601), (s*.124, 5.546, 8.95), .109, BLACK)
        gear.bar((s*.13, 5.546, 8.95), (s*.452, 6.712, 6.71), .091, BLACK)
        gear.bar((s*.43, 4.273, 7.37), (s*.329, 5.543, 8.965), .056, SHADOW)
        gear.bar((s*.214, 5.488, 8.5), (s*.424, 6.68, 6.357), .051, SHADOW)
        gear.box((s*.43, 6.75, 6.541), (.091, .19, .704), BLACK)
    for z in (6.252, 6.827):
        gear.box((0, 6.85, z), (1.95, .08, .076), BLACK)
        for s in SIDES:
            gear.bar((s*.96, 6.852, z), (s*1.276, 6.69, z), .056, BLACK)
    return car

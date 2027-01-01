"""The valley express. A six-coupled Pacific, separate tender and clerestory coaches."""
from math import sin, cos, tau, sqrt, asin
from random import Random
from mesh import X, Y, Z, SIDES, Vehicle
from stock import bogie, vestibule, window

BLACK, IRON, ASH = 0x111820, 0x26313a, 0x424a50
STEEL, NICKEL, BRASS = 0x6c7376, 0xd5d6ca, 0xe3b667
RED, LAKE, GREEN = 0xba291e, 0x651d20, 0x124037
CREAM, INK, GLASS = 0xffe5ad, 0x080d12, 0x315361
RADIUS, STROKE, PITCH, ROD = .93, .36, 2.05, 3.38


def running_gear(loco):
    paint, bright = loco.paint, loco.steel
    paint.box((0, 1.48, 2.2), (1.26, .94, 10.32), BLACK)
    for z in (-1.71, 5.54, 7.04):
        r = .548 if z < 0 else .425
        paint.cylinder((0, r, z), X, .108, 1.72, IRON, 10)
        for side in SIDES:
            paint.cylinder((side*.76, r, z), X, r, .19, BLACK, 20)
            bright.cylinder((side*.853, r, z), X, r*.97, .059, STEEL, 20)
            paint.cylinder((side*.9, r, z), X, r*.83, .048, LAKE, 20)
            bright.cylinder((side*.927, r, z), X, .15, .095, STEEL, 10)
    for side in SIDES:
        paint.box((side*.9, .72, 6.29), (.11, .15, 2.54), IRON)
        paint.box((side*.94, 1.16, -1.9), (.17, .22, 2.43), IRON)
        paint.box((side*.94, 1, -.97), (.12, 1.36, .12), BLACK)
        for z in (1.03, 3.07):
            paint.box((side*.89, 1.52, z), (.23, .58, .29), BLACK)
            paint.bar((side*.88, .42, z), (side*.88, 1.85, z), .115, IRON)
        # Steam chest, guide rails and exposed piston sleeve.
        bright.cylinder((side*1.234, .93, 6.47), Z, .375, 1.03, IRON, 18, .047)
        for z in (5.983, 6.94):
            bright.cylinder((side*1.234, .93, z), Z, .38, .047, BRASS, 18, caps=False)
        paint.box((side*1.235, 1.443, 6.49), (.63, .48, 1.16), IRON, .095)
        for h in (.742, 1.118):
            bright.box((side*1.24, h, 5.39), (.142, .054, 1.43), STEEL)

    # All axle centres lie at the wheel radius. The crankpins are quartered.
    # The named local origins are also the rig joints used in rollingStock.ts.
    for k in range(3):
        wheels = loco.part('Drivers'+str(k), bright.finish, (0, RADIUS, k*PITCH))
        wheels.cylinder((0, 0, 0), X, .16, 1.96, IRON, 12)
        for side in SIDES:
            wheels.lathe((side*.76, 0, 0), X, [(-.087, .84), (-.087, RADIUS), (.087, RADIUS),
                                               (.087, .84), (-.087, .84)], STEEL, 32, False)
            wheels.lathe((side*.83, 0, 0), X, [(-.064, .777), (-.064, .86), (.064, .86),
                                               (.064, .777), (-.064, .777)], RED, 32, False)
            for i in range(16):
                a = i*tau/16
                wheels.bar((side*.805, .19*cos(a), .19*sin(a)),
                           (side*.805, .80*cos(a), .80*sin(a)), .115, RED, .085)
            wheels.cylinder((side*.817, 0, 0), X, .254, .228, LAKE, 18)
            wheels.cylinder((side*.95, 0, 0), X, .118, .082, NICKEL, 12)
            dy, dz = (STROKE, 0) if side > 0 else (0, STROKE)
            wheels.bar((side*.92, 0, 0), (side*.92, dy, dz), .106, RED, .31)
            wheels.cylinder((side*.987, dy, dz), X, .125, .236, ASH, 12)
            # Cast balance weights opposite each driving pin.
            a0 = tau/2 if side > 0 else tau*.75
            points = [(side*.912, r*cos(a0+j*tau/32), r*sin(a0+j*tau/32))
                      for r, indexes in ((.81, range(-4, 5)), (.55, range(4, -5, -1))) for j in indexes]
            wheels.face(points, LAKE, flip=side < 0)

    for side in SIDES:
        name = 'Right' if side > 0 else 'Left'
        dy, dz = (STROKE, 0) if side > 0 else (0, STROKE)
        crank = (0, RADIUS+dy, PITCH+dz)
        coupling = loco.part('Link'+name, bright.finish, crank)
        coupling.box((side*1.062, 0, 0), (.096, .152, 2*PITCH), NICKEL)
        coupling.box((side*1.112, 0, 0), (.019, .072, 2*PITCH), RED)
        for z in (-PITCH, 0, PITCH):
            coupling.cylinder((side*1.072, 0, z), X, .16, .133, NICKEL, 14)
            coupling.cylinder((side*1.151, 0, z), X, .089, .062, IRON, 10)
        rod = loco.part('MainRod'+name, bright.finish, crank)
        rod.tilt = asin(dy/ROD)
        rod.box((side*1.236, 0, ROD*.5), (.10, .182, ROD), NICKEL)
        rod.box((side*1.289, 0, ROD*.5), (.015, .064, ROD-.21), IRON)
        for z in (0, ROD):
            rod.cylinder((side*1.237, 0, z), X, .167, .183, NICKEL, 14)
            rod.cylinder((side*1.356, 0, z), X, .102, .089, BRASS, 10)
        slide = loco.part('Slide'+name, bright.finish, (0, RADIUS, crank[2]+sqrt(ROD*ROD-dy*dy)))
        slide.box((side*1.207, 0, 0), (.211, .318, .293), STEEL)
        slide.cylinder((side*1.233, 0, .51), Z, .087, 1.01, NICKEL, 10)


def number_plate(metal, at):
    # Raised digits, also readable on the oblique side of the cab.
    for x0, y0, x1, y1 in [(-.089, -.108, -.089, .108), (-.14, .052, -.09, .109),
                           (.04, .108, .115, .108), (.035, .108, .035, -.105),
                           (.035, -.105, .129, -.105), (.035, 0, .128, 0), (.128, 0, .128, -.105)]:
        metal.bar(at(x0, y0), at(x1, y1), .034, CREAM)


def smokebox(loco):
    p, b = loco.paint, loco.steel
    h = 2.926
    # Long tapered boiler, blued smoke box and bright tightening straps.
    b.lathe((0, h, 0), Z, [(-1.1, 1.089), (.3, 1.089), (1.46, 1.038),
                           (1.52, 1.015), (5.68, 1.015)], IRON, 36)
    p.cylinder((0, h, 6.47), Z, 1.061, 1.74, BLACK, 36, .047)
    for z, r in [(-.66, 1.106), (.37, 1.098), (1.59, 1.034), (2.90, 1.034), (4.26, 1.034), (5.57, 1.037)]:
        b.cylinder((0, h, z), Z, r, .054, BRASS, 36, caps=False)
    b.lathe((0, h, 0), Z, [(7.22, 1.04), (7.246, 1.086), (7.329, 1.086), (7.376, 1.027)],
            STEEL, 36, False)
    p.lathe((0, h, 0), Z, [(7.344, 1.04), (7.401, .943), (7.414, .908), (7.47, .772),
                          (7.503, .488), (7.51, .25)], IRON, 36)
    for z, r, w, colour in [(7.392, .959, .027, BRASS), (7.546, .316, .044, BRASS),
                             (7.578, .272, .032, RED), (7.6, .212, .027, LAKE)]:
        b.cylinder((0, h, z), Z, r, w, colour, 32)
    for i in range(16):
        a = i*tau/16
        b.cylinder((.851*cos(a), h+.851*sin(a), 7.459), Z, .046, .101, STEEL, 8)
    for j in (-1, 1):
        b.bar((-.927, h+j*.386, 7.52), (-.267, h+j*.386, 7.52), .106, ASH, .07)
    number_plate(b, lambda x, y: (x, h+y, 7.63))
    # Cast chimney with a flaring, hollow rim.
    b.lathe((0, 0, 6.42), Y, [(3.89, .503), (4.04, .403), (4.13, .29), (4.46, .28),
                              (4.84, .472), (4.99, .472), (5.03, .43), (5.03, .35), (4.60, .27)], BLACK, 24, False)
    b.cylinder((0, 4.894, 6.42), Y, .486, .091, BRASS, 24, caps=False)
    p.cylinder((0, 4.609, 6.42), Y, .278, .01, INK, 24)
    for z, r in [(1.06, .476), (3.81, .394)]:
        b.lathe((0, 0, z), Y, [(3.827, .63), (4.011, r*1.16), (4.091, r), (4.41, r),
                                 (4.536, r*.83), (4.588, r*.53), (4.614, .116)], IRON, 20)
        b.cylinder((0, 4.278, z), Y, r+.009, .051, BRASS, 20, caps=False)
    for x in (-.225, .225):
        b.cylinder((x, 4.184, .11), Y, .091, .504, BRASS, 12)
    # Bell and headlamp at the top of the door.
    b.lathe((0, 0, 5.012), Y, [(4.16, .223), (4.225, .169), (4.43, .115),
                              (4.482, .064)], BRASS, 14)
    for x in (-.24, .24):
        b.bar((x, 3.87, 5.01), (x, 4.567, 5.01), .063, ASH)
    b.box((0, 4.561, 5.01), (.525, .067, .086), ASH)
    for x, y, z, r in [(0, 3.975, 7.319, .306), (-1.185, 1.61, 7.557, .15), (1.185, 1.61, 7.557, .15)]:
        p.cylinder((x, y, z-.127), Z, r, .44, BLACK, 18, .035)
        b.cylinder((x, y, z+.10), Z, r*.885, .11, BRASS, 18)
        loco.lamp.cylinder((x, y, z+.161), Z, r*.697, .037, CREAM, 18, .012)


def platform(loco):
    p, b = loco.paint, loco.steel
    p.box((0, 2.034, 2.404), (2.886, .15, 8.76), BLACK)
    for side in SIDES:
        b.box((side*1.446, 2.04, 2.406), (.033, .072, 8.762), BRASS)
        b.bar((side*1.427, 2.042, 6.78), (side*1.427, 1.364, 7.316), .072, BRASS)
        p.bar((side*1.37, 2.044, 6.74), (side*1.37, 1.304, 7.316), .132, BLACK, .146)
        for z in (-.52, .55, 1.95, 3.4, 4.57, 5.89, 6.94):
            b.bar((side*.87, 3.34, z), (side*1.177, 3.34, z), .045, STEEL, sides=6)
        for y, r, tint in [(3.34, .036, BRASS), (2.425, .074, ASH), (2.255, .045, STEEL)]:
            b.cylinder((side*1.16, y, 2.913), Z, r, 7.96, tint, 8)
        for x in (1.246, 1.405):
            b.bar((side*x, 1.447, 6.68), (side*x, 2.713, 5.633), .073, STEEL, sides=7)
        for z in (6.881, -2.83):
            b.bar((side*1.386, .69, z), (side*1.386, 2.02, z), .054, STEEL)
            for y in (.756, 1.134, 1.51):
                b.box((side*1.407, y, z), (.284, .058, .47), IRON)
    # Split pilot and curved red buffer beam.
    p.box((0, 1.236, 7.38), (3.006, .351, .465), RED, .045)
    for side in SIDES:
        for y, depth in ((.278, 8.91), (1.099, 8.014)):
            b.bar((0, y, depth), (side*1.48, y, depth-.578), .125, IRON, .145)
        for i in range(8):
            x = side*(i+.47)*.181
            b.bar((x, .305, 8.91-.39*abs(x)), (x, 1.137, 8.014-.39*abs(x)), .082, STEEL)
        p.cylinder((side*.982, 1.233, 7.82), Z, .115, .49, BLACK, 12)
        b.cylinder((side*.982, 1.233, 8.073), Z, .235, .13, ASH, 16, .026)
    b.box((0, 1.14, 7.977), (.308, .288, .865), IRON)
    b.box((0, 1.14, 8.425), (.444, .28, .33), STEEL, .054)


def cab_and_tender(loco):
    p, b = loco.paint, loco.steel
    # A crowned roof with generous overhanging eaves.
    p.box((0, 2.782, -2.096), (2.862, 3.01, 2.69), GREEN, .17)
    section = [(1.633*cos(i*tau/32), 4.196+.474*sin(i*tau/32)) for i in range(17)]
    section += [(x, h-.108) for x, h in section[::-1]]
    p.skin(([(x, h, z) for x, h in section] for z in (-3.866, -.609)), BLACK)
    p.box((0, 4.685, -2.08), (1.419, .181, 1.201), IRON, .063)
    for side in SIDES:
        for z in (-2.912, -1.876, -1.162):
            window(loco, side, 1.43, 3.434, z, .65 if z > -2 else .627, 1.16, .131, GLASS, BRASS)
        b.box((side*1.44, 2.704, -2.094), (.044, .055, 2.65), BRASS)
        b.box((side*1.44, 1.818, -2.094), (.044, .049, 2.65), BRASS)
        b.box((side*1.44, 1.417, -2.094), (.044, .13, 2.686), RED)
        p.box((side*1.45, 2.269, -1.748), (.051, .413, .835), BRASS, .073, X)
        p.box((side*1.485, 2.269, -1.748), (.032, .343, .771), RED, .073, X)
        number_plate(b, lambda x, y: (side*1.52, 2.269+y*1.12, -1.748-side*x*1.19))
        for z in (-2.054, -1.442):
            b.cylinder((side*1.51, 2.27, z), X, .028, .032, BRASS, 8)
        for z in (-1.162, -1.876):
            b.box((side*1.478, 3.833, z), (.056, .039, .595), BRASS)
        b.cylinder((side*1.511, 2.42, -2.689), Y, .029, .281, BRASS, 7)
        for z in (-3.295, -2.522):
            p.box((side*1.462, 2.681, z), (.041, 2.63, .039), BLACK)
            b.cylinder((side*1.54, 2.512, z), Y, .028, 2.627, BRASS, 8)

    # The coal bunker and locomotive share the original 18 m slot.
    p.box((0, 1.04, -6.059), (2.927, .315, 4.996), IRON)
    for z in (-7.382, -4.834):
        bogie(loco, z, 1.274, .465)
    p.box((0, 2.044, -6.159), (2.856, 1.803, 4.762), GREEN, .107, Y)
    p.box((0, 3.022, -6.159), (2.705, .355, 4.743), BLACK, .107, Y)
    for side in SIDES:
        for h, tint, width in [(1.148, RED, .103), (1.517, BRASS, .044), (2.729, BRASS, .044)]:
            b.box((side*1.439, h, -6.159), (.037, width, 4.61), tint)
        for z in (-8.377, -3.935):
            b.box((side*1.439, 2.122, z), (.037, 1.256, .046), BRASS)
        p.box((side*1.387, 3.278, -6.146), (.071, .412, 4.366), IRON)
        for k in range(4):
            b.box((side*1.441, 3.297, -8.169+k*1.36), (.074, .44, .081), STEEL)
        # Lacquered wing emblem, geometry rather than a font or decal texture.
        for i in range(3):
            x, y = side*1.48, 2.301-.145*i
            for f in SIDES:
                b.bar((x, y-.084, -6.158), (x, y+.016, -6.158+f*(1.04-i*.23)), .034, BRASS, .074)
        p.cylinder((side*1.503, 2.149, -6.158), X, .228, .051, RED, 20)
        b.cylinder((side*1.54, 2.149, -6.158), X, .161, .051, BRASS, 20)
    rng = Random(16)
    for k in range(62):
        x, z = rng.uniform(-1.066, 1.066), rng.uniform(-7.96, -4.30)
        h = 3.46-.278*x*x-.056*(z+6.1)**2 + rng.uniform(-.061, .112)
        p.lathe((x, h, z), Y, [(-.47, .207), (.035, .311), (rng.uniform(.15, .279), .135)],
                rng.choice([BLACK, INK, 0x2a3338]), 5)
    p.box((0, 1.12, -3.565), (.664, .372, 1.486), IRON)
    p.box((0, 1.02, -9.023), (.561, .303, .983), IRON)


def steam_engine():
    train = Vehicle('Pacific', CREAM)
    running_gear(train)
    smokebox(train)
    platform(train)
    cab_and_tender(train)
    return train


def steam_coach():
    train = Vehicle('Saloon', CREAM)
    p, b = train.paint, train.steel
    for s in SIDES:
        bogie(train, s*6.92, 2.173)
        vestibule(train, s*10, .5)
    p.box((0, .994, 0), (2.772, .33, 19.963), BLACK)
    p.box((0, .635, 0), (2.075, .541, 8.076), IRON, .127)
    p.box((0, 2.32, 0), (3.05, 2.616, 20), GREEN, .154, Y)
    p.box((0, 2.893, 0), (3.081, 1.29, 19.958), CREAM, .174, Y)
    profile = [(1.572*cos(i*tau/32), 3.531+.552*sin(i*tau/32)) for i in range(17)]
    p.skin(([(x, h, z) for x, h in profile] for z in (-10.02, 10.02)), ASH)
    p.box((0, 4.045, 0), (1.377, .315, 18.98), IRON, .122)
    for z in (-7.55, -5, -2.49, 0, 2.49, 5, 7.55):
        p.cylinder((0, 4.255, z), Y, .187, .203, ASH, 8)
    for side in SIDES:
        for h in (1.24, 2.174, 3.544):
            b.box((side*1.546, h, 0), (.044, .043, 19.857), BRASS)
        for i in range(10):
            z = (i-4.5)*1.672
            window(train, side, 1.554, 2.885, z, 1.453, 1.01, .11, GLASS, BLACK)
            b.box((side*1.6, 3.065, z), (.03, .046, 1.395), STEEL)
        for z in (-9.12, 9.12):
            p.box((side*1.572, 2.329, z), (.071, 2.445, 1.211), GREEN)
            window(train, side, 1.604, 2.882, z, .837, .953, .091, GLASS, BRASS)
            b.box((side*1.494, .842, z), (.426, .071, 1.263), STEEL)
            for f in SIDES:
                b.cylinder((side*1.648, 1.984, z+f*.557), Y, .029, 1.84, BRASS, 6)
    return train

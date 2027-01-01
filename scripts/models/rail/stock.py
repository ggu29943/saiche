"""Shared rolling stock details, measured from rail top."""
from mesh import X, Y, Z, SIDES

FRAME, RUBBER, HUB, PLATE = 0x242930, 0x10131a, 0x596269, 0x919799


def bogie(vehicle, at, spread, r=.46):
    p, b = vehicle.paint, vehicle.steel
    p.box((0, .65, at), (1.743, .436, spread+.72), FRAME)
    for end in SIDES:
        z = at + spread*.5*end
        b.cylinder((0, r, z), X, .116, 2.195, HUB, 8)
        for s in SIDES:
            p.cylinder((s*.762, r, z), X, r, .164, RUBBER, 14)
            b.cylinder((s*.843, r, z), X, r*.897, .036, HUB, 14)
            b.cylinder((s*1.146, r, z), X, .168, .192, HUB, 10)
            b.cylinder((s*1.245, r, z), X, .092, .062, PLATE, 8)
    for s in SIDES:
        p.box((s*1.063, r+.094, at), (.189, .321, spread+.52), FRAME, .078, X, 1)
        p.box((s*1.068, .81, at), (.34, .33, spread*.43), RUBBER)
        for y in (.724, .884):
            b.box((s*1.241, y, at), (.083, .061, spread*.44), HUB)


def vestibule(vehicle, z, gap, modern=False):
    """One half of the gangway bellows, level with the opposing car."""
    p = vehicle.paint
    d = 1 if z > 0 else -1
    width, height, y = (2.894, 2.775, 2.208) if modern else (1.725, 2.759, 2.407)
    p.box((0, y, z+d*gap*.5), (width, height, gap+.04), RUBBER, .287)
    for f in (.25, .76):
        p.box((0, y, z+d*gap*f), (width+.096, height+.072, .067), FRAME, .312)
    p.box((0, .989, z+d*gap*.5), (.47, .35, gap+.035), FRAME)


def window(vehicle, s, x, y, z, w, h, r, colour, frame):
    """Vertical inset aperture with a rounded metal reveal."""
    vehicle.paint.box((s*x, y, z), (.048, h, w), frame, r, X)
    vehicle.glass.box((s*(x+.024), y, z), (.022, h-.113, w-.12), colour, r*.77, X)

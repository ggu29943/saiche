"""Articulated mountain locomotive, long coal tender and clerestory coaches."""
from math import sin, cos, tau
from random import Random
from mesh import X, Y, Z, SIDES, Vehicle
from stock import bogie, vestibule, window
from articulated import running_gear

INK, BLACK, IRON, ASH = 0x101419, 0x262a31, 0x40474f, 0x666d75
STEEL, NICKEL, BRASS = 0x92999c, 0xe0dfd2, 0xd5a461
RED, GREEN, CREAM, GLASS = 0x98231e, 0x124037, 0xffe5ad, 0x557386
BOILER_Y = 3.27

# One continuous stroke or several strokes per character. No runtime fonts.
LETTERS = {
    '4': ['60690383'],
    '0': ['107081887919080110'], '1': ['184940','1070'],
    'A': ['004980','1565'], 'P': ['00097988857404'], 'E': ['89090080','0565'],
    'X': ['0980','0089'], 'L': ['090080'], 'I': ['004080','094989','4940'],
    'N': ['00098089'],
}


def stencil(surf, text, at, height, colour, weight=.113):
    for i, char in enumerate(text):
        if char == ' ':
            continue
        x = i-(len(text)-1)/2
        for path in LETTERS[char]:
            pts = [at((x*.88+(int(u)-4)*.064)*height,(int(v)-4.5)*height/9)
                   for u,v in zip(path[::2],path[1::2])]
            for a,b in zip(pts,pts[1:]):
                surf.bar(a,b,weight*height,colour,weight*height)


def boiler(loco):
    p,b=loco.paint,loco.steel
    h=BOILER_Y
    # Long taper from the wide firebox down to the grey smokebox.
    p.lathe((0,h,0), Z, [(-10.015,1.376),(-9.545,1.43),(-5.55,1.43),(-3.313,1.32),
                         (-3.217,1.317),(1.926,1.317),(3.91,1.218),(6.14,1.218)], 0x4e5964, 48)
    p.box((0,2.347,-7.407),(2.88,1.381,4.532),IRON,.138)
    for z,r in [(-9.36,1.451),(-7.58,1.448),(-5.55,1.446),(-3.27,1.34),(-1.32,1.333),
                (.51,1.333),(1.917,1.336),(3.916,1.235),(5.872,1.24)]:
        b.cylinder((0,h,z),Z,r,.059,0x899295,48,caps=False)
    b.lathe((0,h,0),Z,[(5.908,1.22),(5.978,1.246),(9.097,1.246),(9.185,1.222)],
            0x747c82,40,caps=False)
    for z in (6.021,7.836,9.083):
        p.cylinder((0,h,z),Z,1.264,.057,IRON,40,caps=False)
    # Low paired stacks on a common saddle, sand boxes, steam dome and valves.
    p.box((0,4.482,6.871),(1.01,.222,1.769),IRON,.216,Y)
    for z in (6.48,7.259):
        b.lathe((0,0,z),Y,[(4.511,.421),(4.631,.324),(4.862,.36),(4.908,.392),
                            (4.968,.392),(4.968,.307),(4.645,.277)],BLACK,24,False)
        b.cylinder((0,4.921,z),Y,.407,.048,STEEL,24,caps=False)
        p.cylinder((0,4.63,z),Y,.28,.043,INK,24)
    for z,y,length in [(-2.09,4.549,1.62),(1.26,4.474,2.21),(4.482,4.363,1.49)]:
        p.box((0,y,z),(1.336,.726,length),IRON,.232,Y,3,.086)
        b.box((0,y+.289,z),(1.329,.036,length+.016),ASH,.229,Y)
        for a in (-.45,.45):
            b.box((a,y+.378,z),(.274,.123,.736),ASH,.063,Z)
            p.box((a,y+.421,z),(.295,.07,.765),BLACK,.03,Y)
    for z,r in [(-8.019,.279),(-7.39,.191),(-4.905,.322),(-.373,.425)]:
        p.lathe((0,0,z),Y,[(4.459,r*1.17),(4.667,r),(4.753,r),(4.819,.82*r),
                            (4.886,.39*r)],ASH,16)
    for x in (-.274,0,.274):
        b.cylinder((x,4.756,-6.33),Y,.097,.459,BRASS,12)
        b.cylinder((x,4.947,-6.33),Y,.143,.077,STEEL,10)
    # A long white-edged running board steps up over the steam pipes.
    for s in SIDES:
        for z1,z2,y in [(-9.921,-3.425,1.993),(-3.425,4.755,2.084),(5.687,9.217,2.389)]:
            m=(z1+z2)/2
            p.box((s*1.289,y,m),(.718,.138,z2-z1+.013),BLACK)
            b.box((s*1.649,y+.022,m),(.037,.044,z2-z1+.012),NICKEL)
        p.bar((s*1.292,2.084,4.755),(s*1.292,2.389,5.687),.717,BLACK,.147)
        b.bar((s*1.649,2.106,4.755),(s*1.649,2.411,5.687),.037,NICKEL,.045)
        # Pressure vessel bands and long parallel handrails, carried on stanchions.
        for y,x in [(3.682,1.541),(2.886,1.523)]:
            for z in (-9.335,-7.63,-5.66,-3.23,-1.42,.57,1.911,3.93,5.84,7.88,9.012):
                b.cylinder((s*(x-.163),y,z),X,.024,.382,STEEL,6,caps=False)
            b.cylinder((s*x,y,-.234),Z,.024,18.834,STEEL,8)
        for y,x,r,z1,z2,tint in [(2.326,1.463,.114,-7.98,1.25,ASH),
                                  (2.562,1.526,.068,-9.625,3.91,STEEL),
                                  (2.231,1.481,.061,1.24,4.79,IRON),
                                  (1.843,1.388,.112,-3.341,4.58,ASH)]:
            b.cylinder((s*x,y,(z1+z2)*.5),Z,r,z2-z1,tint,12)
            for i in range(int((z2-z1)/2.27)+1):
                b.cylinder((s*x,y,z1+.049+i*2.27),Z,r+.019,.08,BLACK,10,caps=False)
        # Feedwater check valve where the upper pipe turns into the barrel.
        b.cylinder((s*1.234,2.562,3.91),X,.092,.62,IRON,12)
        b.cylinder((s*1.512,2.563,3.91),Y,.132,.236,ASH,12,.027)
        b.cylinder((s*1.512,2.696,3.91),Y,.094,.053,BRASS,8)
        b.cylinder((s*1.286,2.231,4.79),X,.083,.476,IRON,12)
        for z in (-9.15,-6.871,-3.813,-.919,2.188):
            p.bar((s*1.112,1.674,z),(s*1.581,2.026,z),.097,IRON,.112)
        # Water feed and large, swept exhaust pipe between the two engines.
        for r,path in [(.115,[(-.207,1.532),(-.207,2.219),(.044,2.402),(1.37,2.402)]),
                       (.202,[(3.892,1.791),(4.318,1.798),(5.579,2.084),(7.698,2.084),
                                        (8.331,1.734),(9.56,1.734),(9.56,1.477)])]:
            for (z0,h0),(z1,h1) in zip(path,path[1:]):
                b.bar((s*1.398,h0,z0),(s*1.398,h1,z1),r*2,ASH,sides=12)
            for z,hp in path[1:-1]:
                b.cylinder((s*1.398,hp,z),Z,r+.024,.139,IRON,12)
        # Two riveted cheeks just in front of the cab.
        p.box((s*1.415,2.257,-7.16),(.135,1.214,4.59),ASH,.121,X)
        for i in range(24):
            z=-9.259+i*.184
            for h0 in (1.824,2.674):
                b.box((s*1.493,h0,z),(.028,.044,.044),STEEL)
        for i in range(7):
            z=-9.289+i*.712
            b.box((s*1.484,2.241,z),(.033,.937,.031),IRON)
        for zz in (-4.124, -1.811):
            p.cylinder((s*1.202,1.996,zz),Z,.209,1.738,IRON,14,.076)
            for d in (-.636,.636):
                b.cylinder((s*1.202,1.996,zz+d),Z,.222,.066,STEEL,14,caps=False)


def front(loco):
    p,b=loco.paint,loco.steel
    h=BOILER_Y
    # Crown of the bolted closure, raised hinge blocks, centre medallion.
    b.lathe((0,h,0),Z,[(9.123,1.243),(9.218,1.269),(9.295,1.269),(9.319,1.191)],STEEL,44,False)
    p.lathe((0,h,0),Z,[(9.265,1.211),(9.338,1.172),(9.349,1.078),
                        (9.403,1.025),(9.479,.805),(9.563,.484),(9.565,.184)],IRON,44)
    for i in range(20):
        a=i*tau/20
        b.cylinder((1.093*cos(a),h+1.093*sin(a),9.37), Z,.052,.143,STEEL,8)
        b.bar((.939*cos(a),h+.939*sin(a),9.436),(1.157*cos(a),h+1.157*sin(a),9.436),
              .066,BLACK,.057)
    for y in (-.113,.339):
        b.bar((-.989,h+y,9.495),(-.221,h+y,9.586),.101,ASH,.083)
    b.cylinder((0,h,9.579),Z,.26,.094,BRASS,24,.017)
    p.cylinder((0,h,9.637),Z,.22,.042,RED,22)
    stencil(b,'4014',lambda x,y:(x,h+y,9.669),.108,CREAM)
    # Main lamp, marker lamps and angled road-number boards.
    for x,y,z,r in [(0,4.007,9.607,.292),(-1.044,4.164,9.147,.104),(1.044,4.164,9.147,.104)]:
        p.cylinder((x,y,z-.122),Z,r,.478,BLACK,20,.032)
        b.cylinder((x,y,z+.096),Z,r*.963,.103,STEEL,20)
        p.cylinder((x,y,z+.165),Z,r*.828,.069,INK,20)
        loco.lamp.cylinder((x,y,z+.21),Z,r*.686,.038,CREAM,18,.012)
    for s in SIDES:
        x=s*.674
        b.bar((x*.79,4.186,8.966),(x,4.697,9.147),.074,STEEL)
        p.box((x,4.562,9.197),(1.074,.421,.223),BLACK,.039)
        stencil(b,'4014',lambda u,v:(x+u,4.562+v,9.324),.269,NICKEL)
        p.box((s*1.579,3.314,8.258),(.094,.386,1.008),BLACK,.039,X)
        stencil(b,'4014',lambda u,v:(s*1.642,3.314+v,8.258-s*u),.247,NICKEL)
    # Bell in the forward cradle.
    b.lathe((0,0,10.555),Y,[(2.735,.234),(2.796,.205),(2.971,.142),(3.074,.066)],BRASS,16)
    for s in SIDES:
        p.box((s*.262,2.893,10.557),(.069,.701,.089),BLACK)
    b.box((0,3.206,10.554),(.582,.092,.119),ASH)

    # Tall pump banks on the pilot deck, chunky American knuckle and slotted pilot.
    p.box((0,1.733,10.784),(3.191,.237,3.168),BLACK,.104,Y)
    p.box((0,1.164,12.176),(3.389,.419,.459),IRON,.093)
    b.box((0,1.36,12.396),(3.274,.059,.062),NICKEL)
    for s in SIDES:
        x=s*.796
        p.box((x,2.456,9.933),(1.071,1.426,1.097),BLACK,.113,Y)
        b.box((x,2.474,10.455),(.806,1.148,.111),IRON,.044)
        for k in range(7):
            b.box((x,2.086+k*.119,10.527),(.699,.052,.063),ASH)
        b.cylinder((s*1.388,2.335,10.077),Y,.145,.886,ASH,12,.043)
        for k in (10.599,11.274,11.949):
            b.cylinder((s*1.511,2.223,k),Y,.033,.954,STEEL,8)
        for y in (2.049,2.688):
            b.cylinder((s*1.511,y,11.261),Z,.032,1.413,STEEL,8)
            b.bar((s*1.511,y,11.954),(0,y,11.954),.056,STEEL,sides=8)
        b.bar((s*1.51,2.686,10.612),(s*1.62,3.218,9.212),.063,STEEL,sides=8)
        b.bar((s*1.529,3.22,9.2),(s*1.6,2.205,8.55),.063,STEEL,sides=8)
        for i in range(5):
            b.box((s*1.573,.436+i*.311,11.831),(.288,.062,.672),ASH)
        for x in (1.497,1.682):
            b.bar((s*x,.42,12.092),(s*x,2.432,11.91),.06,STEEL,sides=6)
        for y,z in [(.174,12.789),(.961,12.468)]:
            b.bar((0,y,z),(s*1.552,y,z-.436),.112,STEEL,.146)
        for i in range(10):
            x=s*(.086+.154*i)
            b.bar((x,.172,12.789-.281*abs(x)),(x,.981,12.468-.281*abs(x)),.078,IRON)
        p.box((s*.92,1.107,12.407),(.466,.149,.097),BLACK)
    b.box((0,1.052,12.445),(.36,.37,.64),0x665446,.063)
    b.box((-.062,1.084,12.783),(.514,.339,.331),0x665446,.055)
    p.box((.114,1.076,12.929),(.178,.112,.118),INK)


def cab(loco):
    p,b=loco.paint,loco.steel
    p.box((0,2.969,-11.062),(3.112,2.878,3.049),IRON,.081)
    p.box((0,1.561,-11.031),(3.149,.251,3.187),BLACK,.06)
    # Overhanging, slightly arched cab roof with two ventilator hatches.
    crown=[(1.714*cos(i*tau/32),4.221+.487*sin(i*tau/32)) for i in range(17)]
    crown += [(x,y-.12) for x,y in crown[::-1]]
    p.skin(([(x,y,z) for x,y in crown] for z in (-12.796,-9.355)),BLACK)
    for z in (-10.36,-11.72):
        p.box((0,4.637,z),(1.419,.214,.881),ASH,.073)
        p.box((0,4.746,z),(1.5,.074,.991),BLACK,.029)
    for s in SIDES:
        p.box((s*1.569,2.08,-11.136),(.061,.083,2.916),BLACK)
        p.box((s*1.568,2.918,-11.078),(.041,.074,2.969),ASH)
        p.box((s*1.574,4.091,-11.059),(.066,.129,2.972),BLACK)
        for z,w in [(-11.988,.705),(-11.077,.941),(-10.101,.814)]:
            window(loco,s,1.571,3.569,z,w,1.141,.081,GLASS,INK)
            b.box((s*1.619,4.011,z),(.049,.041,w-.072),STEEL)
            if z< -10.5:
                p.box((s*1.619,3.531,z),(.045,1.011,.048),IRON)
        p.box((s*1.643,4.187,-11.035),(.251,.047,2.91),BLACK)
        stencil(b,'4014',lambda u,v:(s*1.588,2.512+v,-11.077-s*u),.533,NICKEL)
        for z in (-12.447,-9.689):
            b.cylinder((s*1.629,2.805,z),Y,.029,2.535,STEEL,8)
        for k in range(4):
            p.box((s*1.468,.542+.341*k,-12.11),(.342,.059,.832),ASH)
        b.cylinder((s*1.522,1.249,-11.719),Y,.044,1.442,BLACK,8)
        b.cylinder((s*1.522,1.249,-12.507),Y,.044,1.442,BLACK,8)
        for y in (1.772,1.865,1.958):
            b.box((s*1.58,y,-10.755),(.072,.026,1.603),STEEL)
        p.cylinder((s*1.138,1.424,-8.851),Z,.277,2.633,BLACK,14,.076)
        for k in (-9.661,-7.981):
            b.cylinder((s*1.138,1.424,k),Z,.292,.084,ASH,14,caps=False)
    p.box((0,2.383,-12.913),(2.562,2.378,.849),INK,.1)
    b.box((0,1.068,-12.853),(.892,.331,1.59),ASH)


def tender(loco):
    p,b=loco.paint,loco.steel
    # A seven-axle tender. Pivot truck at the front, five fixed axles behind.
    z=-20.139
    p.box((0,1.301,z),(3.071,.378,13.695),BLACK,.062)
    p.box((0,2.612,z),(3.124,2.467,13.423),0x272e35,.212,Y,3)
    p.box((0,3.848,z),(3.167,.106,13.44),ASH,.201,Y)
    p.box((0,3.896,-16.022),(2.782,.182,5.344),INK,.087)
    for s in SIDES:
        x=s*1.573
        p.box((x,1.517,z),(.061,.143,13.285),ASH)
        p.box((x,3.604,z),(.047,.041,13.071),STEEL)
        for i in range(11):
            p.box((x,2.504,-26.384+1.248*i),(.036,1.946,.039),BLACK)
        stencil(b,'APEX LINE',lambda u,v:(s*1.642,2.596+v,z-s*u*1.42),.789,0xe2ded1,.115)
        p.box((s*1.355,4.04,-16.373),(.088,.542,6.12),IRON)
        for i in range(6):
            b.box((s*1.411,4.066,-13.483-i*1.17),(.074,.532,.074),ASH)
        for k in (-26.693,-26.131,-13.608):
            b.cylinder((s*1.659,2.476,k),Y,.026,2.815,STEEL,7)
        for k in range(10):
            b.cylinder((s*1.666,1.146+k*.299,-26.412),Z,.023,.604,STEEL,7)
    for k in (-25.015,-22.138):
        p.cylinder((0,3.932,k),Y,.511,.189,BLACK,16,.042)
        b.cylinder((0,4.04,k),Y,.553,.053,ASH,16)
    rng=Random(4014)
    for _ in range(94):
        x,k=rng.uniform(-1.103,1.103),rng.uniform(-19.109,-13.614)
        h=4.298-.168*x*x-.039*(k+16.36)**2+rng.uniform(-.085,.089)
        p.lathe((x,h,k),Y,[(-.53,.268),(.01,.429),(rng.uniform(.15,.313),.137)],
                rng.choice([BLACK,INK,0x242932,0x17191d]),5)
    p.box((0,1.073,-26.967),(.481,.321,1.21),IRON)
    b.box((0,1.087,-27.451),(.624,.391,.287),ASH,.036)


def steam_engine():
    loco=Vehicle('BigBoy',CREAM,rear_limit=-27.61,brightwork=(.41,.343))
    running_gear(loco)
    boiler(loco)
    front(loco)
    cab(loco)
    tender(loco)
    return loco
def steam_coach():
    BLACK, IRON, ASH, BRASS, STEEL, GLASS = 0x111820, 0x26313a, 0x424a50, 0xe3b667, 0x6c7376, 0x315361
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

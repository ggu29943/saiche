"""AL16. Original mountain express with two engines, a tender and clerestory cars."""
from math import sin, cos, tau
from random import Random
from mesh import X, Y, Z, SIDES, Vehicle
from stock import bogie, vestibule, window
from articulated import running_gear

INK, BLACK, IRON, ASH = 0x101419, 0x1e2329, 0x3e4650, 0x666e78
STEEL, NICKEL, BRASS = 0x939b9e, 0xdce0dc, 0xd3a666
GRAPHITE, GUNMETAL, CHARCOAL = 0x272c33, 0x414b56, 0x181c23
TRIM, CREAM, GLASS = 0x6f7a84, 0xffe5ad, 0x426076
CLASS = 'AL16'
BOILER_Y = 3.27

# One continuous stroke or several strokes per character. No runtime fonts.
LETTERS = {
    '6': ['7919080110708184731303'], '1': ['184940','1070'],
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
    # Deep enamel over the boiler jacket, bare iron at the firebox and flue.
    p.lathe((0,h,0), Z, [(-10.015,1.376),(-9.545,1.43),(-5.55,1.43),(-3.313,1.32),
                         (-3.217,1.317),(1.926,1.317),(3.91,1.218),(6.14,1.218)], GRAPHITE, 48)
    p.box((0,2.347,-7.407),(2.88,1.381,4.532),IRON,.138)
    for z,r in [(-9.36,1.451),(-7.58,1.448),(-5.55,1.446),(-3.27,1.34),(-1.32,1.333),
                (.51,1.333),(1.917,1.336),(3.916,1.235),(5.872,1.24)]:
        b.cylinder((0,h,z),Z,r,.058,TRIM,48,caps=False)
    b.lathe((0,h,0),Z,[(5.908,1.22),(5.978,1.246),(9.097,1.246),(9.185,1.222)],
            0x252a30,40,caps=False)
    for z in (6.021,7.836,9.083):
        p.cylinder((0,h,z),Z,1.264,.057,IRON,40,caps=False)
    # One bell-mouth chimney fed by both engine beds. Its axis matches
    # the plume anchor, with an inset dark throat below the rolled rim.
    p.lathe((0,0,6.87),Y,[(4.30,.756),(4.51,.707),(4.613,.519),(4.75,.452),
                          (4.952,.637),(5.004,.632),(5.004,.545),(4.712,.361)],BLACK,36,False)
    b.cylinder((0,4.95,6.87),Y,.646,.067,TRIM,36,caps=False)
    b.cylinder((0,4.635,6.87),Y,.498,.056,STEEL,36,caps=False)
    p.cylinder((0,4.655,6.87),Y,.391,.119,INK,24)
    for z,base,r in [(-2.56,4.587,.635),(.6,4.571,.722),(4.184,4.479,.534)]:
        p.lathe((0,base,z),Y,[(-.247,r*1.27),(-.003,r*1.16),(.127,r),(.263,r),
                               (.355,r*.91),(.445,r*.62),(.482,r*.27)],GUNMETAL,24)
        b.cylinder((0,base+.176,z),Y,r+.018,.056,TRIM,24,caps=False)
        b.cylinder((0,base+.475,z),Y,r*.35,.063,TRIM,20,.012)
    for z,r in [(-8.019,.279),(-7.39,.191),(-4.905,.322)]:
        p.lathe((0,0,z),Y,[(4.459,r*1.17),(4.667,r),(4.753,r),(4.819,.82*r),
                            (4.886,.39*r)],ASH,16)
    for x in (-.274,0,.274):
        b.cylinder((x,4.756,-6.33),Y,.097,.459,BRASS,12)
        b.cylinder((x,4.947,-6.33),Y,.143,.077,STEEL,10)
    # Brass-edged walkways step up over the steam pipes.
    for s in SIDES:
        for z1,z2,y in [(-9.921,-3.425,1.993),(-3.425,4.755,2.084),(5.687,9.217,2.389)]:
            m=(z1+z2)/2
            p.box((s*1.289,y,m),(.718,.138,z2-z1+.013),BLACK)
            b.box((s*1.649,y+.022,m),(.037,.044,z2-z1+.012),TRIM)
        p.bar((s*1.292,2.084,4.755),(s*1.292,2.389,5.687),.717,BLACK,.147)
        b.bar((s*1.649,2.106,4.755),(s*1.649,2.411,5.687),.037,TRIM,.045)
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
        p.box((s*1.415,2.257,-7.16),(.135,1.214,4.59),CHARCOAL,.121,X)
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


def deflector(loco, s):
    """A folded smoke lifter with an upswept leading edge and bright steel piping."""
    p,b = loco.paint,loco.steel
    shape = [(2.736,5.152),(4.132,5.794),(4.442,6.326),(4.442,8.630),
             (4.244,9.118),(3.452,9.804),(2.716,9.576),(2.596,9.152),(2.596,5.554)]

    def wing(y,z,d=0.):
        return (s*(1.765-.063*(y-2.596)-.199*max(0.,z-8.63)+d),y,z)

    # Two panels meeting at the bend keep the face planar at the nose.
    back = shape[:4]+[(2.596,8.630)]+shape[-1:]
    turn = shape[3:-1]+[(2.596,8.630)]
    for panel in (back, turn):
        p.skin(([wing(y,z,d) for y,z in panel] for d in (-.064,0)),GUNMETAL,
               flip=s<0,smooth=False)
    for (y,z),(v,w) in zip(shape,shape[1:]+shape[:1]):
        b.bar(wing(y,z,.007),wing(v,w,.007),.032,STEEL,sides=6)
    for z in (6.229,7.392,8.494):
        for y in (2.738,4.062):
            b.bar((s*1.014,y,z),wing(y,z,-.042),.079,IRON)
            b.cylinder(wing(y,z,.015),X,.044,.045,BRASS,8)
    # Hand-drawn racing slashes on both wind wings, pitched forwards.
    for i in range(3):
        z = 6.674+.476*i
        b.face([wing(y,w,.021) for y,w in [(3.12,z),(3.12,z+.324),(3.938,z+.753),(3.938,z+.429)]],
               STEEL if i!=1 else NICKEL,flip=s>0)
    for h in (2.841,2.932):
        b.bar(wing(h,5.546,.013),wing(h,8.63,.013),.034,TRIM,.032)
        b.bar(wing(h,8.63,.013),wing(h+.193,9.48,.013),.034,TRIM,.032)


def front(loco):
    p,b = loco.paint,loco.steel
    h = BOILER_Y
    # Concentric bronze sealing ring and a shallow, ribbed iron door.
    b.lathe((0,h,0),Z,[(9.132,1.243),(9.206,1.283),(9.342,1.283),
                        (9.371,1.192),(9.352,1.116)],IRON,48,False)
    p.lathe((0,h,0),Z,[(9.246,1.219),(9.362,1.163),(9.382,1.026),
                        (9.402,.986),(9.478,.884),(9.508,.571)],BLACK,48)
    for z,r,d,tint in [(9.386,1.037,.033,STEEL),(9.489,.814,.029,ASH)]:
        b.lathe((0,h,0),Z,[(z,r+d),(z+.037,r+d),(z+.037,r),(z,r)],tint,40,False)
    for i in range(16):
        a = (i+.5)*tau/16
        b.cylinder((1.103*cos(a),h+1.103*sin(a),9.381),Z,.048,.106,STEEL,8)
        if i%2==1:
            b.bar((.811*cos(a),h+.811*sin(a),9.5),(1.1*cos(a),h+1.1*sin(a),9.467),
                  .073,ASH,.062)
    for y in (-.264,.264):
        b.bar((.356,h+y,9.56),(1.16,h+y,9.466),.098,STEEL,.078)
        b.cylinder((1.145,h+y,9.424),Y,.072,.196,STEEL,12)
    b.cylinder((0,h,9.556),Z,.481,.111,BRASS,32,.028)
    p.cylinder((0,h,9.62),Z,.409,.051,CHARCOAL,28)
    for i in range(3):
        x = (i-1)*.188
        b.face([(x+u,h+v,9.652) for u,v in [(-.132,-.169),(-.013,-.169),
                                             (.132,.169),(.013,.169)]],BRASS)
    # One elevated inspection lamp, two small pilot lights.
    p.box((0,4.38,9.382),(.764,.208,.926),BLACK,.083,Y)
    for x,y,z,r in [(0,4.688,9.398,.361),(-1.217,2.236,11.238,.139),
                    (1.217,2.236,11.238,.139)]:
        p.cylinder((x,y,z-.122),Z,r,.57,BLACK,26,.041)
        b.cylinder((x,y,z+.117),Z,r*1.032,.109,BRASS,26)
        p.cylinder((x,y,z+.19),Z,r*.889,.069,INK,24)
        loco.lamp.cylinder((x,y,z+.231),Z,r*.769,.059,CREAM,24,.02)
        if x:
            b.cylinder((x,1.981,z),Y,.069,.298,IRON,12)
    for s in SIDES:
        deflector(loco,s)

    # Wide chevron pilot deck, two short intake banks and a central plate.
    p.box((0,1.756,10.763),(3.196,.214,3.189),BLACK,.143,Y)
    p.box((0,1.178,12.154),(3.421,.44,.497),GUNMETAL,.082)
    b.box((0,1.379,12.396),(3.346,.051,.071),TRIM)
    p.box((0,2.151,11.204),(1.528,.598,.206),CHARCOAL,.088)
    b.box((0,2.151,11.288),(1.477,.534,.076),BRASS,.069)
    p.box((0,2.151,11.33),(1.425,.464,.062),BLACK,.059)
    stencil(b,CLASS,lambda x,y:(x,2.151+y,11.376),.361,NICKEL)
    for s in SIDES:
        x=s*.792
        b.cylinder((s*1.238,2.282,10.075),Y,.209,.897,IRON,16,.052)
        for y in (2.11,2.523):
            b.cylinder((s*1.238,y,10.075),Y,.217,.048,TRIM,16,caps=False)
        p.box((s*.594,2.134,9.965),(.892,.773,1.272),CHARCOAL,.125,Y)
        for k in range(5):
            b.box((s*.594,1.971+k*.102,10.614),(.677,.034,.062),ASH)
        b.bar((x,1.756,11.36),(x,1.312,12.128),.089,IRON)
        for k in (10.349,11.84):
            b.cylinder((s*1.505,2.152,k),Y,.034,.671,STEEL,8)
        b.cylinder((s*1.505,2.476,11.093),Z,.043,1.531,TRIM,8)
        b.bar((s*1.505,2.476,10.349),(s*1.692,2.961,9.423),.068,TRIM,sides=8)
        for i in range(5):
            b.box((s*1.553,.414+i*.318,11.847),(.305,.073,.692),ASH)
        for x in (1.515,1.675):
            b.bar((s*x,.42,12.092),(s*x,2.432,11.91),.06,STEEL,sides=6)
        for y,z in [(.174,12.789),(.961,12.468)]:
            b.bar((0,y,z),(s*1.552,y,z-.436),.112,TRIM,.146)
        for i in range(9):
            x=s*(.091+.165*i)
            b.bar((x,.172,12.789-.281*abs(x)),(x,.981,12.468-.281*abs(x)),.084,CHARCOAL)
        p.box((s*.92,1.107,12.407),(.466,.149,.097),BLACK)
    b.box((0,1.052,12.445),(.36,.37,.64),0x665446,.063)
    b.box((-.062,1.084,12.783),(.514,.339,.331),0x665446,.055)
    p.box((.114,1.076,12.929),(.178,.112,.118),INK)


def cab(loco):
    p,b = loco.paint,loco.steel
    # Faceted storm cab under a shallow overhanging steel-edged roof.
    cross = [(1.564,1.497),(1.564,4.134),(1.317,4.433),(.851,4.532)]
    outline = cross+[(-x,y) for x,y in reversed(cross)]
    p.skin(([(x,y,z) for x,y in outline] for z in (-12.663,-9.536)),GRAPHITE,smooth=False)
    p.box((0,1.529,-11.032),(3.163,.258,3.229),BLACK,.058)
    arch = [(1.732,4.147),(1.682,4.36),(1.379,4.569),(.749,4.683)]
    arc = arch+[(-x,y) for x,y in reversed(arch)]
    roof = arc+[(x,y-.126) for x,y in arc[::-1]]
    p.skin(([(x,y,z) for x,y in roof] for z in (-12.932,-9.21)),CHARCOAL,smooth=False)
    p.box((0,4.703,-11.096),(1.396,.323,2.143),CHARCOAL,.141)
    b.box((0,4.863,-11.096),(1.479,.093,2.225),IRON,.041)
    for s in SIDES:
        b.box((s*1.726,4.169,-11.06),(.05,.053,3.758),TRIM)
        for k in range(8):
            p.box((s*.704,4.742,-11.956+k*.237),(.035,.125,.113),INK)
        # Broad, arched side lights in two metal frames with a fixed transom.
        for z,w in [(-11.824,1.222),(-10.344,1.434)]:
            p.box((s*1.572,3.54,z),(.064,1.235,w),CHARCOAL,.213,X,4)
            b.box((s*1.613,3.54,z),(.035,1.154,w-.087),TRIM,.194,X,4)
            window(loco,s,1.635,3.538,z,w-.151,1.098,.174,GLASS,INK)
            p.box((s*1.671,3.767,z),(.038,.049,w-.224),CHARCOAL)
            if z < -11:
                b.box((s*1.67,3.43,z),(.041,.703,.044),TRIM)
        for dx, height, colour in [(0.,.733,BRASS),(.028,.644,CHARCOAL)]:
            p.box((s*(1.59+dx),2.469,-11.081),(.053,height,2.072-2*dx),colour,.139,X,3)
        stencil(b,CLASS,lambda u,v:(s*1.659,2.46+v,-11.081-s*u),.457,NICKEL)
        for y in (1.822,1.943,2.937):
            b.box((s*1.573,y,-11.098),(.032,.046,3.125),TRIM)
        for z in (-12.497,-9.647):
            b.cylinder((s*1.632,2.802,z),Y,.031,2.534,TRIM,10)
        for k in range(4):
            p.box((s*1.468,.542+.341*k,-12.11),(.342,.059,.832),ASH)
        for z in (-11.719,-12.507):
            b.cylinder((s*1.522,1.249,z),Y,.044,1.442,BLACK,8)
        p.cylinder((s*1.138,1.424,-8.851),Z,.277,2.633,BLACK,14,.076)
        for k in (-9.661,-7.981):
            b.cylinder((s*1.138,1.424,k),Z,.292,.084,ASH,14,caps=False)
        for z in (-12.682,-9.522):
            b.box((s*1.362,3.932,z),(.31,.662,.054),TRIM,.091,Z)
            loco.glass.box((s*1.362,3.932,z),(.253,.599,.069),GLASS,.075,Z)
    p.box((0,2.383,-12.913),(2.562,2.378,.849),INK,.1)
    b.box((0,1.068,-12.853),(.892,.331,1.59),ASH)


def tender(loco):
    p,b=loco.paint,loco.steel
    # A seven-axle tender. Pivot truck at the front, five fixed axles behind.
    z=-20.139
    p.box((0,1.301,z),(3.071,.378,13.695),BLACK,.062)
    p.box((0,2.612,z),(3.124,2.467,13.423),GRAPHITE,.212,Y,3)
    p.box((0,3.848,z),(3.167,.106,13.44),CHARCOAL,.201,Y)
    p.box((0,3.896,-16.022),(2.782,.182,5.344),INK,.087)
    for s in SIDES:
        x=s*1.573
        p.box((x,1.517,z),(.061,.143,13.285),GUNMETAL)
        for y in (1.649,1.803,3.585):
            b.box((x,y,z),(.047,.039,13.071),TRIM)
        for i in range(11):
            p.box((x,2.68,-26.384+1.248*i),(.036,1.67,.039),CHARCOAL)
        b.box((s*1.595,2.671,z),(.048,1.356,9.637),TRIM,.46,X,4)
        p.box((s*1.616,2.671,z),(.038,1.276,9.54),CHARCOAL,.426,X,4)
        for end in SIDES:
            b.box((s*1.614,2.67,z+end*5.512),(.029,.049,1.438),TRIM)
        stencil(b,'APEX LINE',lambda u,v:(s*1.674,2.654+v,z-s*u*1.226),.805,NICKEL,.114)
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
    rng=Random(1608)
    for _ in range(94):
        x,k=rng.uniform(-1.103,1.103),rng.uniform(-19.109,-13.614)
        h=4.298-.168*x*x-.039*(k+16.36)**2+rng.uniform(-.085,.089)
        p.lathe((x,h,k),Y,[(-.53,.268),(.01,.429),(rng.uniform(.15,.313),.137)],
                rng.choice([BLACK,INK,0x242932,0x17191d]),5)
    p.box((0,1.073,-26.967),(.481,.321,1.21),IRON)
    b.box((0,1.087,-27.451),(.624,.391,.287),ASH,.036)


def steam_engine():
    loco=Vehicle(CLASS,CREAM,rear_limit=-27.61,brightwork=(.41,.343))
    running_gear(loco)
    boiler(loco)
    front(loco)
    cab(loco)
    tender(loco)
    return loco


def steam_coach():
    BLACK, IRON, ASH, RIM, STEEL, GLASS = 0x111820, 0x26313a, 0x424a50, 0x91989c, 0x6c7376, 0x35495a
    train = Vehicle('Saloon', CREAM)
    p, b = train.paint, train.steel
    for s in SIDES:
        bogie(train, s*6.92, 2.173)
        vestibule(train, s*10, .5)
    p.box((0, .994, 0), (2.772, .33, 19.963), BLACK)
    p.box((0, .635, 0), (2.075, .541, 8.076), IRON, .127)
    p.box((0, 2.32, 0), (3.05, 2.616, 20), GRAPHITE, .154, Y)
    p.box((0, 2.893, 0), (3.081, 1.29, 19.958), 0xc7c8c2, .174, Y)
    profile = [(1.572*cos(i*tau/32), 3.531+.552*sin(i*tau/32)) for i in range(17)]
    p.skin(([(x, h, z) for x, h in profile] for z in (-10.02, 10.02)), ASH)
    p.box((0, 4.045, 0), (1.377, .315, 18.98), IRON, .122)
    for z in (-7.55, -5, -2.49, 0, 2.49, 5, 7.55):
        p.cylinder((0, 4.255, z), Y, .187, .203, ASH, 8)
    for side in SIDES:
        for h in (1.24, 2.174, 3.544):
            b.box((side*1.546, h, 0), (.044, .043, 19.857), RIM)
        for i in range(10):
            z = (i-4.5)*1.672
            window(train, side, 1.554, 2.885, z, 1.453, 1.01, .11, GLASS, BLACK)
            b.box((side*1.6, 3.065, z), (.03, .046, 1.395), STEEL)
        for z in (-9.12, 9.12):
            p.box((side*1.572, 2.329, z), (.071, 2.445, 1.211), GRAPHITE)
            window(train, side, 1.604, 2.882, z, .837, .953, .091, GLASS, RIM)
            b.box((side*1.494, .842, z), (.426, .071, 1.263), STEEL)
            for f in SIDES:
                b.cylinder((side*1.648, 1.984, z+f*.557), Y, .029, 1.84, RIM, 6)
    return train

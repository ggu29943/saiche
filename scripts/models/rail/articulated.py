"""Running gear of a 4-8-8-4, viewed in the straight track's local axes.

Centres in metres from the engine datum. Both frames have a 68-inch
driving wheel, a 32-inch stroke and a main rod on the second axle from
the back. The two engines are quartered internally, not locked together.
"""
from math import asin, atan2, cos, hypot, sin, sqrt, tau
from mesh import X, Y, Z, SIDES

SOOT, DARK, WEB = 0x15181c, 0x33383d, 0x363f49
RIM, STEEL, PLATE = 0xbcbcb2, 0x818b91, 0xd7d3c4
OIL, BRONZE = 0x2d302f, 0xaa8250
R = .8636
PIN = .4064
PITCH = 1.8288
ROD = 3.81
# Four axles per engine bed. Set the two cranks independently at rest.
ENGINES = [('Rear', -4.81, tau*.20, .235, 1.015),
           ('Front', 3.48, -tau*.10, 9.536, 1.53)]
LEADING = (8.608, 11.088)
TRAILING = (-10.632, -8.696)
# Wheelset name, tread radius, axle stations, frame centre and spring seat.
CARRYING = [('Leading', .4572, LEADING, 9.848, 1.04),
            ('Trailing', .5334, TRAILING, -9.686, 1.26)]
TENDER = (-15.092, -17.046, -19.806, -21.258, -22.710, -24.162, -25.614)


def wheel_pair(loco, label, radius, centres, phases=None):
    angles = phases or [0]*len(centres)
    pair = loco.part(label+'0', loco.steel.finish, (0, radius, centres[0]))
    pair.tilt = angles[0]
    for i, z in enumerate(centres[1:], 1):
        pair.instances.append((label+str(i), (0, radius, z), angles[i]))
    return pair


def cast_web(pair, side, a):
    # Bridge the holes with solid webs. Each recess has a rolled lip and
    # a real opening, so light can pass through the moving wheel.
    def point(x, u, v):
        return (side*x, u*cos(a)-v*sin(a), v*cos(a)+u*sin(a))

    def perimeter():
        for r, angle in [(.754,0),(.754,1),(.526,1),(.29,1),(.29,0),(.29,-1),(.526,-1),(.754,-1)]:
            yield point(.855, r*cos(tau*angle/24), r*sin(tau*angle/24))

    def opening(x, size):
        return [point(x, .536+.15*size*cos(i*tau/8), .098*size*sin(i*tau/8)) for i in range(8)]

    outer = pair.add(perimeter(), WEB)
    for ring, colour in [(opening(.86, 1), WEB), (opening(.837,.84), STEEL), (opening(.744,.84), SOOT)]:
        inner = pair.add(ring, colour)
        for j in range(8):
            pair.polygon([outer[j-1],outer[j],inner[j],inner[j-1]], flip=side < 0)
        outer = inner


def driving_box(loco, x, z):
    # Driving wheels have their rods outside. Fit a split bearing inside each
    # wheel, with its bronze bush facing the centre of the engine bed.
    p, b = loco.paint, loco.steel
    side = 1 if x > 0 else -1
    p.box((x,R+.007,z),(.288,.41,.408),WEB,.073,X)
    b.cylinder((side*.342,R,z),X,.178,.044,STEEL,14)
    b.cylinder((side*.319,R,z),X,.142,.027,BRONZE,14)
    # Pedestal jaws straddle the box. A removable keeper and oil sump hang below.
    for d in SIDES:
        k = z+d*.239
        p.box((x,R+.045,k),(.266,.522,.072),DARK)
        b.box((x,R-.15,k),(.301,.079,.105),WEB)
        b.cylinder((x,R-.288,k),Y,.036,.046,STEEL,6)
    b.box((x,R-.24,z),(.265,.069,.569),WEB,.021,X,1)
    b.box((x,R-.282,z),(.182,.046,.303),STEEL,.025,Y,1)
    b.cylinder((x,R-.312,z),Y,.039,.026,DARK,6)


def drivers(loco):
    centres = [z+i*PITCH for _,z,*_ in ENGINES for i in (-1,0,1,2)]
    phases = [phase for _,_,phase,*_ in ENGINES for _ in range(4)]
    pair = wheel_pair(loco, 'Drivers', R, centres, phases)
    pair.cylinder((0, 0, 0), X, .114, 1.661, STEEL, 12, caps=False)
    for side in SIDES:
        pair.cylinder((side*.285,0,0),X,.135,.044,WEB,12)
        pair.cylinder((side*.667,0,0),X,.178,.061,DARK,12)
        for z in centres:
            driving_box(loco, side*.49, z)
        pair.lathe((side*.76, 0, 0), X, [(-.088,.767),(-.088,R),(.088,R),(.088,.767),
                                          (-.088,.767)], RIM, 40, False)
        pair.lathe((side*.805, 0, 0), X, [(-.068,.733),(-.068,.80),(.068,.80),
                                           (.068,.733),(-.068,.733)], DARK, 32, False)
        phase = 0 if side > 0 else tau/4
        for k in range(12):
            cast_web(pair, side, phase+k*tau/12)
        # Cast crescent opposite the pin. An inset on the web catches grazing light.
        pair.skin(([(side*x, r*cos(a), r*sin(a)) for x, r in
                    ((.848,.764),(.902,.764),(.902,.474),(.848,.474))]
                   for a in (phase+tau*(.5+i/48) for i in range(-7,8))), DARK, smooth=False, flip=side>0)
        pair.cylinder((side*.839,0,0), X, .307, .106, WEB, 18, .02)
        pair.cylinder((side*.91,0,0), X, .131, .063, STEEL, 14, .012)
        dy, dz = PIN*cos(phase), PIN*sin(phase)
        pair.bar((side*.884,0,0), (side*.884,dy,dz), .083, WEB, .33)
        pair.cylinder((side*.972,dy,dz), X, .14, .231, WEB, 16)
        pair.cylinder((side*.984,dy,dz), X, .097, .27, RIM, 12)


def carrying_axle(pair, radius, journal):
    # Turned axle, collars and inner wheel webs rotate as a single wheelset.
    # The narrower journals continue through the backs of the fixed boxes.
    profile = [(.415,.101),(.525,.121),(.57,.152),(.627,.152),(.656,.188),
               (.711,.188),(.738,.096),(journal+.041,.096)]
    pair.lathe((0,0,0), X, [(-x,r) for x,r in reversed(profile)] + profile, STEEL, 12, False)
    for s in SIDES:
        pair.cylinder((s*.581,0,0), X, .162,.034,RIM,12,caps=False)
        pair.cylinder((s*.653,0,0), X, .207,.067,WEB,16,.012)
        pair.cylinder((s*.76,0,0), X, radius, .167, STEEL, 20)
        pair.cylinder((s*.847,0,0), X, radius-.037, .043, DARK, 20)
        pair.cylinder((s*.869,0,0), X, radius-.132, .039, WEB, 16)
        pair.cylinder((s*.676,0,0), X, radius-.052,.027,DARK,20)
        pair.cylinder((s*.887,0,0), X, .166,.053,STEEL,14,.009)
        for i in range(8):
            y, z = .246*cos(i*tau/8), .246*sin(i*tau/8)
            # The shallow dark recesses sit on the web. Only their outer faces show.
            pair.face(((s*.89, y+.065*cos(j*tau/6), z+.065*sin(j*tau/6)) for j in range(6)),
                      SOOT, flip=s < 0)


def axle_box(loco, side, x, y, z):
    p, b = loco.paint, loco.steel
    # Dust sleeve, cast journal box, retaining strap and bolted inspection cover.
    b.cylinder((side*(x+.9)/2,y,z), X, .135,x-.9,SOOT,12,caps=False)
    p.box((side*(x+.04),y+.015,z),(.208,.36,.352),WEB,.062,X)
    for sign in SIDES:
        b.box((side*(x+.057),y+.029,z+sign*.197),(.139,.426,.052),DARK)
    b.box((side*(x+.051),y-.18,z),(.165,.048,.458),STEEL)
    b.box((side*(x+.026),y+.238,z),(.195,.099,.473),WEB)
    b.cylinder((side*(x+.153),y,z),X,.143,.04,STEEL,14,.008)
    p.cylinder((side*(x+.179),y,z),X,.105,.033,DARK,14,.008)
    b.cylinder((side*(x+.197),y,z),X,.064,.014,STEEL,10)
    for i in range(4):
        a = tau*(i+.5)/4
        b.cylinder((side*(x+.175),y+.119*cos(a),z+.119*sin(a)),X,.014,.024,RIM,6)


def truck_frame(loco, r, axles):
    p, b = loco.paint, loco.steel
    mid = sum(axles)/2
    # The transverse bolster carries the pivot between the two axles. The
    # inboard longitudinals arch over the axle shafts, leaving them free to roll.
    p.box((0,r+.063,mid),(2.086,.254,.446),WEB,.051,X)
    p.cylinder((0,r+.214,mid),Y,.29,.495,DARK,16)
    b.cylinder((0,r-.086,mid),Y,.239,.067,STEEL,16,.011)
    b.cylinder((0,r-.132,mid),Y,.127,.054,WEB,12)
    for side in SIDES:
        x = side*.43
        p.box((x,r+.092,mid),(.155,.224,.592),WEB)
        for z in axles:
            sign = 1 if z > mid else -1
            b.bar((x,r+.103,mid+sign*.19),(x,r+.27,z-sign*.21),.156,WEB,.17)
            p.box((x,r+.276,z),(.156,.17,.506),WEB,.045,X)
            # Brake hangers and their cross-shaft lie inboard of the treads.
            k = z-sign*(r+.091)
            b.bar((x,r+.286,z),(x,r-.054,k),.058,STEEL,.077)
            p.box((side*.647,r-.015,k),(.11,.272,.108),SOOT,.032,X)
            b.bar((side*.317,r-.064,k),(side*.191,r-.08,mid),.044,STEEL,sides=6)
    for z in axles:
        sign = 1 if z > mid else -1
        p.box((0,r+.3,z+sign*.183),(1.017,.146,.129),DARK)
        b.cylinder((0,r-.057,z-sign*(r+.091)),X,.044,1.269,STEEL,8,caps=False)


def trucks(loco):
    paint, metal = loco.paint, loco.steel
    for label, radius, axles, *_ in [*CARRYING, ('TenderWheel',.5334,TENDER)]:
        pair = wheel_pair(loco, label, radius, axles)
        x = 1.104 if label == 'TenderWheel' else .994
        carrying_axle(pair, radius, x)
        if label != 'TenderWheel':
            truck_frame(loco, radius, axles)
        for side in SIDES:
            for z in axles:
                axle_box(loco, side, x, radius, z)
            if label != 'TenderWheel':
                length = axles[-1]-axles[0]
                paint.box((side*x, radius+.09, sum(axles)/2), (.128,.148,length+.56), DARK)
                for s in SIDES:
                    metal.bar((side*x,radius+.136, sum(axles)/2+s*.48),
                              (side*x,radius+.307, axles[int(s>0)]), .092, STEEL)
                for i in range(3):
                    paint.box((side*x,radius+.28+i*.055,sum(axles)/2),(.176,.038,1.07+i*.126),WEB)
    for z, w, h in [(-16.07,3.364,.91),(-22.71,6.964,1.01)]:
        for s in SIDES:
            paint.box((s*1.12,h,z),(.261,.354,w),DARK,.115,X)
            paint.box((s*1.117,.66,z),(.104,.209,w),WEB)
            for k in range(round(w/1.45)):
                centre=z-w*.5+.644+1.44*k
                paint.box((s*1.251,h,centre),(.022,.169,.797),SOOT,.077,X,1)


def valve_gear(loco, name, side, z, angle):
    # Walschaerts return crank, eccentric rod and expansion link.
    # Solve the two fixed-length links at their common (lower) joint.
    def bar(label, a, b, span, x, width, tint):
        # Keep the machined length identical on all four sets. Recomputing
        # it from posed joints can prevent sharing a mesh on export.
        assert abs(hypot(b[1]-a[1], b[0]-a[0])-span) < 1e-6
        joint = loco.part(label+name, loco.steel.finish,
                          (side*x, (a[0]+b[0])/2, (a[1]+b[1])/2))
        joint.tilt = atan2(a[0]-b[0], b[1]-a[1])
        joint.box((0,0,0),(.063,width,span),tint)
        for end in (-span/2, span/2):
            joint.cylinder((0,0,end),X,width*.91,.087,RIM,10)
            joint.cylinder((0,0,end),X,width*.46,.12,DARK,8)
    crank = R+PIN*cos(angle), z+PIN*sin(angle)
    e = R-.168*sin(angle), z+.168*cos(angle)
    pivot = 1.741, z+2.367
    dy, dz = pivot[0]-e[0], pivot[1]-e[1]
    d2 = dy*dy+dz*dz
    u = (2.392**2-.628**2+d2)/(2*d2)
    v = sqrt(2.392**2/d2-u*u)
    joint = e[0]+u*dy-v*dz, e[1]+u*dz+v*dy
    bar('Return',crank,e,hypot(PIN,.168),1.458,.107,WEB)
    bar('Eccentric',e,joint,2.392,1.533,.069,RIM)
    bar('Rocker',joint,pivot,.628,1.456,.109,WEB)
    loco.steel.cylinder((side*1.264,pivot[0],pivot[1]),X,.102,.426,DARK,12)
    for d in SIDES:
        loco.steel.bar((side*1.372,*pivot),(side*1.372,2.04,pivot[1]+d*.391),.089,STEEL)


def rods(loco, bank, z, phase):
    for side in SIDES:
        name = bank+('Right' if side > 0 else 'Left')
        a = phase+(0 if side>0 else tau/4)
        valve_gear(loco, name, side, z, a)
        dy, dz = PIN*cos(a), PIN*sin(a)
        crank = 0,R+dy,z+dz
        link = loco.part('Link'+name, loco.steel.finish, crank)
        link.box((side*1.042,0,PITCH/2),(.11,.148,3*PITCH),PLATE)
        for i in (-1,0,1):
            link.box((side*1.101,0,PITCH*(i+.5)),(.012,.058,PITCH-.288),STEEL)
        for k in (-1,0,1,2):
            link.cylinder((side*1.046,0,k*PITCH),X,.156,.161,RIM,14)
            link.cylinder((side*1.139,0,k*PITCH),X,.092,.06,DARK,12)
            link.cylinder((side*1.177,0,k*PITCH),X,.066,.038,BRONZE,10)
        rod = loco.part('MainRod'+name,loco.steel.finish,crank)
        rod.tilt = asin(dy/ROD)
        rod.box((side*1.242,0,ROD*.5),(.113,.193,ROD),PLATE)
        rod.box((side*1.305,0,ROD*.5),(.017,.08,ROD-.32),STEEL)
        for end in (0,ROD):
            rod.cylinder((side*1.244,0,end),X,.199,.171,RIM,16)
            rod.cylinder((side*1.347,0,end),X,.12,.1,PLATE,12)
            rod.cylinder((side*1.406,0,end),X,.078,.052,BRONZE,10)
        slide = loco.part('Slide'+name,loco.steel.finish,(0,R,crank[2]+sqrt(ROD*ROD-dy*dy)))
        slide.box((side*1.192,0,0),(.188,.322,.318),WEB)
        slide.cylinder((side*1.222,0,1.04), Z,.079,2.08,PLATE,10)


def running_gear(loco):
    p, b = loco.paint, loco.steel
    drivers(loco)
    trucks(loco)
    for key, z, phase, chest, width in ENGINES:
        rods(loco,key,z,phase)
        # Articulated engine beds stop short of the central cylinder block.
        p.box((0,1.522,z+1.016),(1.317,.74,7.255),SOOT)
        for side in SIDES:
            p.box((side*.49,1.123,z+1.016),(.289,.141,7.255),DARK)
        for offset in (-.5,.5,1.5):
            p.box((0,1.106,z+offset*PITCH),(.824,.134,.157),WEB)
        p.box((0,1.206,chest),(2.411,1.195,width-.092),DARK,.08)
        p.box((0,1.83,chest),(2.828,.431,width+.067),WEB,.066)
        for side in SIDES:
            for offset in (-.5,.5,1.5):
                k = z+PITCH*offset
                p.box((side*.829,1.433,k),(.193,.791,.261),DARK)
                b.box((side*.842,1.742,k),(.215,.162,.61),WEB)
                p.bar((side*.826,.333,k),(side*.826,1.301,k),.081,DARK)
            # Piston chest, slide-bar guides, valves and cylinder covers.
            x=side*1.257
            b.cylinder((x,R,chest),Z,.429,width,WEB,24,.036)
            b.box((x,.407,chest),(.277,.097,width*.79),DARK)
            for d in SIDES:
                b.cylinder((x,.346,chest+d*width*.297),Y,.068,.19,BRONZE,10)
            for end in SIDES:
                k=chest+end*(width/2-.032)
                b.cylinder((x,R,k),Z,.436,.042,STEEL,24,caps=False)
                b.cylinder((x,R,k+end*.057),Z,.321,.073,DARK,18,.024)
            p.box((x,1.389,chest),(.786,.58,width+.04),DARK,.103)
            b.cylinder((x,1.566,chest),Z,.219,width+.18,WEB,16,.027)
            for y in (R-.19,R+.19):
                end=chest-width/2
                start=z+3.185
                b.box((x,y,(end+start)*.5),(.157,.059,end-start),RIM)
            y=1.509
            b.cylinder((x,y,chest-1.182),Z,.058,1.866,RIM,8)
            p.box((x,y-.057,z+3.255),(.197,.276,.212),WEB)
            for start, finish in [((1.46,z+3.235),(2.08,z+2.91)),
                                  ((1.46,z+3.235),(1.97,z+3.604))]:
                b.bar((x,*start),(x,*finish),.098,STEEL)
            p.box((x,1.894,z+3.21),(.288,.135,.94),WEB)
            # Brake rigging stays clear of the rotating web.
            for i in range(-1,3):
                k=z+i*PITCH
                p.box((side*.729,1.738,k),(.249,.127,.877),SOOT)
                p.bar((side*.641,1.916,k-.285),(side*.64,1.013,k-.55),.156,DARK)
    # Equalisers connect both carrying trucks to the load-bearing frame.
    for _, radius, axles, z, y in CARRYING:
        underside = radius+.413
        top = y+.5005
        p.box((0,(underside+top)*.5,z),(1.28,top-underside,4.85),DARK)
        for s in SIDES:
            p.box((s*.971,y+.129,z),(.24,.343,4.437),DARK,.068,X)
            for k in axles:
                b.bar((s*1.061,y+.22,k+.18),(s*1.061,y-.401,k),.129,STEEL,.117)
                p.box((s*1.074,y-.203,k),(.168,.253,.412),DARK)
                b.cylinder((s*1.183,y-.174,k),X,.088,.067,STEEL,10)
            for d in SIDES:
                p.bar((s*.999,y+.056,z+d*.717),(s*1.016,y-.355,z+d*.408),.21,WEB)
                b.cylinder((s*1.115,y-.397,z+d*.383),Y,.134,.329,DARK,10)
                for k in range(3):
                    b.cylinder((s*1.115,y-.5+k*.10,z+d*.383),Y,.142,.041,STEEL,10,caps=False)
    p.box((0,1.671,-9.745),(1.46,.763,5.796),DARK)
    p.box((0,1.256,10.131),(1.359,.454,4.663),DARK)
    p.box((0,1.451,.235),(1.447,.854,1.023),SOOT)

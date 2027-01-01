"""Running gear of a 4-8-8-4, viewed in the straight track's local axes.

Centres in metres from the engine datum. Both frames have a 68-inch
driving wheel, a 32-inch stroke and a main rod on the second axle from
the back. The two engines are quartered internally, not locked together.
"""
from math import asin, atan2, cos, hypot, sin, sqrt, tau
from mesh import X, Y, Z, SIDES

SOOT, DARK, WEB = 0x15181c, 0x33383d, 0x626972
RIM, STEEL, PLATE = 0xa6a8a6, 0x818b91, 0xd7d3c4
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
TENDER = (-15.092, -17.046, -19.806, -21.258, -22.710, -24.162, -25.614)


def wheel_pair(loco, label, radius, centres, phases=None):
    angles = phases or [0]*len(centres)
    pair = loco.part(label+'0', loco.steel.finish, (0, radius, centres[0]))
    pair.tilt = angles[0]
    for i, z in enumerate(centres[1:], 1):
        pair.instances.append((label+str(i), (0, radius, z), angles[i]))
    pair.cylinder((0, 0, 0), X, .109, 1.661, DARK, 10)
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


def drivers(loco):
    centres = [z+i*PITCH for _,z,*_ in ENGINES for i in (-1,0,1,2)]
    phases = [phase for _,_,phase,*_ in ENGINES for _ in range(4)]
    pair = wheel_pair(loco, 'Drivers', R, centres, phases)
    for side in SIDES:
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


def trucks(loco):
    paint, metal = loco.paint, loco.steel
    for label, radius, axles in [('Leading',.4572,LEADING), ('Trailing',.5334,TRAILING),
                                 ('TenderWheel',.5334,TENDER)]:
        pair = wheel_pair(loco, label, radius, axles)
        for side in SIDES:
            pair.cylinder((side*.76,0,0), X, radius, .167, STEEL, 20)
            pair.cylinder((side*.847,0,0), X, radius-.037, .043, DARK, 20)
            pair.cylinder((side*.869,0,0), X, radius-.132, .039, WEB, 16)
            for i in range(8):
                y, z = .246*cos(i*tau/8), .246*sin(i*tau/8)
                pair.cylinder((side*.891,y,z), X, .065, .019, SOOT, 6)
            x = 1.104 if label == 'TenderWheel' else .982
            length = axles[-1]-axles[0]
            for z in axles:
                metal.cylinder((side*x,radius,z), X, .147, (x-.86)*2+.126, WEB, 12)
                paint.box((side*x,radius+.046,z), (.145,.355,.38), DARK,.038,X)
                metal.cylinder((side*(x+.112),radius,z), X, .101,.115,STEEL,10)
                metal.box((side*x,radius+.262,z), (.195,.138,.462), WEB)
            if label != 'TenderWheel':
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
        p.box((0,1.416,z+1.016),(1.317,.952,7.255),SOOT)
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
    for z, axles, y in [(-9.686,TRAILING,1.26),(9.848,LEADING,1.04)]:
        p.box((0,y,z),(1.28,1.001,4.85),DARK)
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

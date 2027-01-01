"""Continuous body bucks. All parts sharing a panel gap follow the same forming die.

The die acts in vehicle coordinates. Apply it in Blender before baking, never at
runtime. Separate objects for the glass, louvres and painted panels keep their
hard edges. The suspension, steer assemblies and rolling wheels stay outside it.
"""
import bpy
import numpy as np


def fade(a, b, x):
    t = np.clip((x - a) / (b - a), 0., 1.)
    return t*t*(3.-2.*t)


def crown(x, center, span):
    return np.exp(-((x-center)/span)**2)


def turned_edge(x, y, z, width, sill, root, tip):
    # Ease the last 55 mm of the bonnet down towards the arch. The die
    # acts on both adjoining sheets and releases before the lamp tooling.
    q = np.clip(1.-(width-abs(x))/.055,0.,1.)
    return .029*(1.-np.sqrt(1.-.99*q*q))*fade(sill,sill+.143,y)*fade(root,root+.239,z)*fade(tip,tip-.224,z)


def grand_tourer(x, y, z, axle, radius):
    """Tucked waist, long fastback, two high rear shoulders and a Kamm lip."""
    u = abs(x)
    # Stretch the cabin into a fastback without moving the top of the roof,
    # the cowl, or the base of the screen. The upper C post flows into the
    # same pair of ridges which frame the low centre of the deck lid.
    aft = fade(.44, -1.45, z)
    glass = fade(.825, 1.23, y) * fade(-1.70, -1.12, z)
    setback = -.107 * fade(.19, -.66, z) * glass
    shoulders = fade(.14,.80,u) * fade(.50, .83, y) * fade(1.28, .91, y)
    haunch = aft * (.072*shoulders + .010*fade(.26, .88, u)*crown(y,.79,.21))
    # Lifting the wing must not lift the arch over the tyre. Keep the
    # circular reveal and release the die only above a short stamped return.
    radial = np.hypot(np.abs(z)-axle, y-radius)
    release = fade(radius+.065, radius+.165, radial)
    haunch *= fade(-2.07, -1.51, z)*release
    waist = -.023 * crown(z, .16, .74) * fade(.49,.85,u) * crown(y,.865,.24)
    # The wheel return, rocker and swept waist are three continuous sections
    # across the door. Use a broad hollow, not a row of thin panel creases.
    sill = fade(.175,.38,y) * fade(.91,.55,y)
    cut = (.012 + .017*crown(y,.47-.101*z,.192)) * fade(.64,.82,u)
    tuck = cut * fade(.96,.23,abs(z+.04)) * sill
    belt = .022 * fade(.57,.85,u) * fade(.989,.76,y) * fade(.45,.75,y)
    tuck += belt * fade(.936,.55,abs(z)) + .013*crown(y,.88,.181)*fade(.52,.89,u)*aft*release
    # Tighten the rear plan view inboard of the corner, turning the surface
    # gradually into the quarter. Retain central bumper length and tip heights.
    shoulder_return = .085 * fade(-1.67,-2.08,z) * fade(.48,.94,u) * fade(.22,.65,y)*release
    rolled = fade(.65,.851,y) * fade(-1.52,-1.906,z)
    lip = (.067-.023*fade(.35,.86,u))*rolled
    undercut = .025*fade(.51,.77,y)*fade(.913,.74,y)*fade(-1.76,-2.,z)
    # Widen the optical radius of the front wings up to the fixed outer lip.
    # Do not displace the central bonnet or the lamp and intake mounts.
    corner = fade(.70,.935,u) * fade(.665,.80,y) * fade(.38,1.22,z) * fade(1.89,1.46,z)
    # Two shallow valleys split the bonnet into a central power bulge
    # and rolled wings. The increasing section drop is monotone at every
    # station and the original centre profile is untouched.
    hood = fade(.84,1.20,z)*fade(2.078,1.772,z)*fade(.665,.766,y)
    channel = .012 * fade(.34,.52,u+.068*z)*fade(.820,.49,u)
    channel += .014 * fade(.708,.921,u)
    # Transition from the shoulder into the lower A-post and mirror plinth.
    tuck += .016*fade(.58,.856,u)*crown(y,.764-.05*z,.087)*crown(z,.32,.68)*fade(1.37,.64,z)
    # The lower bumper tucks below the full-width light blade. Pull its
    # quarters around the diffuser, retaining the mid-height hard point.
    lower = .088 * fade(-1.61,-2.00,z)*fade(.50,.23,y)*fade(.33,.856,u)
    crown_return = .043*fade(.68,.89,y)*fade(-1.53,-1.96,z)*fade(.30,.84,u)
    # A swept glazing plane runs down to the pressure ridge over the three
    # intakes. Form the lens, headlight buckets and paint together. Release
    # at the bonnet tangent and before the fixed lower splitter.
    wing = fade(1.708,1.971,z)
    prow = .053*fade(.235,.437,y)*fade(.726,.458,y)
    hollow = .027*crown(u,.30+.67*(.646-y),.115)*fade(.344,.487,y)*fade(.722,.61,y)
    prow += .012*crown(y,.442+.032*fade(.53,.81,u),.056)*fade(.46,.23,u)
    prow -= .039*fade(.644,.899,u)*fade(.472,.245,y)*fade(.180,.235,y)
    # Lose the square corner between the lens and the fender top, rolling
    # the shoulder down around the wheel instead of folding it at the edge.
    wing_return = .067*fade(.696,.864,u)*fade(.348,.614,y)
    fascia = (hollow - prow)*wing + wing_return*fade(1.69,1.919,z)
    drop = .052*fade(.725,.924,u)*fade(1.338,1.764,z)*fade(.651,.792,y)
    drop += turned_edge(x,y,z,.935,.636,.898,1.699)
    tuck += .037*fade(.825,.928,u)*fade(.649,.785,y)*fade(1.45,1.803,z)
    return (x-np.sign(x)*tuck, y+haunch+waist+lip-.015*corner*release-hood*channel-drop,
            z+setback+shoulder_return+undercut+lower+crown_return-fascia)


def sport_hatch(x, y, z, axle, radius):
    """Compact greenhouse, rolling shoulders and a kick over the rear axle."""
    u = abs(x)
    dist = np.hypot(abs(z)-axle, y-radius)
    spring = fade(radius+.065, radius+.165, dist)
    flank = fade(.49,.86,u) * fade(.19,.48,y) * fade(1.13,.80,y)
    # A convex shoulder above a long concave door. The belt rises over the
    # rear wheel and rolls into the short, nearly vertical wraparound tail.
    arch = fade(-1.90,-1.38,z)*fade(.34,-1.15,z)
    shoulder = .054*arch*fade(.24,.83,u)*crown(y,.91,.22)
    waist = .021*crown(z,.27,.64)*flank*crown(y,.91,.17)
    shoulder += .026*fade(-1.36,-1.83,z)*fade(.33,.74,u)*crown(y,.72,.17)
    plane = .56-.113*z
    hip = (.031*crown(y,plane,.202)+.012*crown(y,.87-.057*z,.077))
    hip *= fade(.98,.31,abs(z+.12))*flank
    hip += .017*fade(.65,.84,u)*crown(y,.97,.146)*arch
    # Roll the lower cheeks around both lamps. Keep the radial wheel
    # recess, front lens seats and centre of the bumper as fixed datums.
    back = fade(-1.58,-1.960,z)
    return_lip = back*fade(.37,.89,u)*(.092+.031*fade(.81,.31,y))
    under = .032*fade(.55,.23,y)*back*fade(.30,.65,u)
    swage = .023*back*crown(y,.68,.12)*fade(.22,.47,u)
    roof_return = .074*fade(.96,1.44,y)*fade(-.54,-1.61,z)
    # On the bonnet a broad valley runs out before the rolled headlight cut.
    ramp = fade(.93,1.39,z)*fade(1.945,1.706,z)*fade(.77,.844,y)
    gutter = (.011*fade(.23,.46,u+.068*z)+.009*fade(.66,.86,u))*ramp
    # The compact has a short, round prow above a recessed radiator and a
    # thicker cheek curling down under each single projector.
    front = fade(1.725,2.003,z)
    shoulder -= .057*fade(.663,.920,u)*fade(1.37,1.765,z)*fade(.769,.912,y)
    shoulder -= turned_edge(x,y,z,.9,.734,1.122,1.727)
    hip += .044*fade(.785,.930,u)*fade(.768,.922,y)*fade(1.36,1.783,z)
    bow = .036*fade(.378,.558,y)*fade(.831,.600,y)
    chin = .029*fade(.682,.882,u)*fade(.211,.329,y)*fade(.524,.406,y)
    scoop = .032*crown(u,.36+.53*(.610-y),.107)*fade(.325,.561,y)*fade(.776,.596,y)
    fold = .056*fade(.703,.855,u)*fade(.398,.74,y)*fade(1.72,1.94,z)
    return (x-np.sign(x)*hip*spring, y+(shoulder-waist)*spring-gutter,
            z+roof_return+(return_lip+under+swage)*spring+(bow-scoop-chin)*front-fold)


def rally_sedan(x, y, z, axle, radius):
    """Broad rally arches, crisp box sections and a strongly relieved deck."""
    u = abs(x)
    dist = np.hypot(abs(z)-axle,y-radius)
    release = fade(radius+.095,radius+.168,dist)
    rear = fade(.02,-1.26,z)
    # Keep the peak section, but pull the metal in immediately under the
    # swage. The sharp return at the base of the wing makes the door look
    # inset without changing its maximum width or the enclosing tyre lip.
    jamb = fade(1.12,.63,abs(z))
    side = fade(.63,.89,u)*fade(.19,.39,y)*fade(.815,.681,y)
    door = (.021+.036*crown(y,.478-.087*z,.128))*jamb*side
    # Box out the flare by setting the surrounding skin in, keeping the
    # crest of the wheel arch at the exact width of the homologated shell.
    turn = np.maximum(abs(abs(z)-axle),np.abs(y-radius)*.94)
    stamping = fade(radius+.031,radius+.202,turn)*fade(radius+.45,radius+.212,turn)
    # Blend out before the bumper flanges and lamp sockets begin.
    stamping *= fade(.66,.86,abs(z))*fade(1.78,1.58,abs(z))
    door += .030*stamping*fade(.66,.884,u)*fade(.20,.42,y)*fade(.91,.714,y)
    # A planar flare over each wheel instead of a uniformly bulbous side.
    crease = .033*fade(.50,.68,u)*fade(-.81,-1.05,z)
    crease *= fade(-2.10,-1.74,z)*crown(y,.90,.17)
    shoulder = .024*rear*fade(-2.18,-1.73,z)*fade(.29,.82,u)*crown(y,.939,.16)
    # Lean the cabin a little further back into the long boot. Neither the
    # cowl nor the rear wing's brackets should lean with the upper pillar.
    cabin = -.087*fade(.99,1.395,y)*fade(.41,-.76,z)*fade(-1.88,-1.26,z)
    back = fade(-1.88,-2.27,z)
    lamp = .109*fade(.48,.89,u)*back
    sill = .067*fade(.61,.28,y)*fade(.25,.82,u)*back
    reveal = .031*crown(y,.704,.12)*fade(.23,.59,u)*back
    crest = .039*fade(-1.69,-2.13,z)*crown(y,.916,.119)
    # A stepped pressure ridge either side of the central scoop. Retain
    # transverse fall from the centre line all the way to the fender.
    duct = fade(.96,1.30,z)*fade(1.916,1.62,z)*fade(.762,.84,y)
    channel = duct*(.015*fade(.26,.42,u)+.014*fade(.63,.80,u))
    # The rally car keeps its upright lamp buckets. A hood chamfer turns
    # down over the lens, with an undercut below the cooling shelf and a
    # recessed pair of fog lamps. The centre section stays square-on.
    drop = .047*fade(.748,.929,u)*fade(1.415,1.843,z)*fade(.762,.901,y)
    drop += turned_edge(x,y,z,.92,.775,1.03,1.804)
    door += .025*fade(.815,.917,u)*fade(.768,.897,y)*fade(1.40,1.811,z)
    grille = .019*crown(u,.492+.46*(.49-y),.101)
    grille += .046*fade(.605,.849,u)
    grille *= fade(.239,.349,y)*fade(.535,.432,y)*fade(1.84,2.12,z)
    return (x-np.sign(x)*door*release,
            y+(crease+shoulder)*release+crest-channel-drop, z+cabin+lamp+sill+reveal-grille)


def form_body(car):
    stamp = {'coupe':grand_tourer, 'rally':rally_sedan, 'hatch':sport_hatch}[car]

    wheel = bpy.data.objects["wheel_FL"]
    def die(coordinates):
        x, y, z = coordinates.T
        a,b,c = stamp(x,z,-y,-wheel.location.y,wheel.location.z)
        return np.column_stack((a,-c,b))

    # Transport the authored split normals analytically with the surface.
    # Taking the cofactor of the local Jacobian also keeps micro-bevels
    # stable across the very different tessellations on either side of a gap.
    for ob in bpy.data.objects['body'].children:
        if ob.type != 'MESH':
            continue
        mesh = ob.data
        points = np.empty(3*len(mesh.vertices), dtype=np.float32)
        mesh.vertices.foreach_get('co',points)
        p = points.reshape(-1,3).astype(np.float64)
        new = die(p)
        if np.max(np.abs(new-p)) < 1.e-8:
            continue
        normals = np.empty(3*len(mesh.loops), dtype=np.float32)
        mesh.corner_normals.foreach_get('vector',normals)
        indices = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get('vertex_index',indices)
        dx,dy,dz = [(die(p+axis)-die(p-axis))/.0002 for axis in np.eye(3)*.0001]
        transform = np.stack((np.cross(dy,dz),np.cross(dz,dx),np.cross(dx,dy)),axis=1)
        n = np.einsum('bi,bij->bj', normals.reshape(-1,3), transform[indices])
        n /= np.maximum(1.e-12, np.linalg.norm(n,axis=1,keepdims=True))
        mesh.vertices.foreach_set('co',new.astype(np.float32).ravel())
        mesh.update()
        mesh.normals_split_custom_set(n.tolist())

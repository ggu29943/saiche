import * as THREE from 'three';

// The radius and initial angle of each wheel and the positions of both
// engine beds come from the packed model. The rod lengths are in metres,
// as on the two frames in scripts/models/rail/articulated.py.
const CRANK = .4064, ROD = 3.81;
const RETURN = .168, ECCENTRIC = 2.392, ROCKER = .628;
const TAU = Math.PI * 2;

function connect(bar:THREE.Mesh, ay:number, az:number, by:number, bz:number) {
  bar.position.y = (ay+by)/2;
  bar.position.z = (az+bz)/2;
  bar.rotation.x = Math.atan2(ay-by, bz-az);
}

function linkage(axle: THREE.Mesh, side: number, parts: THREE.Mesh[]) {
  const [link, rod, slide, crank, eccentric, rocker] = parts;
  const phase = axle.rotation.x + side * Math.PI / 2;
  const y = axle.position.y + CRANK * Math.cos(phase);
  const z = axle.position.z + CRANK * Math.sin(phase);
  // Meshopt centres each part on its bounding box. Recover the crank pin
  // and the offset to the crosshead before rotating the rigid main rod.
  const rodCentre = rod.position.clone().sub(new THREE.Vector3(0, y, z))
    .applyQuaternion(rod.quaternion.clone().invert());
  const linkOffset = link.position.z - z;
  const slideOffset = slide.position.z - z - ROD * Math.cos(rod.rotation.x);
  const pivotY = 1.741, pivotZ = axle.position.z + 2.367;
  return (angle: number) => {
    const cos = Math.cos(angle+phase), sin = Math.sin(angle+phase);
    const dy = CRANK * cos;
    const pinZ = axle.position.z + CRANK * sin;
    const run = Math.sqrt(ROD * ROD - dy * dy);
    link.position.y = axle.position.y + dy;
    link.position.z = pinZ + linkOffset;
    rod.rotation.x = Math.atan2(dy,run);
    rod.position.copy(rodCentre).applyQuaternion(rod.quaternion);
    rod.position.y += link.position.y;
    rod.position.z += pinZ;
    slide.position.z = pinZ + run + slideOffset;

    // Return crank leads the main pin. The lower intersection of two
    // circles keeps both the eccentric rod and expansion link rigid.
    const ey = axle.position.y - RETURN*sin, ez = axle.position.z + RETURN*cos;
    const h = pivotY-ey, w = pivotZ-ez;
    const d2 = h*h+w*w;
    const u = (ECCENTRIC*ECCENTRIC - ROCKER*ROCKER + d2) / (2*d2);
    const v = Math.sqrt(Math.max(0, ECCENTRIC*ECCENTRIC/d2-u*u));
    const jy = ey + u*h - v*w, jz = ez + u*w + v*h;
    connect(crank,link.position.y,pinZ,ey,ez);
    connect(eccentric,ey,ez,jy,jz);
    connect(rocker,jy,jz,pivotY,pivotZ);
  };
}

// At a distance each web opening is smaller than a pixel. Keep the wheel
// centres, diameters and gauge intact with one instanced draw for all 38 tyres.
function distantWheels(axles: THREE.Mesh[]) {
  const rim = new THREE.CylinderGeometry(1,1,1,12).rotateZ(Math.PI / 2);
  const steel = new THREE.MeshStandardMaterial({color:0x444d55, metalness:.44, roughness:.4});
  const wheels = new THREE.InstancedMesh(rim,steel,2*axles.length);
  wheels.name = 'DistantWheels';
  const m = new THREE.Matrix4();
  let i = 0;
  for (const {position:{y,z}} of axles) {
    for (const x of [-.76,.76]) wheels.setMatrixAt(i++,m.makeScale(.19,y,y).setPosition(x,y,z));
  }
  wheels.computeBoundingSphere();
  return wheels;
}

/** The eight drivers roll as one batch, with a distinct phase on each
 * engine bed and 90° quartering between the two sides of each bed. */
export function steamGear(engine: THREE.Group) {
  const wheels: THREE.Mesh[] = [];
  const gear: THREE.Mesh[] = [];
  const byName = (name: string) => engine.getObjectByName(name) as THREE.Mesh;
  for (const [label,count] of [['Drivers',8],['Leading',2],['Trailing',2],['TenderWheel',7]] as const) {
    for (let i=0; i<count; i++) wheels.push(byName(label+i));
  }
  const phase = wheels.map(wheel => wheel.rotation.x);
  const rods: ReturnType<typeof linkage>[] = [];
  for (const [bank, axle] of [['Rear',1], ['Front',5]] as const) {
    for (const [side, hand] of ['Right','Left'].entries()) {
      const parts = ['Link','MainRod','Slide','Return','Eccentric','Rocker'].map(id => byName(id+bank+hand));
      gear.push(...parts);
      rods.push(linkage(wheels[axle],side,parts));
    }
  }

  // Blender exports linked mesh data. Batch the mechanism by shared geometry,
  // keeping its authored local transforms as the animation rig.
  function instances(parts: THREE.Mesh[]) {
    const shared = new Map<THREE.BufferGeometry,THREE.Mesh[]>();
    for (const part of parts) {
      const joints = shared.get(part.geometry) ?? [];
      joints.push(part);
      shared.set(part.geometry, joints);
      part.removeFromParent();
    }
    return Array.from(shared.values(), joints => {
      const first = joints[0];
      const mesh = new THREE.InstancedMesh(first.geometry, first.material, joints.length);
      mesh.name = first.name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const write = () => {
        for (let i=0; i<joints.length; i++) {
          joints[i].updateMatrix();
          mesh.setMatrixAt(i,joints[i].matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      };
      write();
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius += 2*CRANK;
      engine.add(mesh);
      return {mesh, write};
    });
  }
  const rims = instances(wheels), links = instances(gear);
  const far = distantWheels(wheels);
  far.visible = false;
  engine.add(far);
  let previous = NaN;
  return (distance: number, relativeZ: number) => {
    const coarse = Math.abs(relativeZ) > (far.visible ? 141 : 170);
    if (coarse !== far.visible) {
      far.visible = coarse;
      for (const rim of rims) rim.mesh.visible = !coarse;
      previous = NaN;
    }
    if (distance === previous) return;
    previous = distance;
    // Use actual travel rather than the wrapped position of the nearest train.
    if (!coarse) {
      for (let i=0; i<wheels.length; i++) {
        wheels[i].rotation.x = phase[i] + distance / wheels[i].position.y % TAU;
      }
      for (const rim of rims) rim.write();
    }
    const angle = distance / wheels[0].position.y % TAU;
    for (const move of rods) move(angle);
    for (const link of links) link.write();
  };
}

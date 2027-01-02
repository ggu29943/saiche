import * as THREE from 'three';
import { ENDLESS_RAIL_START_Z, endlessRailPosition, type EndlessRailMotion } from '@/game/endlessRailMotion';
import type { EndlessRail } from '@/game/settings';
import { fbm } from '@/math/noise';
import type { CanopyLight } from './foliage';
import { steamGear } from './steamGear';

// One small, reusable opacity map and a single draw for the entire plume.
// Age drives both expansion and wind drift; no per-particle simulation.
function stackSteam(light: CanopyLight) {
  const size = 96, noise = new Uint8Array(size * size);
  for (let i = 0; i < noise.length; i++) {
    const x = (i % size + .5) / size - .5, y = (Math.floor(i / size) + .5) / size - .5;
    const d = Math.hypot(x, y);
    const shape = 1 - 2.25*d + .56 * fbm(x * 8, y * 8, 5, 803);
    noise[i] = Math.max(0, Math.min(255, shape * 460, (0.5-d)*2500));
  }
  const mask = new THREE.DataTexture(noise, size, size, THREE.RedFormat);
  mask.minFilter = mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const count = 36, geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry();
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setIndex(quad.index);
  geometry.setAttribute('phase', new THREE.InstancedBufferAttribute(
    Float32Array.from({length: count}, (_, i) => i / count), 1));
  geometry.instanceCount = count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, -22), 32);
  const material = new THREE.ShaderMaterial({
    depthWrite: false, transparent: true,
    uniforms: { mask: {value: mask}, age: {value: 0}, pace: {value: 0},
      sky: {value: light.sky}, sun: {value: light.sun} },
    vertexShader: `
      attribute float phase;
      uniform float age, pace;
      varying vec2 st;
      varying float density;
      varying float rim;
      void main() {
        float t = fract(phase+age);
        float a = t * (.29+.71*t);
        float seed = phase * 433.23;
        float wind = min(1.,pace / 55.);
        float outlet = mod(float(gl_InstanceID),2.)-.5;
        vec3 drift = vec3((.96*sin(seed)+.63)*a, (9.-3.5*wind+1.3*cos(seed))*t,
                          .78*outlet*(1.-t) - (1.94+43.*wind)*a);
        vec4 mv = modelViewMatrix * vec4(drift, 1.);
        float angle = seed+1.9*a;
        vec2 p = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*position.xy;
        mv.xy += p * (.84 + t*(5.6 + 1.09*sin(seed)+2.6*wind));
        gl_Position = projectionMatrix*mv;
        density = (.43+.32*wind) * smoothstep(0.,.038,t) * (1.-smoothstep(.15,1.,t))
                    * (1.-smoothstep(155.,305.,-mv.z));
        rim = max(0.,p.y+.18) + .28*t;
        st = position.xy+.5;
      } `,
    fragmentShader: `
      varying vec2 st;
      varying float density;
      varying float rim;
      uniform sampler2D mask;
      uniform vec3 sky, sun;
      void main() {
        float alpha = texture2D(mask, st).r * density;
        vec3 tint = (.026+.27*rim)*sky + vec3(.12,.11,.093)*smoothstep(-.08,.32,sun.y)*rim;
        gl_FragColor = vec4(tint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      } `,
  });
  const plume = new THREE.Mesh(geometry, material);
  plume.name = 'StackSteam';
  plume.position.set(0, 4.95, 6.87);
  return plume;
}

// Repeat one instance per carriage and material, including its packed
// translation and scale. Only two intermediate EMU cars need pantographs.
function coaches(parent: THREE.Group, stock: THREE.Group | null, service: EndlessRail,
  fallback: () => THREE.Group, articulated = false) {
  const express = service === 'highSpeed', count = express ? 4 : 5;
  // The extended tender ends at -27.59 m. Keep its coupler inside the
  // bellows of the first saloon. The short substitute retains its old spacing.
  const offset = (i: number) => express ? -25.6 * (i+1) : -(articulated ? 37.91 : 19.5) - 21*i;
  if (!stock) {
    for (let i = 0; i < count; i++) {
      const car = fallback();
      car.position.z = offset(i);
      parent.add(car);
    }
    return;
  }
  stock.updateMatrixWorld(true);
  const matrix = new THREE.Matrix4();
  stock.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    const collector = part.name === 'Collector';
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, collector ? 2 : count);
    mesh.name = part.name;
    for (let i = 0; i < mesh.count; i++) {
      matrix.makeTranslation(0, 0, offset(collector ? 2*i : i));
      mesh.setMatrixAt(i, matrix.multiply(part.matrixWorld));
    }
    mesh.computeBoundingSphere();
    parent.add(mesh);
  });
}

// The closed shells are exported with double-sided paint. Casting both
// sides puts the lit skin into its own shadow at grazing sun angles.
function castFromInside(model: THREE.Group) {
  model.traverse(part => {
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) {
      part.material.shadowSide = THREE.BackSide;
    }
  });
}

export function rollingStock(
  train: THREE.Group, light: CanopyLight, railX: number, fallback: (engine: boolean) => THREE.Group,
  engine: THREE.Group | null, coach: THREE.Group | null, cab: THREE.Group | null, trailer: THREE.Group | null,
) {
  const steam = new THREE.Group(), express = new THREE.Group();
  steam.name = 'endless-ordinary-train';
  express.name = 'endless-highspeed-train';
  steam.add(engine ?? fallback(true));
  const drive = engine?.getObjectByName('Drivers7') ? steamGear(engine) : null;
  if (drive && engine) castFromInside(engine);
  if (cab) castFromInside(cab);
  if (trailer) castFromInside(trailer);
  coaches(steam, coach, 'train', () => fallback(false), !!drive);
  express.add(cab ?? fallback(true));
  coaches(express, trailer, 'highSpeed', () => fallback(false));
  const tail = cab?.clone(true) ?? fallback(true);
  tail.position.z = -25.6*5;
  tail.rotation.y = Math.PI;
  const markers = tail.getObjectByName('ArrowBeams');
  if (markers instanceof THREE.Mesh && markers.material instanceof THREE.MeshStandardMaterial) {
    const red = markers.material.clone();
    red.color.setHex(0xe62613);
    red.emissive.setHex(0xff1606);
    markers.material = red;
  }
  express.add(tail);
  train.add(steam, express);
  train.traverse(part => {
    if (part instanceof THREE.Mesh) part.castShadow = part.receiveShadow = true;
  });
  const plume = drive ? stackSteam(light) : null;
  if (plume) steam.add(plume);
  return (rail: EndlessRail, motion: Readonly<EndlessRailMotion>, z: number, dt: number) => {
    steam.visible = rail === 'train';
    express.visible = !steam.visible;
    train.userData.rail = rail;
    train.userData.speedKmh = motion.speedKmh;
    train.position.set(railX, .36, endlessRailPosition(motion.travel, z));
    if (!steam.visible) return;
    if (plume) {
      const { age, pace } = plume.material.uniforms;
      age.value = (age.value + Math.max(0, dt) * .56) % 1;
      pace.value = motion.speedKmh / 3.6;
    }
    drive?.(motion.travel - ENDLESS_RAIL_START_Z, train.position.z - z);
  };
}

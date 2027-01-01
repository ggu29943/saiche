import * as THREE from 'three';
import { ENDLESS_RAIL_START_Z, endlessRailPosition, type EndlessRailMotion } from '@/game/endlessRailMotion';
import type { EndlessRail } from '@/game/settings';
import { fbm } from '@/math/noise';
import type { CanopyLight } from './foliage';

// The model's wheel treads, connecting rod and crank pins, in metres.
// Run the crank from unwrapped travel, never the position of the nearest service.
const RADIUS = .93, PIN = .36, ROD = 3.38, CENTRE = 2.05;

export function steamGear(engine: THREE.Group) {
  const wheels = [0, 1, 2].map(i => engine.getObjectByName('Drivers' + i));
  const sides = ['Right', 'Left'].map((name, i) => {
    const link = engine.getObjectByName('Link' + name);
    const rod = engine.getObjectByName('MainRod' + name);
    const slide = engine.getObjectByName('Slide' + name);
    if (!link || !rod || !slide) return;
    // Meshopt centres each mesh at its bounds. Reconstruct the pin as a
    // separate pivot so the long rod rotates at its end, not at its centre.
    const pin = new THREE.Group();
    pin.name = 'Pin' + name;
    pin.position.set(0, RADIUS + (i ? 0 : PIN), CENTRE + (i ? PIN : 0));
    engine.add(pin);
    pin.attach(rod);
    const initialRun = i ? ROD : Math.sqrt(ROD * ROD - PIN * PIN);
    const slideCentre = slide.position.z - pin.position.z - initialRun;
    const tilt = i ? 0 : Math.asin(PIN/ROD);
    return { link, pin, slide, slideCentre, tilt, phase: i * Math.PI / 2 };
  });
  return (distance: number) => {
    const angle = (distance / RADIUS) % (Math.PI * 2);
    for (const wheel of wheels) if (wheel) wheel.rotation.x = angle;
    for (const side of sides) {
      if (!side) continue;
      const { pin, link, slide, slideCentre, phase } = side;
      const dy = PIN * Math.cos(angle + phase), dz = PIN * Math.sin(angle + phase);
      link.position.y = pin.position.y = RADIUS + dy;
      link.position.z = pin.position.z = CENTRE + dz;
      // The crosshead slides along a fixed guide. Keep the main rod rigid.
      const run = Math.sqrt(ROD * ROD - dy * dy);
      pin.rotation.x = Math.atan2(dy, run) - side.tilt;
      slide.position.z = pin.position.z + run + slideCentre;
    }
  };
}

// One small, reusable opacity map and a single draw for the entire plume.
// Age drives both expansion and wind drift; no per-particle simulation.
function stackSteam(light: CanopyLight) {
  const size = 64, noise = new Uint8Array(size * size);
  for (let i = 0; i < noise.length; i++) {
    const x = (i % size + .5) / size - .5, y = (Math.floor(i / size) + .5) / size - .5;
    const shape = 1 - 2 * Math.hypot(x, y) + .38 * fbm(x * 6, y * 6, 4, 803);
    noise[i] = Math.max(0, Math.min(255, shape * 420));
  }
  const mask = new THREE.DataTexture(noise, size, size, THREE.RedFormat);
  mask.minFilter = mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const count = 24, geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry();
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setIndex(quad.index);
  geometry.setAttribute('phase', new THREE.InstancedBufferAttribute(
    Float32Array.from({length: count}, (_, i) => i / count), 1));
  geometry.instanceCount = count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3, -13), 20);
  const material = new THREE.ShaderMaterial({
    depthWrite: false, transparent: true,
    uniforms: { mask: {value: mask}, age: {value: 0}, pace: {value: 0},
      sky: {value: light.sky}, sun: {value: light.sun} },
    vertexShader: `
      attribute float phase;
      uniform float age, pace;
      varying vec2 st;
      varying float density;
      void main() {
        float a = fract(phase+age);
        float seed = phase * 433.23;
        float wind = min(1.,pace / 55.);
        vec3 drift = vec3(.49*sin(seed)+.3, 7.35-3.8*wind+.73*cos(seed), -1.-26.*wind);
        vec4 mv = modelViewMatrix * vec4(drift*a, 1.);
        float angle = seed+1.9*a;
        vec2 p = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*position.xy;
        mv.xy += p * (.61 + a*(4.9 + .74*sin(seed)));
        gl_Position = projectionMatrix*mv;
        density = (.34+.24*wind) * smoothstep(0.,.058,a) * (1.-smoothstep(.16,1.,a))
                    * (1.-smoothstep(155.,305.,-mv.z));
        st = position.xy+.5;
      } `,
    fragmentShader: `
      varying vec2 st;
      varying float density;
      uniform sampler2D mask;
      uniform vec3 sky, sun;
      void main() {
        float alpha = texture2D(mask, st).r * density;
        vec3 tint = sky*1.25 + vec3(.59,.48,.32)*smoothstep(-.08,.32,sun.y);
        gl_FragColor = vec4(tint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      } `,
  });
  const plume = new THREE.Mesh(geometry, material);
  plume.name = 'StackSteam';
  plume.position.set(0, 5.01, 6.42);
  return plume;
}

// Repeat one instance per carriage and material, including its packed
// translation and scale. Only two intermediate EMU cars need pantographs.
function coaches(parent: THREE.Group, stock: THREE.Group | null, service: EndlessRail,
  fallback: () => THREE.Group) {
  const express = service === 'highSpeed', count = express ? 4 : 5;
  const offset = (i: number) => express ? -25.6 * (i+1) : -19.5 - 21*i;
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

export function rollingStock(
  train: THREE.Group, light: CanopyLight, railX: number, fallback: (engine: boolean) => THREE.Group,
  engine: THREE.Group | null, coach: THREE.Group | null, cab: THREE.Group | null, trailer: THREE.Group | null,
) {
  const steam = new THREE.Group(), express = new THREE.Group();
  steam.name = 'endless-ordinary-train';
  express.name = 'endless-highspeed-train';
  steam.add(engine ?? fallback(true));
  coaches(steam, coach, 'train', () => fallback(false));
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
  const drive = engine && steamGear(engine);
  const plume = engine?.getObjectByName('Pacific') ? stackSteam(light) : null;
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
    drive?.(motion.travel - ENDLESS_RAIL_START_Z);
  };
}

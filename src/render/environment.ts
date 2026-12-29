import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { AssetManager } from '@/assets/assetManager';
import type { Track } from '@/track/track';
import { canopyLight } from './foliage';
import { loadMenuProbe } from './menuProbe';
import { createClouds } from './clouds';
import { QUALITY, type Quality } from './quality';

export async function setupEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer,
  track: Track, assets: AssetManager, quality: Quality, menuSignal?: AbortSignal) {
  const env = track.data.environment;
  const coastal = track.data.id === 'coast';
  const entry = (await assets.loadManifest()).env[track.data.id];
  const hdr = track.data.endless ? null : await assets.loadHDR(entry?.hdri);
  const dir = new THREE.Vector3(...env.sunDirection).normalize();
  const cached = !hdr && menuSignal ? await loadMenuProbe(track.data.id, menuSignal) : null;
  const pmrem = cached ? undefined : new THREE.PMREMGenerator(renderer);
  let reflection: THREE.WebGLRenderTarget | NonNullable<typeof cached>;
  let sky: Sky | undefined;
  let clouds: ReturnType<typeof createClouds> | undefined;
  try {
    if (hdr) {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      reflection = pmrem!.fromEquirectangular(hdr);
      scene.background = hdr;
      const psi = ((entry?.sunU ?? .5) - .5) * 2 * Math.PI - Math.atan2(dir.z, dir.x);
      scene.environmentRotation.set(0, psi, 0);
      scene.backgroundRotation.copy(scene.environmentRotation);
    } else {
      sky = new Sky();
      sky.name = 'procedural-sky';
      sky.renderOrder = -3;
      sky.scale.setScalar(10000);
      sky.matrixAutoUpdate = false;
      sky.updateMatrix();
      const u = sky.material.uniforms;
      for (const [key, value] of Object.entries(env.skyFallback)) u[key].value = value;
      if (coastal) {
        u.turbidity.value = 10;
        u.rayleigh.value = 3.6;
        u.mieCoefficient.value = .014;
        u.mieDirectionalG.value = .78;
        // A long path through coastal haze also warms the sky opposite the solar disc.
        // Apply it to sky radiance so the environment map sees the same sunset.
        sky.material.fragmentShader = sky.material.fragmentShader.replace(
          'gl_FragColor = vec4( retColor, 1.0 );',
          `float haze = exp(-3.0 * max(direction.y, 0.0));
           vec3 transmission = mix(vec3(.92, .59, .48), vec3(1.0, .45, .25), haze);
           float peak = max(retColor.r, max(retColor.g, retColor.b));
           vec3 radiance = mix(retColor / (1.0 + .55 * peak), retColor, sundisk);
           gl_FragColor = vec4(radiance * transmission + vec3(.19, .038, .013) * haze, 1.0);`,
        );
      }
      u.sunPosition.value.copy(dir);
      const skyOnly = new THREE.Scene();
      skyOnly.add(sky);
      reflection = cached ?? pmrem!.fromScene(skyOnly, 0, .1, 20000);
      // In the game draw sky, clouds and distant water in that order, after opaque scenery.
      sky.material.transparent = true;
      clouds = createClouds(track.data, dir);
      scene.add(sky, clouds.dome);
    }
  } finally {
    pmrem?.dispose();
  }
  scene.environment = reflection.texture;
  scene.environmentIntensity = coastal ? env.ambientEnvIntensity * env.exposure : .45;
  scene.backgroundIntensity = env.exposure;
  const roadFog = new THREE.Fog(coastal ? '#D99D79' : env.fogColor, env.fogNear, env.fogFar);
  scene.fog = roadFog;

  const canopy = 'sky' in reflection ? { sky: reflection.sky.multiplyScalar(scene.environmentIntensity), sun: dir }
    : canopyLight(renderer, reflection, scene.fog.color, scene.environmentIntensity, dir);
  const sun = new THREE.DirectionalLight(env.sunColor, env.sunIntensity * env.exposure);
  sun.name = 'sun';
  sun.castShadow = true;
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .02;
  if(track.data.endless)sun.shadow.radius=1.65;
  let texel = 0, currentQuality = quality, space = false;
  function setQuality(next: Quality) {
    currentQuality = next;
    const { shadowMapSize: size, shadowRange: range, shadows } = QUALITY[next];
    sun.castShadow = !space && shadows;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.mapSize.set(size, size);
    Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 800 });
    sun.shadow.camera.updateProjectionMatrix();
    texel = 2 * range / size;
  }
  setQuality(quality);
  scene.add(sun, sun.target);
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, dir).normalize();
  const marker = new URLSearchParams(location.search).get('debugSun') === '1'
    ? new THREE.Mesh(new THREE.SphereGeometry(12), new THREE.MeshBasicMaterial({ color: '#FF00FF', fog: false })) : null;
  if (marker) scene.add(marker);

  let currentTime=NaN;
  const lastPosition=new THREE.Vector3();
  function setTime(hour:number) {
    if(!track.data.endless||space||hour===currentTime)return;
    currentTime=hour;
    const angle=(hour-6)/24*Math.PI*2;
    const elev=Math.sin(angle)*.79;
    // The road runs north-east relative to the solar path. At noon the sun
    // still lights one flank of the car instead of projecting its shadow
    // entirely beneath/behind the vehicle from the chase camera.
    dir.set(Math.cos(angle),elev,-.45).applyAxisAngle(new THREE.Vector3(0,1,0),.85).normalize();
    right.crossVectors(dir,new THREE.Vector3(0,1,0)).normalize(); up.crossVectors(right,dir).normalize();
    const daylight=Math.max(0,Math.min(1,(dir.y+.08)/.28));
    const night=dir.y<-.08;
    if(night){dir.y=Math.max(.25,-dir.y);dir.normalize();right.crossVectors(dir,new THREE.Vector3(0,1,0)).normalize();up.crossVectors(right,dir).normalize();}
    const dusk=Math.max(0,1-Math.abs(dir.y)/.32)*daylight;
    const warm=new THREE.Color('#fff5dc').lerp(new THREE.Color('#ff9b62'),dusk);
    sun.color.copy(night?new THREE.Color('#9ab7ef'):warm); sun.intensity=night?.22:env.sunIntensity*daylight;
    scene.environmentIntensity=night?.075:.025+.425*daylight;
    const dark=new THREE.Color('#101a30');
    roadFog.color.copy(dark).lerp(new THREE.Color('#c9d6e3').lerp(new THREE.Color('#d19983'),dusk),daylight);
    canopy.sky.copy(roadFog.color).multiplyScalar(scene.environmentIntensity);
    if(sky){sky.visible=!night; sky.material.uniforms.sunPosition.value.copy(dir);}
    if(clouds){clouds.dome.visible=!night;clouds.dome.material.uniforms.sunColor.value.copy(warm);}
    scene.background=night?dark:null;
    // Update the shadow anchor even while the time slider is changed from a paused screen.
    update(lastPosition);
  }
  function setSpace(probe: THREE.Texture | null) {
    const active = probe !== null;
    if(!track.data.endless||space===active)return;
    space=active;
    scene.environment = probe ?? reflection.texture;
    if(active){
      if(sky)sky.visible=false;
      if(clouds)clouds.dome.visible=false;
      if(marker)marker.visible=false;
      scene.background=new THREE.Color('#03040a');
      scene.fog=null;
      // The tangent chart always points +X at the hot rim. Only the car's
      // normals rotate with its heading, never the light with the camera.
      scene.environmentIntensity=6.5;
      sun.color.set('#ffe2b7');sun.intensity=1.65;sun.castShadow=false;
      dir.set(1,.36,0).normalize();
      right.crossVectors(dir,new THREE.Vector3(0,1,0)).normalize();up.crossVectors(right,dir).normalize();
      update(lastPosition);
    } else {
      if(marker)marker.visible=true;
      scene.fog=roadFog;
      sun.castShadow=QUALITY[currentQuality].shadows;
      currentTime=NaN;setTime(track.timeOfDay);
    }
  }
  function update(carPos: THREE.Vector3, cameraPos = carPos) {
    lastPosition.copy(carPos);
    if(track.data.endless&&sky){sky.position.copy(cameraPos);sky.updateMatrix();}
    if(track.data.endless&&!space&&currentTime!==track.timeOfDay){setTime(track.timeOfDay);return;}
    if(!space)clouds?.update();
    const x = Math.round(carPos.dot(right) / texel) * texel;
    const y = Math.round(carPos.dot(up) / texel) * texel;
    sun.target.position.copy(right).multiplyScalar(x).addScaledVector(up, y).addScaledVector(dir, carPos.dot(dir));
    sun.position.copy(sun.target.position).addScaledVector(dir, 400);
    sun.target.updateMatrixWorld();
    marker?.position.copy(cameraPos).addScaledVector(dir, 900);
  }
  function dispose() {
    scene.environment = scene.background = null;
    reflection.dispose();
    hdr?.dispose();
    clouds?.dispose();
    if (sky) {
      sky.removeFromParent();
      sky.geometry.dispose();
      sky.material.dispose();
    }
    if (marker) {
      marker.removeFromParent();
      marker.geometry.dispose();
      marker.material.dispose();
    }
    scene.remove(sun, sun.target);
    sun.dispose();
  }
  setTime(track.timeOfDay);
  return { sun, canopy, update, setTime, setSpace, setQuality, dispose };
}

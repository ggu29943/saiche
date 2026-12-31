import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { AssetManager } from '@/assets/assetManager';
import type { Track } from '@/track/track';
import { smoothstep } from '@/math/scalar';
import { sunVector } from './daylight';
import { canopyLight } from './foliage';
import { loadMenuProbe } from './menuProbe';
import { createClouds } from './clouds';
import { QUALITY, type Quality } from './quality';

export async function setupEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer,
  track: Track, assets: AssetManager, quality: Quality, menuSignal?: AbortSignal) {
  const env = track.data.environment;
  const coastal = track.data.id === 'coast';
  const alpine = !coastal && !track.data.endless;
  const entry = (await assets.loadManifest()).env[track.data.id];
  const hdr = track.data.endless ? null : await assets.loadHDR(entry?.hdri);
  const dir = new THREE.Vector3(...sunVector(track.data)).normalize();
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
      if (alpine) {
        // Less aerosol overhead than at sea level. Keep a warm circumsolar
        // lobe, and mask out the lower half of the sky in the diffuse probe.
        u.turbidity.value = 2.5;
        u.mieCoefficient.value = .0032;
        sky.material.fragmentShader = sky.material.fragmentShader.replace(
          'gl_FragColor = vec4( retColor, 1.0 );', `
            float elevation = smoothstep(.0,.49,direction.y);
            float halo = pow(max(cosTheta,0.),18.);
            vec3 zenith = retColor * vec3(.22,.412,.695);
            vec3 scatter = vec3(.59,.80,1.04) + vec3(.81,.35,.072) * max(cosTheta,0.);
            vec3 air = mix(scatter,zenith,elevation);
            air += vec3(1.84,.86,.35) * halo;
            air = mix(air,retColor, sundisk);
            gl_FragColor = vec4(mix(vec3(.143,.152,.160),air,smoothstep(-.015,.10,direction.y)),1.);`);
      }
      if (coastal) {
        u.turbidity.value = 6.6;
        u.rayleigh.value = 2.91;
        u.mieCoefficient.value = .009;
        u.mieDirectionalG.value = .84;
        // Forward scatter is concentrated along the sun's bearing. Keep
        // the zenith cool, including in the diffuse and wet-road probes.
        sky.material.fragmentShader = sky.material.fragmentShader.replace(
          'gl_FragColor = vec4( retColor, 1.0 );',
          `float haze = exp(-5.6 * max(direction.y, 0.0));
           float azimuth = .5 + .5 * cosTheta;
           float glow = pow(max(cosTheta,0.),11.);
           float peak = max(max(retColor.r,retColor.g),retColor.b);
           vec3 spectral = retColor / (1. + .83*peak);
           vec3 upper = vec3(.09,.162,.299) + spectral * vec3(.28,.34,.56);
           vec3 low = mix(vec3(.86,.29,.181),vec3(2.15,.795,.182),azimuth);
           vec3 skyLight = mix(upper,low,haze*(.75+.22*azimuth));
           skyLight += vec3(.68,.136,.062) * exp(-17.*abs(direction.y-.127)) * azimuth;
           skyLight += vec3(1.66,.51,.074)*glow + vec3(3.24,1.76,.47)*pow(glow,14.);
           skyLight = mix(skyLight,retColor*vec3(1.,.67,.34),sundisk);
           gl_FragColor = vec4(mix(vec3(.158,.118,.104),skyLight,
                                  smoothstep(-.048,.018,direction.y)),1.);`,
        );
      }
      if (track.data.endless) {
        // 规格未指定：低太阳高度时加长光程，暖光留在地平线，天顶仍为冷色。
        // 只在生成一次的环境探针里遮住地平线以下的天空。太阳高光由实时光源提供。
        u.roadProbe = { value: 1 };
        u.twilight = { value: 0 };
        sky.material.fragmentShader = sky.material.fragmentShader
          .replace('uniform vec3 up;', 'uniform vec3 up; uniform float roadProbe, twilight;')
          .replace('gl_FragColor = vec4( retColor, 1.0 );', `
            float late = 1.0 - smoothstep(.04, .48, vSunDirection.y);
            float air = exp(-4.8 * max(direction.y, 0.0));
            float toward = max(cosTheta,0.);
            float halo = pow(toward,14.);
            vec3 zenith = retColor*vec3(.24,.51,.79);
            vec3 skyLight = mix(zenith,vec3(.65,.913,1.14),air);
            skyLight += vec3(1.32,.78,.36)*halo;
            vec3 sunset = mix(vec3(.125,.189,.36),vec3(.96,.371,.161),air);
            sunset += vec3(1.,.46,.12)*air*toward;
            sunset += vec3(2.16,.73,.19)*halo + vec3(2.85,1.68,.50)*pow(halo,12.);
            skyLight = mix(skyLight,sunset,late);
            skyLight = mix(skyLight,retColor*mix(vec3(1.),vec3(1.,.73,.36),late),sundisk);
            vec3 blueHour = mix(vec3(.014,.026,.064),vec3(.064,.108,.178),air * air);
            blueHour += vec3(.035,.058,.085) * pow(max(cosTheta,0.), 16.);
            skyLight = mix(skyLight, blueHour, twilight);
            if (roadProbe > .5) {
              skyLight = mix(vec3(.078,.094,.077), min(skyLight,vec3(1.8)), smoothstep(-.08,.18,direction.y));
            }
            gl_FragColor = vec4(skyLight, 1.0);`);
      }
      u.sunPosition.value.copy(dir);
      const skyOnly = new THREE.Scene();
      skyOnly.add(sky);
      reflection = cached ?? pmrem!.fromScene(skyOnly, 0, .1, 20000);
      if (track.data.endless) u.roadProbe.value = 0;
      // In the game draw sky, clouds and distant water in that order, after opaque scenery.
      sky.material.transparent = true;
      clouds = createClouds(track.data, dir);
      scene.add(sky, clouds.dome);
    }
  } finally {
    pmrem?.dispose();
  }
  scene.environment = reflection.texture;
  scene.environmentIntensity = coastal ? .74 : alpine ? .39 : .45;
  scene.backgroundIntensity = env.exposure;
  const roadFog = new THREE.Fog(coastal ? '#df9d80' : '#96b2cc', env.fogNear, env.fogFar);
  // 规格未指定：近景保留对比度，远坡按太阳高度融入天光，海岸的低斜光穿过更多湿空气。
  if (!track.data.endless) {
    roadFog.near = Math.min(45, env.fogNear);
    roadFog.far = env.fogFar * (coastal ? .47 : .525);
  }
  scene.fog = roadFog;

  // The static probe must not overwrite the live time-of-day colour on async readback.
  const canopy = track.data.endless ? { sky: roadFog.color.clone(), sun: dir }
    : 'sky' in reflection ? { sky: reflection.sky.multiplyScalar(scene.environmentIntensity), sun: dir }
    : canopyLight(renderer, reflection, scene.fog.color, scene.environmentIntensity, dir);
  const sun = new THREE.DirectionalLight(env.sunColor, env.sunIntensity * env.exposure);
  if (alpine) { sun.color.set('#ffdbac'); sun.intensity = 4.68; }
  if (coastal) sun.intensity = 5.55;
  sun.name = 'sun';
  sun.castShadow = true;
  let texel = 0, currentQuality = quality, space = false;
  function fitShadows() {
    const { shadowMapSize, shadowRange } = QUALITY[currentQuality];
    // 规格未指定：低角度下放宽投影范围，容纳长树影。PCFSoft 的滤波宽度也随世界像素增大。
    const lowSun = 1 - smoothstep(.10, .70, dir.y);
    const range = shadowRange * (1 + (track.data.endless ? .28 * lowSun : 0));
    texel = 2 * range / shadowMapSize;
    const camera = sun.shadow.camera;
    Object.assign(camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 800 });
    camera.updateProjectionMatrix();
    // Bias is in normalized shadow depth, not metres. Keep the offset below half a texel.
    sun.shadow.bias = -.22 * texel / (camera.far - camera.near);
    sun.shadow.normalBias = .44 * texel;
    sun.shadow.radius = 1.05 + .79 * lowSun;
  }
  function setQuality(next: Quality) {
    currentQuality = next;
    const { shadowMapSize: size, shadows } = QUALITY[next];
    sun.castShadow = !space && shadows;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.mapSize.set(size, size);
    fitShadows();
  }
  setQuality(quality);
  // Diffuse sky and ground bounce keep the car's shaded flank readable without
  // lifting the exposure of the whole frame or softening the sun's highlight.
  const bounce = new THREE.HemisphereLight(coastal ? '#b7d0ff' : '#dbecff', coastal ? '#c2927d' : '#b7aa91', coastal ? 1.27 : .16);
  if (alpine) { bounce.color.set('#c1dcfb'); bounce.groundColor.set('#b0abaa'); bounce.intensity = .98; }
  scene.add(sun, sun.target, bounce);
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
    // The sky remains luminous for a while after the sun crosses the horizon.
    // Reuse the same shadow light for moonlight, fading it in after sunset.
    const elevation = dir.y;
    const daylight = smoothstep(-.04, .19, elevation);
    const dusk = 1 - smoothstep(.04, .48, elevation);
    const twilight = 1 - smoothstep(-.19, .06, elevation);
    const moon = 1 - smoothstep(-.33, -.015, elevation);
    dir.y = Math.max(.025,Math.abs(elevation));
    dir.normalize();
    right.crossVectors(dir,new THREE.Vector3(0,1,0)).normalize();
    up.crossVectors(right,dir).normalize();
    fitShadows();
    // Direct light reddens at low altitude; diffuse skylight continues to
    // illuminate the opposite bank, instead of tinting the whole road orange.
    sun.color.set('#ffe6bf').lerp(new THREE.Color('#ffab62'),dusk).lerp(new THREE.Color('#a0bff5'),twilight);
    sun.intensity = (4.42 + dusk * .68) * daylight + .89 * moon;
    bounce.intensity = .95 + .15*dusk - .46*twilight;
    bounce.color.set('#bbd6f6').lerp(new THREE.Color('#b8c9f2'),dusk).lerp(new THREE.Color('#9fb9e9'),twilight);
    bounce.groundColor.set('#b2aa98').lerp(new THREE.Color('#ae8675'),dusk).lerp(new THREE.Color('#757b9a'),twilight);
    scene.environmentIntensity = .392 - .072 * dusk - .155 * twilight;
    roadFog.near = 43;
    roadFog.far = 1150 - 172*dusk;
    roadFog.color.set('#9bbbd7').lerp(new THREE.Color('#e8a67d'),dusk).lerp(new THREE.Color('#475e78'),twilight);
    canopy.sky.set('#c0dcf6').lerp(new THREE.Color('#cac7dc'),dusk).lerp(new THREE.Color('#91aaca'),twilight)
      .multiplyScalar(scene.environmentIntensity);
    if (sky) {
      sky.visible = true;
      sky.material.uniforms.sunPosition.value.copy(dir);
      sky.material.uniforms.twilight.value = twilight;
    }
    if (clouds) {
      clouds.dome.visible = true;
      const u = clouds.dome.material.uniforms;
      u.sunColor.value.copy(sun.color).multiplyScalar(1 - .94 * twilight);
      u.lightColor.value.set('#fff7eb').lerp(new THREE.Color('#ffbd83'),dusk).lerp(new THREE.Color('#495b73'),twilight);
      u.shadeColor.value.set('#7b95ac').lerp(new THREE.Color('#795e70'),dusk).lerp(new THREE.Color('#1d2c47'),twilight);
    }
    scene.background = null;
    // Update the shadow anchor even while the time slider is changed from a paused screen.
    update(lastPosition);
  }
  function setSpace(probe: THREE.Texture | null) {
    const active = probe !== null;
    if(!track.data.endless||space===active)return;
    space=active;
    bounce.visible = !active;
    scene.environment = probe ?? reflection.texture;
    if(active){
      if(sky)sky.visible=false;
      if(clouds)clouds.dome.visible=false;
      if(marker)marker.visible=false;
      scene.background=new THREE.Color('#03040a');
      scene.fog=null;
      // The tangent chart always points +X at the hot rim. Only the car's
      // normals rotate with its heading, never the light with the camera.
      // 规格未指定：明亮的盘面已进入环境探针，只给星空和暗部适量补光。
      scene.environmentIntensity=1.61;
      sun.color.set('#ffecd3');sun.intensity=1.78;sun.castShadow=false;
      dir.set(1,.48,0).normalize();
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
    scene.remove(sun, sun.target, bounce);
    sun.dispose();
  }
  setTime(track.timeOfDay);
  return { sun, canopy, update, setTime, setSpace, setQuality, dispose };
}

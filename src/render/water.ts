import { Color, Mesh, MeshPhysicalMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RepeatWrapping, Scene,
  ShaderMaterial, Vector3, type WebGLRenderTarget } from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import type { AssetManager } from '@/assets/assetManager';
import type { TrackData } from '@/track/types';
import { QUALITY, type Quality } from './quality';
import { seaOcclusion } from './seaOcclusion';

export async function buildWater(scene: Scene, track: TrackData, assets: AssetManager, quality: Quality) {
  const { sea, sunDirection, sunColor } = track.environment;
  if (!sea) return null;
  const manifest = await assets.loadManifest();
  const normals = await assets.loadTexture(manifest.env[track.id]?.waterNormals);
  const geometry = new PlaneGeometry(10000, 10000);
  const waterColor = sea.color;
  let size: number = QUALITY[quality].waterTex;
  if (normals) normals.wrapS = normals.wrapT = RepeatWrapping;
  const surface = normals ? new Water(geometry, {
    textureWidth: size, textureHeight: size, waterNormals: normals, sunDirection: new Vector3(...sunDirection).normalize(),
    sunColor, waterColor, fog: true,
  }) : new Mesh(geometry, new MeshPhysicalMaterial({
    color: waterColor, roughness: .28, metalness: 0, reflectivity: .18, envMapIntensity: .22,
  }));
  // 规格未指定：远水在雾的尽头或相机远裁切距离的九成处融入同方向的天空。
  const horizonEnd = { value: QUALITY[quality].viewDistance * .9 };
  const horizonBlend = (depression: string) => `
    #ifdef USE_FOG
      float end = min(fogFar, horizonEnd);
      float horizon = smoothstep(min(fogNear, 0.5 * end), end, vFogDepth);
      // From a low shore camera, the fog range spans only a couple of pixels.
      // Let the last degree above the surface converge to the same sky as well.
      gl_FragColor.a *= (1.0 - horizon) * smoothstep(0.001, 0.025, ${depression});
    #endif`;
  if (surface instanceof Water) {
    // 规格未指定：沿岸涌浪与横风细浪共用原先四次法线采样。保留 Water 的
    // 镜像相机与裁剪平面，反射、潮下散射和太阳闪光在场景线性空间合成。
    const material = surface.material;
    material.uniforms.horizonEnd = horizonEnd;
    material.fragmentShader = `
      #include <common>
      #include <packing>
      #include <bsdfs>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      uniform sampler2D mirrorSampler, normalSampler;
      uniform vec3 eye, sunDirection, sunColor, waterColor;
      uniform float time, horizonEnd;
      varying vec4 mirrorCoord, worldPosition;

      vec2 slope(vec2 uv) {
        return texture2D(normalSampler,uv).rg * 2. - vec2(.986,1.05);
      }

      void main() {
        #include <logdepthbuf_fragment>
        vec3 toEye = eye - worldPosition.xyz;
        float dist = length(toEye);
        vec3 outDir = toEye / dist;
        vec2 p = worldPosition.xz;
        vec2 wind = slope(p * vec2(.0026,.0044) - time*vec2(.002,.009));
        vec2 swell = slope(p * vec2(.006,.015) - time*vec2(.002,.023) + wind*.043);
        vec2 chop = slope(mat2(.019,.013,-.008,.029)*p + time*vec2(.011,.021) + swell*.061);
        vec2 capillary = slope(mat2(.041,-.018,.034,.075)*p - time*vec2(.017,.042) + wind*.12);
        float farW = smoothstep(12.,160.,dist);
        float fetch = clamp(.86 + 1.13*wind.x + .32*swell.y, .42, 1.25);
        // Fine ripples disappear below a pixel well before the broad swell.
        float fine = 1. - smoothstep(.11,1.2,max(length(dFdx(p)),length(dFdy(p))));
        vec2 tilt = .13*wind + .34*swell + fetch*((.23+.08*fine)*chop + .22*fine*capillary);
        vec3 N = normalize(vec3(tilt.x, 1., tilt.y));
        vec2 uv = mirrorCoord.xy / mirrorCoord.w;
        vec2 bend = (viewMatrix * vec4(tilt.x,0.,tilt.y,0.)).xy;
        uv += vec2(-.14*bend.x,.23*dot(tilt,outDir.xz));
        vec3 sky = texture2D(mirrorSampler,clamp(uv, .002, .998)).rgb;
        sky *= 1. / (1. + .38 * max(0.,max3(sky)-1.));
        float facing = clamp(dot(N,outDir),0.,1.);
        // An unresolved distant wave field scatters some light into the ocean.
        float fresnel = .043 + (.83 - .26*farW) * pow(1.-facing,4.);
        vec3 scatter = mix(vec3(.022,.116,.122),waterColor,.45+.55*farW);
        scatter *= (.66 + .32*facing + .31*wind.y + .19*swell.x);
        float sun = clamp(dot(reflect(-outDir,N),sunDirection),0.,1.);
        vec3 sparkle = sunColor*(1.72*pow(sun,310.)+.12*pow(sun,30.));
        float visibility = getShadowMask();
        vec3 water = mix(scatter*(.66+.34*visibility), sky, fresnel) + sparkle*visibility;
        gl_FragColor = vec4(water, mix(.62,1.,farW));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${horizonBlend('outDir.y')}
      }`;
  } else {
    surface.material.onBeforeCompile = shader => {
      shader.uniforms.horizonEnd = horizonEnd;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 seaPosition;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nseaPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 seaPosition;\nuniform float horizonEnd;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 toEye = cameraPosition - seaPosition;
          float farW = smoothstep(10.0, 160.0, length(toEye));
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.08, .30, .36), .2), diffuseColor.rgb, farW);
          diffuseColor.a *= mix(.58, 1.0, farW);`)
        .replace('#include <fog_fragment>', horizonBlend('normalize(toEye).y'));
    };
  }
  surface.receiveShadow = true;
  surface.material.transparent = true;
  surface.material.onBeforeRender = (_renderer, _scene, camera) => {
    if (camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera) horizonEnd.value = camera.far * .9;
  };
  surface.renderOrder = -1;
  surface.name = 'sea';
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = sea.level;
  surface.updateMatrix();
  surface.matrixAutoUpdate = false;

  // A grazing ray through transparent water can miss the finite seabed. Fill
  // only those clear depth pixels, behind real sand and only within clear water.
  const deepWater = new Mesh(geometry, new ShaderMaterial({
    uniforms: { deepColor: { value: new Color(waterColor).multiplyScalar(.40) } },
    transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      varying vec3 seaPosition;
      void main() {
        seaPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 clip = projectionMatrix * viewMatrix * vec4(seaPosition, 1.0);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: `
      varying vec3 seaPosition;
      uniform vec3 deepColor;
      void main() {
        float d = distance(cameraPosition, seaPosition);
        if (d >= 200.0) discard;
        float depression = (cameraPosition.y - seaPosition.y) / d;
        float alpha = (1.0 - smoothstep(160.0, 200.0, d)) * smoothstep(.001, .025, depression);
        gl_FragColor = vec4(deepColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  deepWater.name = 'deep-water-background';
  deepWater.renderOrder = surface.renderOrder - .5;
  deepWater.position.copy(surface.position);
  deepWater.rotation.copy(surface.rotation);
  deepWater.matrixAutoUpdate = false;
  deepWater.updateMatrix();
  scene.add(deepWater, surface);

  let hidden: ReturnType<typeof seaOcclusion> | undefined;
  function setTerrain(terrain: PlaneGeometry) {
    if (surface instanceof Water) hidden = seaOcclusion(terrain, surface.position.y);
  }
  let reflection: WebGLRenderTarget | null = null;
  const previous = scene.onBeforeRender;
  // Water r169 keeps its framebuffer private. The mirror pass exposes that target
  // as the active one, so we can resize it and release its depth buffer on unload.
  const capture: Scene['onBeforeRender'] = function (...args) {
    previous.apply(scene, args);
    const target = args[0].getRenderTarget();
    if (target && surface instanceof Water && target.texture === surface.material.uniforms.mirrorSampler.value) {
      reflection = target;
      if (!hidden) scene.onBeforeRender = previous;
    } else if (reflection && hidden) {
      // Warm the full mirror once. Never unhide Water during its own nested render.
      surface.visible = deepWater.visible = !hidden(args[2]);
    }
  };
  if (surface instanceof Water) scene.onBeforeRender = capture;
  function setQuality(next: Quality) {
    size = QUALITY[next].waterTex;
    reflection?.setSize(size, size);
  }
  function update(dt: number) {
    if (surface instanceof Water) surface.material.uniforms.time.value += dt * .5;
    else if (surface.material.envMap !== scene.environment) {
      // An explicit probe enables the water material's own reflection intensity.
      surface.material.envMap = scene.environment;
      surface.material.envMapRotation.copy(scene.environmentRotation);
    }
    if (reflection && reflection.width !== size) reflection.setSize(size, size);
  }
  function dispose() {
    if (scene.onBeforeRender === capture) scene.onBeforeRender = previous;
    reflection?.dispose();
  }
  return { surface, update, setTerrain, setQuality, dispose };
}

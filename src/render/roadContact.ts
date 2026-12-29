import { Matrix4, Quaternion, Vector3 } from 'three';
import type { CarView } from './carView';
import type { TrackMaterials } from './materials';

// 规格未指定：在实际路面材质上计算车底和四个接地点的局部遮蔽。
// 不画悬空的透明面片，坡道、路肩、路缘之间也不会出现相交的暗片。
export function roadContact(mats: Pick<TrackMaterials,'asphalt' | 'grass' | 'gravel' | 'kerb'>, car: CarView) {
  const toCar = new Matrix4(), inverse = new Quaternion();
  const patches = car.cfg.wheels.map(() => new Vector3());
  for (const material of [mats.asphalt, mats.grass, mats.gravel, mats.kerb]) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '-road-contact';
    material.onBeforeCompile = (shader,renderer) => {
      compile.call(material,shader,renderer);
      shader.uniforms.toCar = { value: toCar };
      shader.uniforms.patches = { value: patches };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform mat4 toCar;
          varying vec3 localRoad;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          localRoad = (toCar * modelMatrix * vec4(transformed, 1.)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 localRoad;
          uniform vec3 patches[4];`)
        .replace('#include <opaque_fragment>', `
          if (dot(localRoad, localRoad) < 10.0) {
            vec3 p = abs(localRoad);
            vec2 edge = max(p.xz - vec2(.67, 1.52), vec2(0.));
            float body = (1. - smoothstep(.0, .68, dot(edge, edge)))
                       * (1. - smoothstep(.04, .72, p.y));
            float tyre = 0.;
            for (int i=0; i<4; ++i) {
              vec3 delta = (localRoad - patches[i]) * vec3(2.8, 5., 1.85);
              tyre = max(tyre, 1. - smoothstep(.03, 1., dot(delta, delta)));
            }
            outgoingLight *= (1. - .56 * body) * (1. - .78 * tyre);
          }
          #include <opaque_fragment>`);
    };
  }
  return () => {
    // Work in the interpolated model's frame, not the next physics step.
    const { carRoot, modelOffset } = car;
    toCar.copy(modelOffset.matrixWorld).invert();
    inverse.copy(carRoot.quaternion).invert();
    const origin = modelOffset.position;
    for (let i = 0; i < patches.length; ++i) {
      car.wheelOffset(i, patches[i]).applyQuaternion(inverse).sub(origin);
      patches[i].y -= car.cfg.wheel.radius;
    }
  };
}

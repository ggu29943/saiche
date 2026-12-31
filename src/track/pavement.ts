import type { MeshStandardMaterial } from 'three';

// d, s are in metres. Paint and wear use the actual banking and contact
// shader, with no overlaid decal planes or extra draw calls on the road.
export function finishCircuit(asphalt: MeshStandardMaterial, start: number) {
  asphalt.customProgramCacheKey = () => 'circuit-surface';
  asphalt.onBeforeCompile = shader => {
    shader.uniforms.startLine = { value: start };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 roadProfile;
        varying vec4 pavement;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        pavement = vec4(uv * 8., roadProfile);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 pavement;
        uniform float startLine;
        float stripe(float d, float width, float pixel) {
          return (1. - smoothstep(max(0.,width-pixel),width+pixel,abs(d))) * min(1.,width/pixel);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 m = pavement.xy;
        float edge = pavement.z - abs(m.x);
        float lateral = max(.003,.55*fwidth(m.x));
        float longitudinal = max(.006,.5*fwidth(m.y));
        float rubber = 0.;
        float paint = stripe(edge-.20,.090,lateral);
        // Four stagger-free grid rows fit the actual spawn slots. The painted
        // brackets are just outside the tyre envelope on either side.
        float row = startLine-m.y;
        if (row>2. && row<34.) {
          vec2 grid = vec2(abs(m.x)-1.60, mod(row-2.,8.)-4.);
          float line = stripe(abs(grid.x)-1.25,.037,lateral);
          float bar = stripe(abs(grid.y)-2.39,.037,longitudinal);
          paint = max(paint, max(line*step(1.82,abs(grid.y))*step(abs(grid.y),2.39),
                                 bar*step(abs(grid.x),1.285)));
        }
        #ifdef USE_MAP
          // Longitudinal wear on the geometric line through successive apexes.
          float aggregate = texture2D(map,m*vec2(.037,.013)).r;
          float seal = texture2D(map,m*vec2(.096,.0066)+vec2(.02,0.)).g;
          float grains = texture2D(map,m*vec2(.47,.37)).g;
          float grit = smoothstep(.019,.092,grains);
          float lane = m.x - pavement.w;
          float tread = abs(abs(lane) - .86);
          rubber = .29*(1.-smoothstep(.04,.69,tread)) + .23*(1.-smoothstep(.54,2.35,abs(lane)));
          rubber *= .45 + .88*smoothstep(.011,.054,aggregate);
          rubber += .12 * (1.-smoothstep(.0,.21,tread)) * smoothstep(.008,.051,seal);
          float infill = smoothstep(.011,.061,seal);
          float dust = 1.-smoothstep(.05,1.08,edge+1.8*aggregate);
          // A cold paving joint and a rough shoulder, broken by the aggregate.
          float joint = stripe(abs(m.x)-3.66+aggregate*.27,.014,lateral);
          diffuseColor.rgb *= vec3(.915,1.,1.14) * (.71+5.4*aggregate+.22*infill+.16*grit-.37*joint) * (1.-.65*rubber);
          diffuseColor.rgb += vec3(.047,.033,.019)*(grit+.12)*dust;
          paint *= .57+.18*grit+.18*infill;
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.66,.649,.565),paint);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor-.34*rubber+.075*paint,.41,1.);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Sky light in the exposed aggregate. Tyre deposits and grid paint
        // don't scatter this light as strongly as the untreated surface.
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.141,.17,.196) * (1.-paint);`);
  };
}

// Distances to the kerb and guard stay valid where the road widens. The
// outer strip shares the same material, so the mowing lines cross its seam.
export function finishApron(material: MeshStandardMaterial, grass: boolean) {
  material.customProgramCacheKey = () => grass ? 'cut-turf' : 'raked-trap';
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 roadProfile;
        varying vec4 apron;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        apron=vec4(uv*4.,roadProfile);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 apron;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
          float d=abs(apron.x), g=abs(apron.w-d);
          float small=texture2D(map,apron.xy*vec2(.095,.056)+.23).g;
          float large=texture2D(map,apron.xy*vec2(.031,.017)).r;
          float toe=1.-smoothstep(.012,.48,g);
          float edge=1.-smoothstep(.0,.37,d-apron.z+small*.84-.11);
          ${grass ? `
            float mow=.5+.5*sin(.543*apron.y+.066*d+.34*large);
            float row=smoothstep(.34,.66,mow);
            float gold=smoothstep(.085,.31,large+small*.14);
            diffuseColor.rgb *= mix(vec3(.53,.82,1.07),vec3(1.09,1.08,.84),gold) * (.88+.14*row);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.116,.071,.039)*(.62+small),edge*.77);
          ` : `
            float rake=.5+.5*cos(27.*d+3.1*small+2.*large);
            rake *= 1.-smoothstep(.018,.115,fwidth(d));
            diffuseColor.rgb *= vec3(.87,.86,.84)*(.34+.49*large+.78*small+.13*rake);
            diffuseColor.rgb *= 1.-.51*edge;
          `}
          diffuseColor.rgb *= 1.-.60*toe;
        #endif`);
  };
}

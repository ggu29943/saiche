import { Box3, DoubleSide, Mesh, PlaneGeometry, RepeatWrapping, ShaderMaterial, Vector3, type Color, type DirectionalLight, type Texture } from 'three';
import { limitSpan, type Span } from './visibleSpan';
import type { Quality } from './quality';

// The texture carries a measured height field and its two octahedral slopes.
// Displace a coarse mesh for real parallax, shade the crags at texel resolution.
export function buildRange(field: Texture, quality: Quality, sun: DirectionalLight, dir: Vector3,
  landscape: 'valley' | 'coast' | 'endless', haze?: Color) {
  const coast=landscape==='coast', endless=landscape==='endless';
  const [columns, rows] = { low: [576, 23], medium: [864, 32], high: [1152, 45] }[quality];
  field.wrapS = RepeatWrapping;
  field.needsUpdate = true;
  const material = new ShaderMaterial({
    side: DoubleSide,
    defines:coast ? { COASTAL_DIVIDE:1 } : endless ? { GLACIAL_PASS:1 } : {},
    uniforms: {
      field: { value: field }, keyDirection: { value: dir }, keyColor: { value: sun.color },
      mountainHaze:{ value: haze ?? sun.color },
      irradiance: { get value() { return sun.intensity; } },
    },
    vertexShader: `
      uniform sampler2D field;
      varying vec3 viewRay;
      varying vec2 atlas, radial;
      varying float altitude;
      void main() {
        #ifdef COASTAL_DIVIDE
          // Only the inland half of the basin, tapering to two low capes.
          // The open southern horizon remains entirely water and sky.
          atlas = vec2(.344 + uv.x*.77,uv.y);
          float a = uv.x*3.932 - .40;
        #elif defined(GLACIAL_PASS)
          // The high skyline is on the far side of the streaming radius.
          // Keep it centred along the unbounded axis only. A long, smooth
          // bearing change avoids a jump when a 400 m section retires.
          float a = uv.x * 6.2831853;
          atlas = vec2(.111+uv.x+.061*sin(cameraPosition.z*.00016),uv.y);
        #else
          atlas = uv;
          float a = uv.x * 6.2831853;
        #endif
        radial = vec2(cos(a),sin(a));
        float height = textureLod(field,atlas,.85).r * 496. - 48.;
        #ifdef COASTAL_DIVIDE
          float envelope = smoothstep(-.38,.28,radial.y);
          float folded = .78+.21*sin(a*13.+1.1)+.15*cos(a*9.);
          altitude = (height * .66*folded + 34.)*envelope-24.;
          vec2 xz = vec2(-20.,-214.) + radial * (685. + uv.y*678.);
        #elif defined(GLACIAL_PASS)
          float rise = .83+.27*sin(a*4.+.92)+.108*cos(a*13.-1.1)+.057*cos(a*27.);
          altitude = (height+48.)*rise-68.;
          vec2 xz = vec2(0.,cameraPosition.z)+radial*(1112.+uv.y*933.);
        #else
          altitude = height;
          vec2 xz = vec2(68.,231.) + radial * (639. + uv.y*720.);
        #endif
        vec3 p = vec3(xz.x, altitude, xz.y);
        viewRay = p - cameraPosition;
        vec4 clip = projectionMatrix * viewMatrix * vec4(p,1.);
        // Background ridges extend beyond low quality's ordinary far plane.
        // Keep their mutual depth order without sacrificing precision on the road.
        clip.z = min(clip.z, .99999*clip.w + .000002*clip.w*uv.y);
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform sampler2D field;
      uniform vec3 keyDirection, keyColor, mountainHaze;
      uniform float irradiance;
      varying vec3 viewRay;
      varying vec2 atlas, radial;
      varying float altitude;
      void main() {
        vec3 texel = texture2D(field,atlas).rgb;
        vec2 slope = texel.gb * 2. - 1.;
        vec2 normalXZ = slope.x * vec2(-radial.y,radial.x) + slope.y * radial;
        vec3 N = normalize(vec3(normalXZ.x, 1.-dot(abs(slope), vec2(1.)), normalXZ.y));
        float h = texel.r * 496. - 48.;
        #ifdef COASTAL_DIVIDE
          vec3 earth = mix(vec3(.038,.068,.079),vec3(.153,.129,.122),smoothstep(80.,195.,h));
        #else
        float ridge = h + 73.*(1.-N.y) + slope.x*16.;
        float bedrock = smoothstep(109., 184., ridge);
        vec3 earth = mix(vec3(.025,.062,.040),vec3(.207,.203,.195),bedrock);
        float scree = smoothstep(.47,.87,N.y);
        float snow = smoothstep(231.,266.,h + 95.*(scree-.58) - 28.*dot(N,keyDirection));
        earth = mix(earth,vec3(.91,.938,.972),snow);
        #endif
        vec3 sunlit = keyColor * max(0.,dot(N,keyDirection)) * irradiance / 3.14159;
        vec3 bounce = vec3(.235,.343,.49)*(.53+.47*N.y);
        vec3 face = earth * (sunlit + bounce);
        float d = length(viewRay);
        float forward = max(0.,dot(normalize(viewRay),keyDirection));
        #ifdef COASTAL_DIVIDE
          float mist = 1.-exp(-d*.00071*exp(-max(0.,altitude)*.004));
          vec3 air = mix(vec3(.246,.205,.308),vec3(1.17,.449,.195),pow(forward,6.));
        #elif defined(GLACIAL_PASS)
          // The streamed terrain disappears into the same air at this
          // distance. Only the high faces break through that haze.
          float clear = smoothstep(0.,239.,altitude);
          float mist = 1.-clear*(.53-.19*smoothstep(1200.,2050.,d));
          vec3 air = mountainHaze * (1.+clear*(.21*pow(forward,6.)-.16));
          face = earth * (sunlit + mountainHaze*(.28+.47*N.y));
        #else
          float mist = 1.-exp(-d*.00055*exp(-max(0.,altitude)*.0031));
          vec3 air = mix(vec3(.208,.37,.59),vec3(.97,.76,.63),forward*forward);
        #endif
        gl_FragColor = vec4(mix(face,air,mist),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const n = coast ? Math.round(columns*.63) : columns;
  const geometry = new PlaneGeometry(1,1,n,rows);
  const mesh = new Mesh(geometry,material);
  // The vertex shader puts these UVs on an annulus. Group its triangles
  // by bearing so a chase camera can skip the ridges behind the driver.
  const indices = geometry.index!;
  const spans: Span[] = [];
  const p = new Vector3();
  const x = coast ? -20 : endless ? 0 : 68;
  const z = coast ? -214 : endless ? 0 : 231;
  const inner = coast ? 685 : endless ? 1112 : 639;
  const outer = coast ? 1363 : endless ? 2045 : 1359;
  for (let i=0; i<n; i++) {
    const start = i*rows*6;
    if (i%12 === 0) spans.push({start, bounds:new Box3()});
    const box = spans[spans.length-1].bounds;
    for (let j=i; j<=i+1; j++) {
      const a = coast ? j/n*3.932-.40 : j/n*2*Math.PI;
      box.expandByPoint(p.set(x+inner*Math.cos(a),-128,z+inner*Math.sin(a)));
      box.expandByPoint(p.set(x+outer*Math.cos(a),636,z+outer*Math.sin(a)));
    }
    for (let j=0; j<rows; j++) {
      const k = j*(n+1)+i, l = k+n+1;
      indices.setXYZ(start+6*j,k,l,k+1);
      indices.setXYZ(start+6*j+3,l,l+1,k+1);
    }
  }
  limitSpan(mesh, spans, endless?'followZ':'fixed');
  mesh.name = coast?'coastal-range':endless?'glacier-range':'alpine-divide';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

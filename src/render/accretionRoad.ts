import * as THREE from 'three';
import type { CarView } from './carView';
import { hash2 } from '@/math/noise';
import {
  ACCRETION_MASS_SCALE,
  ACCRETION_INNER_RADIUS, ACCRETION_INNER_RIM, accretionOrbitAngle, localAccretionPosition,
} from './accretionOrbit';
import { captureDisk, lightClearSurfaces, PHOTON_IMPACT, starlight, TILE_SIZE } from './accretionLighting';
export { ACCRETION_ORBIT_RADIUS } from './accretionOrbit';

// A single spatial model for both the material underneath the vehicle and the
// lensed image of its far side. Local straight-road physics remain untouched;
// the travelled distance advances an orbital chart around the hole.
const skyVertex = `
  varying vec3 vRay;
  void main() {
    vRay=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`;
const skyFragment = `
  varying vec3 vRay;
  uniform float flow;
  uniform vec2 grainBasis;
  uniform vec3 observer;
  uniform vec3 tyres[4];
  ${starlight}
  const float INNER=${ACCRETION_INNER_RADIUS};
  const float RIM=${ACCRETION_INNER_RIM};
  const float OUTER=15.2;

  vec2 soften(vec2 p){
    vec2 f=fract(p);
    return floor(p)+f*f*(3.-2.*f);
  }

  // Schwarzschild null ray in its orbital plane. u=Rs/r, u''=1.5u²-u. Integrate
  // only up to an equatorial crossing, not along every metre of a ray.
  // Taylor steps include u through fifth order and its slope through fourth.
  float crossing(float u,float slope,float angle){
    float h=angle/10.;
    for(int i=0;i<10;i++){
      float k=3.*u-1.;
      float a=u*(1.5*u-1.), b=k*slope;
      float c=k*a+3.*slope*slope, e=k*b+9.*a*slope;
      u+=h*(slope+h*(a*.5+h*(b/6.+h*(c/24.+h*e/120.))));
      slope+=h*(a+h*(b*.5+h*(c/6.+h*e/24.)));
      if(u<=0.||u>=1.)return 0.;
    }
    return RS/u;
  }

  // Premultiplied radiance. The dark lanes are just as opaque as the
  // bright ones; coverage changes only on the two edges of the annulus.
  vec4 disk(vec2 p,float angularMomentum,float footprint,bool local,float fold){
    float r=length(p);
    if(r<INNER||r>OUTER+.4)return vec4(0.);
    float coverage=smoothstep(INNER,INNER+RIM,r)*(1.-smoothstep(OUTER-1.6,OUTER+.4,r));
    float dr=r-INNER;
    float orbit=atan(p.y,p.x)/TAU;
    // A razor-thin plane nearly collapses the far side to a single azimuth.
    // Spread its emitting layer along the ray's angular momentum. Sample
    // the same orbiting plasma continuously from the shoulders to the crest.
    float lane=dr;
    if(fold>0.){
      orbit+=fold*.0045*angularMomentum;
      vec4 swirl=noiseAt(soften(vec2(.43*dr,(orbit-.001*flow)*256.)),footprint);
      lane-=fold*(.32+.58*swirl.x+.33*swirl.z);
      dr+=fold*(.23*swirl.y+.31*swirl.z);
    }
    // Use a bounded shear. Each layer is periodic in azimuth, so even
    // after a long drive it cannot wind up into a series of tight rings.
    vec4 w=noiseAt(soften(vec2(dr*1.2,(orbit-flow*.00075)*256.)),footprint*4.);
    vec4 cloud=noiseAt(soften(vec2(dr*4.,(orbit-flow*.001)*256.)+1.3*w.xy),footprint*5.);
    vec2 uv=vec2(dr*18.,(orbit-flow*.0013)*512.)+1.8*w.zw+1.15*cloud.yx;
    vec4 mist=noiseAt(soften(uv),footprint*18.);
    vec4 dust=noiseAt(vec2(193.*dr,(orbit-flow*.00135)*512.)+.81*mist.wz+2.34*cloud.yw,footprint*193.);
    float eddy=.49*w.y+.36*cloud.z+.22*mist.y+.17*dust.x;
    float column=smoothstep(-.27,.44,eddy);
    float beaming=clamp(angularMomentum*sqrt(1.-RS/r)/r,-1.,1.);
    float doppler=1./(1.-.29*beaming);
    // 规格未指定：在同一轨道坐标中分别计算宽幅辉光、拉长的热流与细丝。
    // 纹理沿方位角周期闭合，近场与远端的透镜像共享这层辐射。
    vec4 veil=noiseAt(vec2(dr*8.,(orbit-flow*.00085)*256.)+w.wy+.65*cloud.yz,footprint*8.);
    float density=clamp(.45+.48*w.y+.38*veil.y+.23*cloud.x+.17*mist.z,.0,1.);
    float radial=lane+.065*w.x+.033*cloud.x+.009*veil.z;
    vec2 flowUV=vec2(radial*11.,(orbit-.0013*flow)*256.);
    vec4 plumes=noiseAt(soften(flowUV+cloud.xy*.71),footprint*11.);
    vec4 filaments=noiseAt(vec2(radial*62.,(orbit-.0011*flow)*512.)+1.25*plumes.yz+.52*mist.wx,footprint*62.);
    float braid=.46*plumes.x+.32*filaments.z+.31*cloud.y+.21*w.z;
    float gas=smoothstep(-.29,.39,braid);
    float crest=smoothstep(-.08,.46,filaments.y+.38*plumes.x+.2*dust.y);
    float thread=smoothstep(.12,.46,dust.w+.28*filaments.x);
    // The dense, fast inner flow is nearly white. The outer lanes become
    // optically cooler, leaving blue-grey scattered light in the troughs.
    float core=gauss(radial-.72,.77);
    float mantle=gauss(radial-2.56,2.44);
    float band=gauss(radial-3.44,1.28);
    float energy=core*(.61+1.74*gas)+mantle*(.025+.175*gas*gas+.095*density);
    energy+=band*(1.06*thread+.56*crest*crest)*(.32+gas)+.046*column*mantle;
    vec3 smoke=mix(vec3(.002,.006,.018),vec3(.016,.026,.069),density);
    vec3 body=smoke*(.52+column+.32*dust.x);
    vec3 gold=mix(vec3(1.,.61,.29),vec3(1.,.8,.56),.5+.5*beaming);
    vec3 white=vec3(1.,.948,.878);
    vec3 temperature=mix(gold,white,smoothstep(.18,.95,energy));
    vec3 plasma=temperature*energy;
    plasma+=vec3(.38,.49,.74)*band*max(0.,.2*filaments.w+.17*mist.y);
    if(fold>0.){
      // Keep gaps in the lensed arc, never a second constant-width rim.
      float stream=smoothstep(-.38,.44,braid+.4*veil.y);
      float bright=gauss(radial-.75,1.21);
      vec3 folded=mix(gold,white,stream)*bright*(.16+2.3*stream*stream);
      folded+=vec3(.51,.43,.38)*gauss(radial-2.17,1.3)*gas*density;
      plasma=mix(plasma,folded,fold);
    }
    vec3 grains=vec3(0.);
    if(footprint<.03){
      vec2 particles=rotateOrbit(p,grainBasis)*42.;
      grains=stars(particles,footprint*42.)*(.098+density*density*1.12);
      grains+=stars(particles*2.09+25.,footprint*88.)*(.10+.64*density);
      grains*=1.-smoothstep(.009,.03,footprint);
    }
    // 规格未指定：辐射值在盘面自身降低约 0.23 EV，平滑压住小面积热斑。
    // 按相同的比例缩放三个通道，避免高亮区被逐通道截成一片白色。
    vec3 color=.85*(body+plasma+grains)*doppler*doppler;
    color/=1.+.37*max(0.,max(color.r,max(color.g,color.b))-1.18);
    if(local){
      vec2 delta=(rotateOrbit(p,vec2(orbitBasis.x,-orbitBasis.y))-vec2(-ORBIT+carX/METRES,0.))*METRES;
      // Contact dims the emitting dust even where no directional shadow can fall.
      if(dot(delta,delta)<9.){
        float occlusion=0.;
        vec2 hub=vec2(0.);
        float contact=0.;
        for(int i=0;i<4;i++){
          hub+=.25*tyres[i].xy;
          contact+=.25*tyres[i].z;
          vec2 diff=delta-tyres[i].xy;
          float d2=dot(diff,diff);
          // A tight core and a soft penumbra. Their outer edge disappears
          // before the 3 m bounds, even with the longest wheelbase.
          float patchCore=max(0.,1.-d2*10.);
          float soft=max(0.,1.-d2*1.14);
          occlusion=max(occlusion,tyres[i].z*(.35*patchCore*patchCore+.32*soft*soft));
        }
        // Scattering is slightly weaker below the chassis; the emitting
        // layer stays bright, unlike a shadow thrown onto an asphalt road.
        vec2 axis=normalize(tyres[0].xy+tyres[1].xy-tyres[2].xy-tyres[3].xy+vec2(1e-6));
        vec2 q=delta-hub;
        vec2 dist=abs(vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x))));
        float under=(1.-smoothstep(.29,1.17,dist.y))*(1.-smoothstep(1.2,2.4,dist.x));
        color*=(1.-occlusion)*(1.-.41*under*contact);
      }
    }
    return vec4(coverage*color,coverage);
  }

  void main(){
    vec3 O=observer,D=normalize(vRay);
    O.xz=rotateOrbit(O.xz,orbitBasis);
    D.xz=rotateOrbit(D.xz,orbitBasis);
    float pixel=length(fwidth(D))*.63;
    float eye=length(O), u=RS/eye, lapse=sqrt(1.-u);
    vec3 axis=O/eye;
    float ca=clamp(-dot(axis,D),-1.,1.);
    vec3 lateral=D+ca*axis;
    float sa=max(length(lateral),.00001);
    vec3 across=lateral/sa;
    float critical=CRITICAL*lapse/eye;
    float b=sa/critical;
    float spin=(O.z*D.x-O.x*D.z)/lapse;
    bool captured=ca>0.&&b<1.;
    vec3 color=vec3(0.);
    // The disk and the ray plane meet along a diameter. Test the nearest
    // crossing first, so no stars or secondary image shine through solid gas.
    float direct=D.y<0.?-O.y/D.y:1e5;
    vec2 flatPoint=O.xz+direct*D.xz;
    // Resolve the car footprint on its exact local tangent plane. Blend out
    // at distance so that only the geodesic determines the far disk image.
    float local=1.-smoothstep(1.5,4.,direct);
    float footprint=clamp(pixel*direct/max(.05,-D.y),.00025,.12);
    vec4 front=vec4(0.);
    if(local>=1.){
      front=disk(flatPoint,spin,footprint,true,0.);
    }else if(ca>0.||D.y<0.){
      float angle=atan(axis.y,-across.y);
      vec2 line=across.xz*axis.y-axis.xz*across.y;
      line/=max(length(line),.000001);
      float slope=u*lapse*ca/sa;
      float r=crossing(u,slope,angle);
      vec2 p=mix(line*r,flatPoint,local);
      // Upward rays never meet the flat plane. Its distance (1e5 above)
      // would blur every ray on the arch to the same maximum footprint.
      // At grazing incidence many azimuths share a pixel. Ease the fine
      // streaks in only as the image peels away from the horizontal disk.
      float fold=smoothstep(1.6,2.94,angle)*smoothstep(.015,.185,across.y)*(1.-local);
      float curvedFootprint=min(.12,pixel*(4.+r*r));
      front=disk(p,spin,mix(footprint,curvedFootprint,fold),local>0.,fold);
      // The next crossing is on the opposite half of the same diameter.
      // Only escaping near-critical rays can reach the disk after a half turn.
      if(front.a<1.&&ca>0.&&b>=1.&&b<1.48){
        float backRadius=crossing(u,slope,angle+TAU*.5);
        front+=(1.-front.a)*disk(-line*backRadius,spin,.16,false,0.);
      }
    }
    if(front.a<1.){
      if(!captured){
        vec3 bent=deflect(D,axis,across,u,ca,sa,critical);
        color=lensedSky(bent,axis,across,ca,b,pixel);
      }
      if(ca>0.){
        float d=b-1.;
        float shift=clamp(spin/CRITICAL,-1.,1.);
        float light=1.+.68*shift;
        float edge=gauss(d-.001,.004);
        float corona=.32*gauss(d-.002,.019)+.054*gauss(d-.04,.105);
        color+=light*(edge*vec3(3.25,2.94,2.62)+corona*vec3(.81,.59,.41));
      }
    }
    color=front.rgb+(1.-front.a)*color;
    // Shallow optical haze over the disk, strongest toward the inner rim.
    float grazing=gauss(D.y+.044,.043);
    float facing=smoothstep(.34,.88,ca);
    color+=grazing*mix(vec3(.021,.025,.035),vec3(.052,.040,.032),facing);
    gl_FragColor=vec4(color,1.);
  }
`;

export const SPACE_STAR_CHUNK = 320;
export const SPACE_STAR_RADIUS = 5;
const STARS_PER_CHUNK = 48;
const STAR_COUNT = STARS_PER_CHUNK * (2*SPACE_STAR_RADIUS+1);
export function spaceStarChunkIndices(z: number) {
  const center=Math.floor(z/SPACE_STAR_CHUNK);
  return Array.from({length:2*SPACE_STAR_RADIUS+1},(_,i)=>center-SPACE_STAR_RADIUS+i);
}

export function buildAccretionRoad(scene: THREE.Scene, renderer: THREE.WebGLRenderer, entryZ: number, entryX = 0) {
  const root=new THREE.Group(); root.name='accretion-road'; scene.add(root);
  // Cool zenith, warm reflected light from the emitting plane.
  const diskLight = new THREE.HemisphereLight(0xadc7ff, 0xffe5ce, 1.06);
  root.add(diskLight);
  const flow={value:0}, observer={value:new THREE.Vector3()}, carX={value:0};
  const orbitBasis={value:new THREE.Vector2(1,0)}, grainBasis={value:new THREE.Vector2(1,0)};
  const tyres = { value: Array.from({ length: 4 }, () => new THREE.Vector3()) };
  const offset = new THREE.Vector3();
  // 规格未指定：只在隐藏地图生成一张噪声纹理，星空、星尘与盘面共用。
  const stride=TILE_SIZE*4;
  const bytes=new Uint8Array(stride*TILE_SIZE);
  for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(hash2(i%stride,Math.floor(i/stride),151)*256);
  const noiseMap=new THREE.DataTexture(bytes,TILE_SIZE,TILE_SIZE);
  noiseMap.wrapS=noiseMap.wrapT=THREE.RepeatWrapping;
  noiseMap.magFilter=noiseMap.minFilter=THREE.LinearFilter;
  noiseMap.generateMipmaps=false;
  noiseMap.needsUpdate=true;
  const reflectedSky = { noiseMap: { value: noiseMap }, orbitBasis, carX };
  const skyMaterial=new THREE.ShaderMaterial({
    side:THREE.BackSide, depthTest:false, depthWrite:false,
    vertexShader:skyVertex, fragmentShader:skyFragment,
    uniforms:{...reflectedSky,flow,grainBasis,observer,tyres},
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(900,32,20),skyMaterial);
  sky.name='black-hole-sky'; sky.renderOrder=-1000; sky.frustumCulled=false;
  const entryAngle=accretionOrbitAngle(entryZ);
  orbitBasis.value.set(Math.cos(entryAngle),Math.sin(entryAngle));
  observer.value.fromArray(localAccretionPosition(entryX,1,0));
  const probe=captureDisk(renderer,sky);
  root.add(sky);
  // Near the player: real world-space landmarks that move past the camera as it travels.
  // A fixed pool is rebuilt only when crossing a chunk, not on every frame.
  const speed={value:0};
  // Camera-facing motes preserve parallax even when orbiting the car.
  const starsGeometry=new THREE.PlaneGeometry(2,2);
  const starsMat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{starSpeed:speed,observer},
    vertexShader:`
      uniform float starSpeed;
      uniform vec3 observer;
      varying vec2 coord;
      varying vec3 tint;
      void main(){
        vec4 eye=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        coord=position.xy;
        float radius=length(instanceMatrix[0].xyz);
        vec2 dir=(modelViewMatrix[2].xy+modelViewMatrix[2].z*eye.xy/max(1.,-eye.z));
        dir=normalize(dir+vec2(.00001));
        vec2 offset=dir*position.x*(1.+starSpeed*1.6)+vec2(-dir.y,dir.x)*position.y;
        eye.xy+=offset*radius;
        tint=instanceColor*smoothstep(10.,28.,-eye.z)*(1.-smoothstep(130.,360.,-eye.z));
        // Foreground sparkle would break up the otherwise clear silhouette.
        vec3 ray=normalize(instanceMatrix[3].xyz-cameraPosition);
        float eyeDistance=length(observer);
        float u=${ACCRETION_MASS_SCALE}/eyeDistance;
        float shadow=${PHOTON_IMPACT}*sqrt(1.-u)/eyeDistance;
        float cosEdge=sqrt(1.-shadow*shadow);
        tint*=1.-smoothstep(cosEdge-.035,cosEdge,dot(ray,normalize(-observer)));
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying vec2 coord;
      varying vec3 tint;
      void main(){
        float r2=dot(coord,coord);
        gl_FragColor=vec4(tint,exp(-22.*r2)*.65+.065*exp(-4.*r2));
      }
    `,
  });
  const stars=new THREE.InstancedMesh(starsGeometry,starsMat,STAR_COUNT);
  stars.name='accretion-speed-stars'; stars.frustumCulled=false; root.add(stars);
  const pose=new THREE.Object3D(), color=new THREE.Color();
  let lastChunk=NaN;
  function updateStars(z:number){
    const center=Math.floor(z/SPACE_STAR_CHUNK);
    if(center===lastChunk)return;
    lastChunk=center;
    let i=0;
    for(const chunk of spaceStarChunkIndices(z))for(let j=0;j<STARS_PER_CHUNK;j++){
      const near=j<32, side=(j%2===0)?1:-1;
      const x=side*(near?13+hash2(chunk,j,611)*14:33+hash2(chunk,j,611)*135);
      const y=near ? .55+hash2(chunk,j,519)*3.8:3+hash2(chunk,j,519)*36;
      const at=chunk*SPACE_STAR_CHUNK+(j+.25+hash2(chunk,j,319)*.5)/STARS_PER_CHUNK*SPACE_STAR_CHUNK;
      const scale=(near ? .055 : .14)+hash2(chunk,j,822)*(near ? .13 : .26);
      pose.position.set(x,y,at);pose.scale.setScalar(scale);pose.updateMatrix();
      stars.setMatrixAt(i,pose.matrix);
      const warmth=hash2(chunk,j,544);
      color.setRGB(1.0+.7*warmth,1.45-.60*warmth,2.3-1.45*warmth);
      stars.setColorAt(i++,color);
    }
    stars.instanceMatrix.needsUpdate=true;if(stars.instanceColor)stars.instanceColor.needsUpdate=true;
  }
  let restoreSurfaces: (() => void) | undefined;
  function setVisible(visible: boolean) {
    root.visible = visible;
    if (!visible) {
      restoreSurfaces?.();
      restoreSurfaces = undefined;
    }
  }
  function update(z:number,dt:number,speedKmh:number,camera:THREE.Camera,reduced:boolean,car?:CarView){
    // Whole turns for all drift rates, with no phase jump on wrap.
    flow.value=(flow.value+Math.max(0,dt))%20000;
    speed.value=reduced?0:Math.min(1,Math.abs(speedKmh)/240);
    sky.position.copy(camera.position);
    // The same exact tangent chart rotates the eye and its outgoing rays.
    // There is no forward offset of the gravitational center; it stays to
    // the left of the car, even as the travelled distance wraps the orbit.
    // Compute the orthonormal bases once, before rounding to GPU precision.
    const angle=accretionOrbitAngle(z), grainAngle=-flow.value*.001*2*Math.PI;
    orbitBasis.value.set(Math.cos(angle),Math.sin(angle));
    grainBasis.value.set(Math.cos(grainAngle),Math.sin(grainAngle));
    observer.value.fromArray(localAccretionPosition(camera.position.x,camera.position.y,camera.position.z-z));
    carX.value=car?.carRoot.position.x ?? 0;
    if (car) {
      restoreSurfaces ??= lightClearSurfaces(car, reflectedSky);
      for (let i = 0; i < tyres.value.length; i++) {
        car.wheelOffset(i, offset);
        const gap = car.carRoot.position.y + offset.y - car.cfg.wheel.radius;
        tyres.value[i].set(offset.x, offset.z, 1 - THREE.MathUtils.smoothstep(gap, .01, .18));
      }
    }
    updateStars(z);
  }
  function dispose(){
    setVisible(false);
    root.removeFromParent();
    stars.dispose(); starsGeometry.dispose(); starsMat.dispose();
    probe.dispose();
    sky.geometry.dispose(); skyMaterial.dispose(); noiseMap.dispose();
  }
  return {setVisible,update,dispose,reflection:probe.texture};
}

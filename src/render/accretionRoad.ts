import * as THREE from 'three';
import { hash2 } from '@/math/noise';
import { ACCRETION_ORBIT_RADIUS, ACCRETION_METRES_PER_RADIUS, ACCRETION_MASS_SCALE, accretionOrbitAngle, localAccretionPosition } from './accretionOrbit';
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
  uniform float orbitAngle;
  uniform vec3 observer;
  uniform float carX;
  // Centaurus A-inspired massive central object, deliberately compressed
  // to game scale. Camera, orbital radius and local metres stay fixed.
  const float RS=${ACCRETION_MASS_SCALE};
  const float CRITICAL=2.598076*RS;
  const float INNER=3.02*RS;
  const float OUTER=15.2;
  const float ORBIT=${ACCRETION_ORBIT_RADIUS.toFixed(1)};
  const float METRES=${ACCRETION_METRES_PER_RADIUS.toFixed(1)};
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
  float gauss(float x,float w){return exp(-x*x/(w*w));}
  vec3 rotateOrbit(vec3 p,float angle){
    float c=cos(angle),s=sin(angle);
    return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);
  }
  float starField(vec2 p,float seed,float size){
    vec2 cell=floor(p);
    vec2 offset=vec2(hash(cell+seed),hash(cell+seed+61.3))*.74+.13;
    float power=pow(hash(cell+seed+12.0),3.0);
    float d=length(fract(p)-offset);
    float aa=clamp(max(fwidth(p.x),fwidth(p.y))*.42,.012,.24);
    return (1.0-smoothstep(size+power*.04,size+power*.04+aa,d))*power;
  }
  vec3 cosmos(vec3 d){
    vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
    float cloud=pow(max(0.0,0.5+0.5*sin(d.x*6.5+d.y*13.0+sin(d.z*5.0)*3.1)),5.0);
    vec3 color=vec3(.003,.005,.014)+cloud*vec3(.021,.030,.056);
    color+=vec3(.57,.76,1.02)*starField(uv*vec2(340.,210.),11.,.023)*1.55;
    color+=vec3(1.0,.77,.56)*starField(uv*vec2(153.,108.),31.,.037)*1.30;
    return color;
  }
  // Smooth periodic angular noise: the lattice wraps at a complete orbit,
  // avoiding seams at atan's branch cut. Hashes are arithmetic rather than
  // trigonometric, and all octaves have fixed bounded cost.
  float plasmaHash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*.1031);
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float polarNoise(float rad,float angle,float cells){
    vec2 p=vec2(rad,fract(angle*.15915494309)*cells);
    vec2 i=floor(p), f=fract(p), u=f*f*(3.0-2.0*f);
    float y0=i.y, y1=mod(i.y+1.0,cells);
    return mix(mix(plasmaHash(vec2(i.x,y0)),plasmaHash(vec2(i.x+1.0,y0)),u.x),
      mix(plasmaHash(vec2(i.x,y1)),plasmaHash(vec2(i.x+1.0,y1)),u.x),u.y);
  }
  float filamentRidge(float n,float sharpness){
    return pow(clamp(1.0-abs(n*2.0-1.0),0.0,1.0),sharpness);
  }
  // A conservative analytic footprint prevents fine gas fibres shimmering at
  // the distant, grazing view. Nearby strands retain their full structure.
  float detailWeight(float frequency,float footprint){
    return 1.0-smoothstep(.75,2.10,frequency*footprint);
  }
  // Finite annulus, with a differentially rotating, turbulent plasma photosphere.
  // Its density and filaments are generated in the same orbital coordinates
  // at the player, far side and lensed images: nothing is painted in screen space.
  vec4 diskSample(vec3 p,vec3 incoming,float distanceFromEye,bool nearSurface){
    float r=length(p.xz);
    if(r<INNER||r>OUTER+.8)return vec4(0.);
    float phi=atan(p.z,p.x);
    float omega=flow*.76*pow(4.0/max(r,3.0),1.5);
    float a=phi-omega;
    // A dense, fine-grained photosphere rather than broad luminous curls.
    // Differential orbit shear stretches small gas clumps tangentially;
    // the radial warp is deliberately shallow so the disk never looks like lava.
    float footprint=max(.00035,distanceFromEye*.00095/max(.095,abs(incoming.y)));
    float eddy=polarNoise(r*3.1,a,84.0);
    float swirlW=detailWeight(9.0,footprint);
    float swirl=mix(.5,polarNoise(r*9.0,a+.008*(eddy-.5),271.0),swirlW);
    float cloudW=detailWeight(19.0,footprint);
    float cloud=mix(.5,polarNoise(r*19.0+.42*swirl,a+.0027*(eddy-.5),581.0),cloudW);
    float warped=r+.049*(eddy-.5)+.023*(swirl-.5)+.009*(cloud-.5);
    float spiral=a+.24*log(r/INNER)+.005*(swirl-.5);
    float mediumW=detailWeight(32.0,footprint);
    float medium=.5;
    if(mediumW>.001)medium=polarNoise(warped*32.0,spiral,619.0);
    float columnNoise=mix(.5,medium,mediumW);
    float strandW=detailWeight(88.0,footprint);
    float strand=.5;
    if(strandW>.001)strand=polarNoise(warped*88.0+.43*medium,spiral+.0009*(swirl-.5),1213.0);
    float fibreW=detailWeight(196.0,footprint);
    float fibre=.5;
    if(fibreW>.001)fibre=polarNoise(warped*196.0+.59*strand,spiral+.00039*(medium-.5),2731.0);
    float hairW=detailWeight(376.0,footprint);
    float hair=.5;
    if(hairW>.001)hair=polarNoise(warped*376.0+.62*fibre,spiral+.00017*(strand-.5),5039.0);

    // Tiny smooth clumps and narrow filaments are filtered toward their
    // mean radiance at a distance, not left as flickering point sparkle.
    float ridge=mix(.18,filamentRidge(strand,4.1),strandW);
    float thread=mix(.13,filamentRidge(hair,6.0),hairW);
    float grain=mix(.43,smoothstep(.20,.86,fibre),fibreW);
    float fleck=mix(.16,smoothstep(.59,.86,.68*fibre+.32*hair),fibreW);
    float tuft=smoothstep(.22,.76,.42*columnNoise+.33*cloud+.25*swirl);
    float column=.46+1.34*tuft+.45*eddy;
    float body=1.0-exp(-column);

    // Concentrate the very hot white/ivory emission at the inner photosphere.
    // The driving radius is in the much cooler, coal-brown outer disk.
    // Radial radiance falloff is separate from the opaque material density.
    float radialHeat=exp(-1.50*max(0.,r-INNER-.35));
    float innerRim=gauss(r-(INNER+.69),.49);
    float hot=clamp(.88*radialHeat+.28*innerRim,0.,1.);
    float density=smoothstep(INNER,INNER+.22*RS,r)*(1.0-smoothstep(OUTER-1.6,OUTER+.4,r));
    vec3 tangent=vec3(-p.z,0.,p.x)/max(r,.001);
    float boost=pow(1.0/(1.0-.28*dot(tangent,-incoming)),2.0);
    vec3 coal=mix(vec3(.0017,.0016,.0021),vec3(.10,.035,.012),hot);
    vec3 gas=mix(vec3(.012,.007,.005),vec3(2.9,1.78,.84),hot);
    vec3 gold=mix(vec3(.066,.029,.010),vec3(4.8,3.25,1.92),hot);
    vec3 ivory=mix(vec3(.34,.146,.049),vec3(8.0,6.4,4.5),hot);
    float veil=.68+.32*smoothstep(.15,.85,eddy);
    float luminous=(.24+.76*tuft)*veil;
    float microLight=.035+.28*smoothstep(.40,.85,grain)+.40*ridge;
    float highlights=(.20*thread+.35*fleck+.12*ridge)*luminous;
    // Diffuse warm self-scattering builds a low, soft photospheric glow,
    // strongest toward the inner hot gas and at grazing viewing angles.
    float grazing=pow(1.0-clamp(abs(incoming.y),0.,1.),2.0);
    vec3 selfScatter=vec3(.22,.105,.042)*exp(-1.10*(r-INNER))*grazing*(.38+.62*body);
    vec3 emission=(coal+gas*body*(.085+.23*tuft)+gold*microLight*luminous
      +ivory*highlights+selfScatter)*boost;
    if(nearSurface){
      // Soft local wheel/contact footprint on the same disk intersection.
      vec3 local=rotateOrbit(p,-orbitAngle);
      vec2 delta=(local.xz-vec2(-ORBIT+carX/METRES,0.))*METRES;
      float shadow=exp(-pow(delta.x/1.12,2.0)-pow(delta.y/2.25,2.0));
      emission*=1.0-.84*shadow;
    }
    // The visible disk body is optically thick, including its dark gaps;
    // only the finite inner/outer rims smoothly fade into open space.
    return vec4(emission*density,density);
  }
  vec3 addDisk(vec3 col,vec4 layer){
    return col*(1.0-layer.a)+layer.rgb;
  }
  void main(){
    vec3 O=rotateOrbit(observer,orbitAngle);
    vec3 D=rotateOrbit(normalize(vRay),orbitAngle);
    // Two-segment gravitational lens approximation. Impact parameter b comes
    // from the actual view ray and BH center, in fixed orbital-space units. A weak
    // field 2/b bend grows rapidly near the critical photon capture impact
    // parameter; rays that fall below it return no background.
    float tLens=-dot(O,D);
    vec3 B=O+tLens*D;
    float b=length(B);
    bool forward=tLens>0.;
    bool captured=forward&&b<CRITICAL;
    vec3 bent=D;
    if(forward&&!captured){
      float nearCritical=max(.0001,b/CRITICAL-1.0);
      float weak=2.0*RS/max(b,.001)+.60*RS*RS/pow(max(b,CRITICAL),2.0);
      float strong=max(0.,-.82*log(nearCritical)-.17);
      // This is a finite-eye two-segment approximation, not scattering from
      // infinity. Smoothly weight the impulse for grazing/tangential rays:
      // their closest approach lies at the eye and the bent segment must
      // approach the original direction continuously at tLens=0.
      float finiteWeight=smoothstep(0.,.62,tLens/length(O));
      float bend=min(3.06,(weak+strong)*finiteWeight);
      bent=normalize(D*cos(bend)-B/max(b,.001)*sin(bend));
    }
    vec3 color=captured?vec3(.0004,.0006,.0012):cosmos(bent);
    if(forward){
      // Back half of the SAME disk, seen along the bent rather than initial
      // direction. This creates the upper/lower lensed images around the hole.
      if(!captured&&abs(bent.y)>.00008){
        float t=-B.y/bent.y;
        if(t>0.&&t<OUTER*4.0){
          vec3 p=B+bent*t;
          color=addDisk(color,diskSample(p,bent,tLens+t,tLens+t<2.5));
        }
      }
      // Narrow higher-order images: unresolved near-critical winding of
      // photons through the annulus. Energy and Doppler asymmetry are bounded.
      float ring=gauss(b-CRITICAL-.035*RS,.055*RS);
      float halo=gauss(b-CRITICAL-.16*RS,.23*RS);
      float asym=.65+.65*smoothstep(-.85,.85,dot(normalize(B+vec3(.0001)),normalize(cross(vec3(0.,1.,0.),O))));
      // Narrow white-gold photon ring and a broad, low-opacity warm halo.
      // Both depend on the actual ray impact parameter; the central capture
      // shadow remains dark and the right-hand sky remains open.
      float warmHaze=gauss(b-CRITICAL-.31*RS,.64*RS)*
        smoothstep(CRITICAL-.10*RS,CRITICAL+.17*RS,b);
      color+=vec3(3.35,2.40,1.47)*(ring*.82+halo*.15)*asym;
      color+=vec3(.155,.076,.032)*warmHaze*asym;
    }
    // Foreground annulus intersection, including in front of the critical
    // silhouette. It is driven by the same point and orbital flow as the
    // far image, and may reveal dark space outside the disk's finite edge.
    if(abs(D.y)>.00008){
      float t=-O.y/D.y;
      if(t>0.&&(!forward||t<tLens)&&t<OUTER*5.0){
        vec3 p=O+D*t;
        color=addDisk(color,diskSample(p,D,t,true));
      }
    }
    // A soft upper/lower halo is confined to the actual lens impact parameter.
    // Use compressive exposure rather than saturating the entire disk.
    color=vec3(1.0)-exp(-color*1.04);
    gl_FragColor=vec4(color,1.0);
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

export function buildAccretionRoad(scene: THREE.Scene) {
  const root=new THREE.Group(); root.name='accretion-road'; scene.add(root);
  const flow={value:0}, orbitAngle={value:0}, observer={value:new THREE.Vector3()}, carX={value:0};
  const skyMaterial=new THREE.ShaderMaterial({
    side:THREE.BackSide, depthTest:false,depthWrite:false, vertexShader:skyVertex,fragmentShader:skyFragment,uniforms:{flow,orbitAngle,observer,carX},
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(900,32,20),skyMaterial);
  sky.name='black-hole-sky'; sky.renderOrder=-1000; sky.frustumCulled=false; root.add(sky);
  // Near the player: real world-space landmarks that move past the camera as it travels.
  // A fixed pool is rebuilt only when crossing a chunk, not on every frame.
  const speed={value:0};
  const starsMat=new THREE.MeshBasicMaterial({color:0xffffff, fog:false});
  starsMat.onBeforeCompile=shader=>{
    shader.uniforms.starSpeed=speed;
    shader.vertexShader='uniform float starSpeed;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.z*=1.0+starSpeed*2.0;');
  };
  starsMat.customProgramCacheKey=()=> 'accretion-stars-v1';
  const starsGeometry=new THREE.IcosahedronGeometry(1,0);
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
      const scale=(near ? .13 : .18)+hash2(chunk,j,822)*(near ? .28 : .46);
      pose.position.set(x,y,at);pose.scale.set(scale,scale,scale*(1.1+hash2(chunk,j,529)*.65));pose.updateMatrix();
      stars.setMatrixAt(i,pose.matrix);
      const warmth=hash2(chunk,j,544);
      color.setRGB(1.0+.7*warmth,1.45-.60*warmth,2.3-1.45*warmth);
      stars.setColorAt(i++,color);
    }
    stars.instanceMatrix.needsUpdate=true;if(stars.instanceColor)stars.instanceColor.needsUpdate=true;
  }
  function update(z:number,dt:number,speedKmh:number,camera:THREE.Camera,reduced:boolean,x=0){
    flow.value=(flow.value+Math.max(0,dt))%40000;
    speed.value=reduced?0:Math.min(1,Math.abs(speedKmh)/240);
    sky.position.copy(camera.position);
    // The same exact tangent chart rotates the eye and its outgoing rays.
    // There is no forward offset of the gravitational center; it stays to
    // the left of the car, even as the travelled distance wraps the orbit.
    orbitAngle.value=accretionOrbitAngle(z);
    observer.value.fromArray(localAccretionPosition(camera.position.x,camera.position.y,camera.position.z-z));
    carX.value=x;
    updateStars(z);
  }
  function dispose(){
    root.removeFromParent();
    stars.dispose(); starsGeometry.dispose(); starsMat.dispose();
    sky.geometry.dispose(); skyMaterial.dispose();
  }
  return {root,update,dispose};
}

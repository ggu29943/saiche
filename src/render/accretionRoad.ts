import * as THREE from 'three';
import { hash2 } from '@/math/noise';

// The disk is deliberately stylized: a locally straight slice of a fantastical accretion flow.
// No physics positions, vehicle properties or lap progress are rebased.
const skyVertex = `
  varying vec3 vDirection;
  void main() {
    vDirection=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`;
const skyFragment = `
  varying vec3 vDirection;
  uniform float flow;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
  float gaussian(float x,float w){return exp(-x*x/(w*w));}
  float stars(vec2 p,float seed) {
    vec2 cell=floor(p);
    vec2 offset=vec2(hash(cell+seed),hash(cell+seed+61.3))*.66+.17;
    float radius=mix(.026,.084,pow(hash(cell+seed+12.0),4.0));
    float d=length(fract(p)-offset);
    float aa=clamp(max(fwidth(p.x),fwidth(p.y))*.55,.007,.22);
    float dotShape=1.0-smoothstep(radius,radius+aa,d);
    return dotShape*pow(hash(cell+seed+23.0),3.0);
  }
  void main() {
    vec3 d=normalize(vDirection);
    vec3 axis=normalize(vec3(-.09,.19,1.0));
    vec3 u=normalize(cross(vec3(0.,1.,0.),axis));
    vec3 v=cross(axis,u);
    float front=dot(d,axis);
    vec2 p=vec2(dot(d,u),dot(d,v))/max(.05,front);
    float radius=length(p);
    // Bend the star map just outside the shadow, producing a subtle lensing echo.
    float distortion=front>.72 ? .019*gaussian(radius-.176,.11)/max(.11,radius) : 0.0;
    vec3 lensed=normalize(d+(u*p.x+v*p.y)*distortion);
    vec2 uv=vec2(atan(lensed.z,lensed.x)/6.2831853+.5,asin(clamp(lensed.y,-1.,1.))/3.14159265+.5);
    float dust=.5+.5*sin(d.x*5.5+d.y*11.0+sin(d.z*7.0)*2.9);
    vec3 col=vec3(.005,.008,.018)+vec3(.026,.016,.05)*pow(dust,4.0);
    col+=vec3(.55,.72,1.1)*stars(uv*vec2(390.,230.),11.0)*2.0;
    col+=vec3(1.0,.65,.38)*stars(uv*vec2(160.,100.),31.0)*1.8;
    if(front>.58) {
      // A broad, tilted disk, photon ring and luminous lensed arcs around a dark center.
      float c=.97,s=.24;
      vec2 q=mat2(c,-s,s,c)*p;
      float r=length(vec2(q.x,q.y/.30));
      float polar=atan(q.y/.30,q.x);
      float fibers=.52+.28*sin(r*109.0+polar*3.0-flow*2.3)+.20*sin(r*173.0-polar*7.0+flow*1.5);
      float envelope=smoothstep(.14,.23,r)*(1.0-smoothstep(.44,.67,r));
      float disc=envelope*(.26+.74*pow(clamp(fibers,0.0,1.0),2.0));
      float hot=gaussian(r-.205,.075);
      float beaming=mix(.47,1.65,smoothstep(-.39,.39,q.x));
      vec3 plasma=mix(vec3(.86,.10,.035),vec3(2.55,.89,.22),hot);
      col+=plasma*disc*beaming;
      // The upper lensed image arches above the black shadow, the underside is dimmer.
      float theta=atan(q.y,q.x);
      float halo=gaussian(radius-.174,.036);
      float arc=gaussian(radius-(.171+.027*abs(sin(theta))),.012);
      float ring=gaussian(radius-.145,.006);
      col+=vec3(.45,.075,.025)*halo;
      col+=vec3(2.9,1.00,.25)*arc*(.45+.55*smoothstep(-.18,.15,q.y));
      col=mix(vec3(.00025,.0003,.0007),col,smoothstep(.129,.139,radius));
      col+=vec3(3.7,1.55,.53)*ring;
    }
    gl_FragColor=vec4(col,1.0);
  }
`;
const diskVertex = `
  varying vec3 vWorld;
  void main(){
    vWorld=(modelMatrix*vec4(position,1.0)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
  }
`;
const diskFragment = `
  uniform float flow;
  varying vec3 vWorld;
  void main(){
    float x=abs(vWorld.x), z=vWorld.z;
    // Long asymmetric plasma filaments and curved shear bands; no asphalt or lane paint.
    float bend=sin(z*.013+flow*.20)*1.6+sin(z*.0032)*2.8;
    float strands=.5+.5*sin(x*.115+bend+sin(x*.045-z*.024)*.65);
    float fine=.5+.5*sin(x*.81+sin(z*.14+x*.06)*1.8+flow*.8);
    float granule=.5+.5*sin(z*.18+sin(x*.69+z*.07)*2.5-flow*1.2);
    float band=pow(clamp(strands*.75+fine*.25,0.0,1.0),3.0);
    float outside=smoothstep(8.0,20.0,x);
    float intensity=outside*band*(.33+.67*granule);
    vec3 col=mix(vec3(.029,.022,.045),vec3(.065,.014,.016),outside);
    col+=mix(vec3(.80,.11,.028),vec3(1.7,.48,.085),pow(fine,4.0))*intensity;
    col+=vec3(.22,.09,.045)*pow(fine,11.0)*(1.0-outside)*.22;
    // Glowing plasma at the corridor boundary communicates the unchanged physical edge.
    float edge=exp(-pow((x-10.0)/.27,2.0));
    float halo=exp(-pow((x-10.0)/2.7,2.0));
    col+=vec3(1.30,.38,.075)*edge+vec3(.095,.023,.008)*halo;
    float d=length(vWorld.xz-cameraPosition.xz);
    float fog=1.0-smoothstep(370.0,1250.0,d);
    gl_FragColor=vec4(col*fog,1.0);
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
  const flow={value:0};
  const skyMaterial=new THREE.ShaderMaterial({
    side:THREE.BackSide, depthTest:false,depthWrite:false, vertexShader:skyVertex,fragmentShader:skyFragment,uniforms:{flow},
  });
  const sky=new THREE.Mesh(new THREE.SphereGeometry(900,32,20),skyMaterial);
  sky.name='black-hole-sky'; sky.renderOrder=-1000; sky.frustumCulled=false; root.add(sky);
  const diskMat=new THREE.ShaderMaterial({vertexShader:diskVertex,fragmentShader:diskFragment,uniforms:{flow}});
  // World coordinates stay continuous when the plane's position is recentered.
  const diskGeometry=new THREE.PlaneGeometry(2200,3600);
  diskGeometry.rotateX(-Math.PI/2);
  const disk=new THREE.Mesh(diskGeometry,diskMat);disk.name='accretion-driving-surface';disk.position.y=-.018;root.add(disk);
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
      const scale=(near ? .095 : .16)+hash2(chunk,j,822)*(near ? .22 : .43);
      pose.position.set(x,y,at);pose.scale.set(scale,scale,scale*(1.1+hash2(chunk,j,529)*.65));pose.updateMatrix();
      stars.setMatrixAt(i,pose.matrix);
      const warmth=hash2(chunk,j,544);
      color.setRGB(1.0+.7*warmth,1.45-.60*warmth,2.3-1.45*warmth);
      stars.setColorAt(i++,color);
    }
    stars.instanceMatrix.needsUpdate=true;if(stars.instanceColor)stars.instanceColor.needsUpdate=true;
  }
  function update(z:number,dt:number,speedKmh:number,camera:THREE.Camera,reduced:boolean){
    flow.value=(flow.value+Math.max(0,dt))%40000;
    speed.value=reduced?0:Math.min(1,Math.abs(speedKmh)/240);
    sky.position.copy(camera.position);
    disk.position.z=Math.floor(z/SPACE_STAR_CHUNK)*SPACE_STAR_CHUNK;
    updateStars(z);
  }
  function dispose(){
    root.removeFromParent();
    stars.dispose(); starsGeometry.dispose(); starsMat.dispose();
    sky.geometry.dispose(); skyMaterial.dispose(); diskGeometry.dispose(); diskMat.dispose();
  }
  return {root,update,dispose};
}

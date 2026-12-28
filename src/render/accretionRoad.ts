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
    // The driver is on the outer disk, looking past its vast luminous plane toward the shadow.
    vec3 axis=normalize(vec3(-.24,.24,1.0));
    vec3 u=normalize(cross(vec3(0.,1.,0.),axis));
    vec3 v=cross(axis,u);
    float front=dot(d,axis);
    vec2 p=vec2(dot(d,u),dot(d,v))/max(.05,front);
    float radius=length(p);
    float distortion=front>.54 ? .041*gaussian(radius-.315,.18)/max(.19,radius) : 0.0;
    vec3 lensed=normalize(d+(u*p.x+v*p.y)*distortion);
    vec2 uv=vec2(atan(lensed.z,lensed.x)/6.2831853+.5,asin(clamp(lensed.y,-1.,1.))/3.14159265+.5);
    float dust=.5+.5*sin(d.x*5.5+d.y*11.0+sin(d.z*7.0)*2.9);
    vec3 col=vec3(.005,.008,.018)+vec3(.026,.016,.05)*pow(dust,4.0);
    col+=vec3(.55,.72,1.1)*stars(uv*vec2(390.,230.),11.0)*2.0;
    col+=vec3(1.0,.65,.38)*stars(uv*vec2(160.,100.),31.0)*1.8;
    // Far portion of the same disk: the receding local surface fades into this diffuse horizon.
    float plane=gaussian(d.y+.014,.083);
    float planeFilaments=.62+.26*sin(d.y*149.0+5.0*sin(d.x*4.0+d.z*3.0))+.12*sin(d.y*247.0+d.x*11.0);
    col+=vec3(.58,.105,.032)*plane*planeFilaments;
    col+=vec3(.20,.036,.032)*gaussian(d.y+.008,.17);
    if(front>.30) {
      // A huge shadow and Doppler-asymmetric, gravitationally lensed plasma. The outer
      // ellipse fills the horizon and is visibly joined to the material beneath the car.
      float c=.989,s=.148;
      vec2 q=mat2(c,-s,s,c)*p;
      float r=length(vec2(q.x,q.y/.245));
      float polar=atan(q.y/.245,q.x);
      float turbulent=sin(polar*8.0+r*24.0-flow*.20);
      float fibers=.55+.26*sin(r*65.0+polar*3.0+turbulent-flow*.7)+.19*sin(r*117.0-polar*7.0+flow*.32);
      float envelope=smoothstep(.25,.37,r)*(1.0-smoothstep(.94,1.54,r));
      float disc=envelope*(.22+.78*pow(clamp(fibers,0.0,1.0),2.0));
      float hot=gaussian(r-.39,.22);
      float beaming=mix(.42,1.95,smoothstep(-.70,.57,q.x));
      vec3 plasma=mix(vec3(.69,.085,.024),vec3(2.95,.91,.20),hot);
      col+=plasma*disc*beaming;
      float theta=atan(q.y,q.x);
      float upper=smoothstep(-.17,.22,q.y);
      float archRadius=.323+.047*pow(abs(sin(theta)),1.5);
      float halo=gaussian(radius-.33,.065);
      float arc=gaussian(radius-archRadius,.021);
      float echo=gaussian(radius-(archRadius+.058),.020);
      float ring=gaussian(radius-.291,.008);
      float asym=.57+.43*smoothstep(-.29,.28,q.x);
      col+=vec3(.68,.12,.030)*halo;
      col+=vec3(3.0,1.05,.26)*arc*(.48+.72*upper)*asym;
      col+=vec3(.98,.21,.050)*echo*upper*(.4+.6*asym);
      col=mix(vec3(.00016,.00020,.00040),col,smoothstep(.272,.283,radius));
      col+=vec3(4.6,2.04,.68)*ring*asym;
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
  // Filter sub-pixel fine filaments at grazing angles instead of allowing them to flicker.
  float ribbon(float phase,float power){
    float weight=1.0-smoothstep(.60,2.7,fwidth(phase));
    return mix(.18,pow(.5+.5*sin(phase),power),weight);
  }
  void main(){
    float x=vWorld.x, z=vWorld.z;
    // The plasma has a continuous shearing orbital field across the whole disk. The
    // traversable patch uses the SAME luminous turbulence as the surrounding material.
    // These curved, crossing streams are deliberately not aligned with the driving axis.
    float drift=.075*x+.12*z+3.3*sin(.024*x+.006*z)+1.6*sin(.009*z-.038*x);
    float shear=.205*x+.34*z+3.8*sin(drift*.48)+1.55*sin(.068*x-.026*z);
    float waves=ribbon(shear+flow*.38,2.7);
    float fine=ribbon(shear*3.8+1.5*sin(x*.46+z*.31)-flow*.48,4.2);
    float filament=ribbon(shear*7.1+2.0*sin(drift*1.75+z*.089)+flow*.22,7.0);
    float eddies=.5+.5*sin(x*.23-z*.16+2.0*sin(shear*.44)+flow*.09);
    float heat=.5+.5*sin(drift*.65-flow*.075);
    vec3 deep=mix(vec3(.073,.011,.032),vec3(.16,.036,.026),heat);
    vec3 copper=mix(vec3(.45,.052,.018),vec3(1.08,.29,.055),heat);
    vec3 gold=mix(vec3(1.25,.24,.035),vec3(2.0,.76,.17),eddies);
    vec3 col=deep+copper*(.16+.72*waves)+gold*(.31*fine+.15*filament);
    col+=vec3(.11,.022,.035)*eddies*(.25+.4*waves);
    // The original finite lateral handling envelope is suggested only by diffuse,
    // turbulent plasma near its edges, never by hard stripes or a dark road corridor.
    float vagueBounds=exp(-pow((abs(x)-10.0)/2.8,2.0));
    col+=vec3(.11,.035,.007)*vagueBounds*(.16+.40*eddies+.28*waves);
    float d=length(vWorld.xz-cameraPosition.xz);
    float opacity=1.0-smoothstep(350.0,1220.0,d);
    gl_FragColor=vec4(col,opacity);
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
  const diskMat=new THREE.ShaderMaterial({vertexShader:diskVertex,fragmentShader:diskFragment,uniforms:{flow},transparent:true,depthWrite:false});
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

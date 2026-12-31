import { Group, MeshPhysicalMaterial } from 'three';
import { cladding, Construction, type Point } from '@/render/construction';

// The pits occupy the service apron opposite the two valley stands. World
// X is distance along this straight, Z increases away from the pit wall.
const ink=0x1a222a, steel=0x485562, white=0xede9db, trim=0xc3cdd2, scarlet=0xd12c1b;
const strokes: Record<string, number[][]> = {
  A:[[0,0,2,5,4,0],[1,2,3,2]], P:[[0,0,0,5,3.4,5,4,4,3.4,2.6,0,2.6]],
  E:[[4,0,0,0,0,5,4,5],[0,2.5,3.25,2.5]], X:[[0,5,4,0],[0,0,4,5]],
  L:[[0,5,0,0,4,0]], I:[[1.7,0,1.7,5]], N:[[0,0,0,5,4,0,4,5]],
};
// Each garage number faces the road (-Z). Two triangles per stroke,
// so the twenty signs fit into the same detail batch as the frames.
function garage(frame: Construction,x:number,index:number) {
  const segments=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
  const bars:Record<string,number[]>={
    a:[0,1,.56,.118],b:[.23,.75,.111,.48],c:[.23,.25,.111,.48],
    d:[0,0,.56,.118],e:[-.23,.25,.111,.48],f:[-.23,.75,.111,.48],g:[0,.5,.56,.111],
  };
  frame.box(x,3.17,18.31,1.44,.63,.13,ink);
  frame.box(x-.61,3.17,18.231,.131,.59,.019,scarlet);
  for (const [n,digit] of Array.from(String(index).padStart(2,'0')).entries()){
    for(const bar of segments[Number(digit)]){
      const [cx,cy,w,h]=bars[bar];
      const X=x+.189-.323*n-.41*cx,Y=2.94+.457*cy;
      const dx=w*.21,dy=h*.232;
      frame.quad([X+dx,Y-dy,18.239],[X-dx,Y-dy,18.239],[X-dx,Y+dy,18.239],[X+dx,Y+dy,18.239],white);
    }
  }
}
function logo(frame:Construction, x:number, y:number, z:number, size:number, end=false){
  const u=size/5;
  const point=(s:number,h:number):Point=>end?[x,y+h*u,z+s*u]:[x-s*u,y+h*u,z];
  for (let i=0;i<9;i++){
    for(const row of strokes['APEX LINE'[i]]??[]){
      for(let j=0;j+3<row.length;j+=2){
        const a=row[j], b=row[j+1], c=row[j+2], d=row[j+3];
        frame.beam(point(i*5.68+a+.19*b,b), point(i*5.68+c+.19*d,d),.69*u,white);
      }
    }
  }
}

export function paddock() {
  const group=new Group();
  group.name='pit-complex';
  const shell=new Construction(), metal=new Construction(), panes=new Construction(), detail=new Construction();
  // A plinth reaches under the slope. The grass apron and safety wall
  // remain in their original place. No parked objects inside the runoff.
  shell.box(136,-2.28,26.5,128,4,21.8,0x797773);
  shell.box(136,1.34,28,121,3.25,13.5,0x2c3439);
  shell.box(136,3.23,27,122,.76,17.2,white);
  shell.box(136,3.04,18.53,122,.41,.35,ink);
  metal.box(136,3.58,18.38,122,.088,.15,scarlet);
  shell.box(136,5.39,30,120,3.50,8.4,0x424749);
  shell.box(136,7.10,26,122,.34,17.5,0x30373c);
  metal.box(136,7.28,26,123,.089,17.74,white);
  metal.box(136,7.10,17.16,123,.16,.17,scarlet);

  for(let i=0;i<20;i++){
    const x=79+6*i;
    const closed=(i*7)%11>2;
    const paint=i%4<2?0x5f6f7b:0x778890;
    // Alternating garage shutters, dark openings and recessed piers.
    shell.box(x,.99,21.29,5.63,2.61,.46,closed?paint:0x0f161b);
    shell.quad([x+2.78,-.19,20.994],[x-2.78,-.19,20.994],
      [x-2.78,2.31,20.994],[x+2.78,2.31,20.994],closed?paint:0x14191f,.26);
    garage(detail,x,i+1);
    shell.box(x-2.9,1.36,20.95,.40,3.45,1.1,0xcdd0cc);
    metal.box(x-2.9,.07,20.93,.44,.72,1.18,scarlet);
    if (closed) {
      for(let k=0;k<7;k++) detail.box(x,.13+.332*k,20.96,5.55,.025,.032,steel);
      panes.box(x,1.49,20.919,4.59,.41,.042,0x526675);
    } else {
      detail.box(x,2.18,20.94,5.56,.32,.12,steel);
      detail.box(x,1.97,20.9,5.56,.065,.12,scarlet);
      detail.box(x+1.66,.35,20.53,1.54,1.19,.69,ink);
      for (let k=0;k<4;k++) detail.box(x+1.66,.12+.18*k,20.167,1.48,.16,.04,scarlet);
      detail.box(x+1.66,.95,20.51,1.54,.04,.77,trim);
    }
    detail.box(x,2.62,20.83,4.89,.095,.23,white);
    detail.box(x,.0,18.13,.081,.015,2.25,0xb8a881);
    // Facade glazing leans over the pit lane. Continuous top and bottom
    // rails follow it. The projecting eaves cast the sun cut on the panes.
    for(let j=0;j<3;j++){
      const x0=x-3+2*j;
      panes.quad([x0+2,3.6,20.57],[x0,3.6,20.57],[x0,6.96,19.88],[x0+2,6.96,19.88],
        (i+j)%5 ? 0x516877 : 0x405469,.26);
      metal.beam([x0,3.6,20.55],[x0,6.96,19.87],.104,ink);
    }
    metal.beam([x-3,3.63,20.25],[x-3,6.99,17.57],.148,white);
    metal.box(x-3,5.30,18.69,.148,3.48,.16,trim);
    metal.box(x-2.9,4.03,18.43,.064,1,.065,ink);
    if(i%5===3){
      shell.box(x,7.65,28,4.7,.81,2.1,steel);
      metal.box(x,8.08,28,4.8,.14,2.25,trim);
    }
  }
  for(const h of [4.49,4.016]) metal.box(136,h,18.43,121,.061,.065,ink);
  metal.box(136,5.71,20.14,120,.105,.11,ink);
  shell.box(76.2,5.32,26.3,.5,3.47,14.8,ink);
  shell.box(196,5.32,26.3,.5,3.47,14.8,ink);
  logo(detail,75.86,4.64,20.24,1.18,true);

  // Cantilevered timing room with wraparound glazing, stacked roof fins,
  // stair core, outside metal stair and radio mast.
  shell.box(89,7.43,27.5,8.25,14.7,6.1,0xb5b3a8);
  shell.box(89,10.10,28,8.66,9.3,5.8,scarlet);
  for(const [h,sx,sz] of [[7.61,16,14],[10.78,15.6,14.2],[13.58,17,15.7]]){
    metal.box(89,h,24,sx,.37,sz,steel);
    metal.box(89,h+.19,24,sx+.12,.135,sz+.18,white);
  }
  for(const h of [9.17,12.17]){
    panes.box(89,h,24,14.3,2.82,12.24,0x344e5e);
    for(let j=-3;j<=3;j++) {
      metal.box(89+2.23*j,h,17.85,.126,2.98,.17,ink);
      for(const x of [81.82,96.18])metal.box(x,h,24+1.91*j,.106,2.96,.125,ink);
    }
  }
  metal.box(89,13.99,16.05,17,.72,.13,ink);
  logo(detail,91.92,13.74,15.94,.502);
  for(let j=0;j<2;j++) {
    const x=86+j*6;
    metal.box(x,16.2,27,.14,j===1?7.5:5.5,.14,trim);
    for(let k=0;k<3;k++)detail.box(x,16.4+k*.44,27,1.84-.14*k,.07,.089,ink);
  }
  for(let i=0;i<17;i++){
    const x=101-i*.36, y=7.44+i*.194;
    detail.box(x,y,22,.39,.089,1.49,steel);
    if(i%4===0)detail.box(x,y+.48,21.30,.048,1,.048,trim);
  }
  metal.beam([101,8.42,21.30],[95.24,11.53,21.30],.06,trim);
  group.add(shell.mesh('pits',cladding()), metal.mesh('pit-gantries',cladding(.425,.48)),
    panes.mesh('pit-glass',new MeshPhysicalMaterial({
      vertexColors:true, metalness:.43,roughness:.176,clearcoat:.85,clearcoatRoughness:.08,
    })),detail.mesh('pit-details',cladding(.56,.23),false));
  return group;
}

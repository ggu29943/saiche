import {
  BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  Quaternion, Vector3, type Material
} from 'three';

export type Point = [number,number,number];

// Static structures use a single vertex-colour batch per finish. Transform the
// profile into the batch once, without holding one mesh per post or window.
const box = new BoxGeometry(1,1,1);
const up = new Vector3(0,1,0);
export class Construction {
  private readonly positions:number[]=[];
  private readonly colours:number[]=[];
  private readonly indices:number[]=[];
  private readonly matrix = new Matrix4();
  private readonly rotation = new Quaternion();
  private readonly size = new Vector3();
  private readonly centre = new Vector3();
  private readonly colour = new Color();
  private readonly vector = new Vector3();

  box(x:number,y:number,z:number, sx:number,sy:number,sz:number, paint:number, yaw=0, roll=0) {
    this.rotation.setFromAxisAngle(up,yaw);
    if(roll) this.rotation.multiply(new Quaternion().setFromAxisAngle(this.vector.set(0,0,1),roll));
    this.centre.set(x,y,z);
    this.size.set(sx,sy,sz);
    this.block(paint);
  }

  beam(a:Point,b:Point,width:number,paint:number) {
    const direction=this.vector.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    this.size.set(width,direction.length(),width);
    this.centre.fromArray(a).addScaledVector(direction,.5);
    this.rotation.setFromUnitVectors(up,direction.normalize());
    this.block(paint);
  }

  private block(paint:number) {
    this.colour.setHex(paint);
    this.matrix.compose(this.centre,this.rotation,this.size);
    const offset=this.positions.length/3, p=box.getAttribute('position');
    for(let j=0;j<p.count;j++){
      const t=this.vector.fromBufferAttribute(p,j);
      this.vertex(t.applyMatrix4(this.matrix),1);
    }
    for(const i of box.getIndex()!.array) this.indices.push(offset+i);
  }

  quad(a:Point,b:Point,c:Point,d:Point,paint:number,foot=1) {
    this.colour.setHex(paint);
    const k=this.positions.length/3;
    this.vertex(this.vector.fromArray(a),foot);
    this.vertex(this.vector.fromArray(b),foot);
    this.vertex(this.vector.fromArray(c),1);
    this.vertex(this.vector.fromArray(d),1);
    this.indices.push(k,k+1,k+2,k+2,k+3,k);
  }

  private vertex(p:Vector3,f:number) {
    this.positions.push(p.x,p.y,p.z);
    this.colours.push(this.colour.r*f,this.colour.g*f,this.colour.b*f);
  }

  geometry() {
    const g=new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new Float32BufferAttribute(this.colours,3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }

  mesh(name:string, material:Material, cast=true) {
    const m=new Mesh(this.geometry(),material);
    m.name=name;
    m.receiveShadow=true;
    m.castShadow=cast;
    m.matrixAutoUpdate=false;
    return m;
  }
}

export function cladding(roughness=.76,metalness=.05) {
  return new MeshStandardMaterial({vertexColors:true,roughness,metalness});
}

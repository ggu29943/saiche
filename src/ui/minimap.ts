import type { Track } from '@/track/track';

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

export function circuitMap(track: Track, size: number, padding: number) {
  const map = svg('svg',{viewBox:'0 0 '+size+' '+size, role:'img', 'aria-label':track.data.name});
  const path = svg('path',{d:track.minimapPath(size,padding),fill:'none',stroke:'currentColor','stroke-width':3,'stroke-linejoin':'round'});
  const i = Math.round(track.data.startS/track.step)%track.count;
  const [x,,z] = track.pos[i], [px,py] = track.minimapPoint(x,z);
  const [lx,,lz] = track.left[i];
  const start = svg('line',{x1:px-7*lx,y1:py+7*lz,x2:px+7*lx,y2:py-7*lz,stroke:'var(--accent)','stroke-width':4});
  map.append(path,start);
  return map;
}

export class Minimap {
  readonly element: SVGSVGElement;
  private readonly player=svg('circle',{r:6,fill:'var(--accent)',stroke:'#fff','stroke-width':2});
  private readonly ghost=svg('circle',{r:4,fill:'var(--ghost)'});
  constructor(private readonly track: Track) {
    this.element=circuitMap(track,200,19);
    this.element.append(this.ghost,this.player);
  }
  /** 联机时其他玩家的点，按需增减，颜色跟玩家走。 */
  private readonly others: SVGCircleElement[]=[];
  update(player: {x:number; z:number}, ghost: {x:number; z:number} | null,
    others: readonly { pos: readonly number[]; color: string }[] = []) {
    while(this.others.length<others.length) {
      const dot=svg('circle',{r:4.5,stroke:'#0b0b12','stroke-width':1.5});
      this.others.push(dot);
      this.element.insertBefore(dot,this.player);
    }
    for(let i=0;i<this.others.length;i++) {
      const dot=this.others[i];
      const other=others[i];
      dot.style.display=other?'':'none';
      if(!other) continue;
      if(dot.getAttribute('fill')!==other.color) dot.setAttribute('fill',other.color);
      this.place(dot,other.pos[0],other.pos[2]);
    }
    this.place(this.player,player.x,this.track.data.endless ? 500 : player.z);
    this.ghost.style.display=ghost?'':'none';
    if(ghost) this.place(this.ghost,ghost.x,ghost.z);
  }

  private place(circle: SVGCircleElement, worldX: number, worldZ: number) {
    const [x,y]=this.track.minimapPoint(worldX,worldZ);
    circle.style.setProperty('cx',x.toFixed(2)+'px');
    circle.style.setProperty('cy',y.toFixed(2)+'px');
  }
}

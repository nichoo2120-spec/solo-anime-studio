import type {Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';
import type {StampDab} from './stampBrush';

let headings: HTMLCanvasElement | undefined;

/** Transfer height from each loaded source pixel into the footprint ahead of it. */
export function dragOilRelief(s: Stroke, box: RasterRegion, dabs: StampDab[],
                              mask: CanvasRenderingContext2D, height: HTMLCanvasElement,
                              pigment?: HTMLCanvasElement, target?: CanvasRenderingContext2D, unlit = false) {
 const {x,y,width:w,height:h} = box;
 const amount = mask.getImageData(0,0,w,h).data;
 const relief = height.getContext('2d')!.getImageData(x,y,w,h);
 const size = w*h;
 const original = new Float32Array(size);
 let hasMaterial = false;
 for(let i=0,k=0;i<size;i++,k+=4) {
  const value = relief.data[k]*relief.data[k+3]/255;
  original[i] = value;
  if(value && amount[k+3]) hasMaterial = true;
 }
 if(!hasMaterial) return false;
 const direction = headings ??= document.createElement('canvas');
 if(direction.width!==w) direction.width=w;
 if(direction.height!==h) direction.height=h;
 const dc=direction.getContext('2d',{willReadFrequently:true})!;
 dc.clearRect(0,0,w,h);
 for(const dab of dabs) {
  if(!dab.level) continue;
  const heading=dab.heading??0,cos=Math.cos(dab.angle),sin=Math.sin(dab.angle);
  dc.fillStyle=`rgb(${Math.round(127+127*Math.cos(heading))},${Math.round(127+127*Math.sin(heading))},0)`;
  dc.setTransform(cos*dab.rx,sin*dab.rx,-sin*dab.ry,cos*dab.ry,dab.x-x,dab.y-y);
  dc.fillRect(-1,-1,2,2);
 }
 dc.resetTransform();
 const dirs=dc.getImageData(0,0,w,h).data;
 const source=pigment?.getContext('2d')?.getImageData(x,y,w,h).data;
 const incoming=new Float32Array(size), outgoing=new Float32Array(size);
 const color=source?new Float32Array(size*3):undefined;
 let moved=false;
 for(let py=0,i=0;py<h;py++) for(let px=0;px<w;px++,i++) {
  const k=i*4, lift=original[i]*amount[k+3]/255*s.opacity;
  if(lift<.04||!dirs[k+3]) continue;
  const dx=(dirs[k]-127)/127,dy=(dirs[k+1]-127)/127;
  const travel=Math.max(2,s.size*(.22+.8*amount[k+3]/255));
  for(let step=1;step<=3;step++) {
   const tx=px+dx*travel*step/3,ty=py+dy*travel*step/3;
   const left=Math.floor(tx),top=Math.floor(ty);
   const fx=tx-left,fy=ty-top;
   for(let oy=0;oy<2;oy++) for(let ox=0;ox<2;ox++) {
    const xx=left+ox,yy=top+oy,j=yy*w+xx;
    if(xx<0||xx>=w||yy<0||yy>=h||j===i||!amount[j*4+3]) continue;
    const fraction=step===3?.56:step===2?.29:.15;
    const share=lift*fraction*(ox?fx:1-fx)*(oy?fy:1-fy);
    const transfer=Math.min(share,Math.max(0,255-original[j]-incoming[j]));
    if(transfer<=0) continue;
    outgoing[i]+=transfer;
    incoming[j]+=transfer;
    if(source&&color) {
     const dest=j*3;
     color[dest]+=source[k]*transfer;
     color[dest+1]+=source[k+1]*transfer;
     color[dest+2]+=source[k+2]*transfer;
    }
    moved=true;
   }
  }
 }
 if(!moved) return false;
 const updated=(i:number)=>original[i]-outgoing[i]+incoming[i];
 if(!target||!source||!color) {
  for(let i=0,k=0;i<size;i++,k+=4) {
   if(!outgoing[i]&&!incoming[i]) continue;
   const v=updated(i);
   relief.data[k]=relief.data[k+1]=relief.data[k+2]=v;
   relief.data[k+3]=v>0?255:0;
  }
  height.getContext('2d')!.putImageData(relief,x,y);
  return true;
 }
 const frame=target.getImageData(x,y,w,h),out=frame.data;
 const angle=(s.oilLight??-135)*Math.PI/180;
 const lx=Math.cos(angle),ly=Math.sin(angle);
 for(let py=0,i=0;py<h;py++) for(let px=0;px<w;px++,i++) {
  const k=i*4,left=px>0?i-1:i,right=px+1<w?i+1:i;
  const up=py>0?i-w:i,down=py+1<h?i+w:i;
  if(!incoming[i]&&!outgoing[i]&&(!source[k+3]||
    !(outgoing[left]||incoming[left]||outgoing[right]||incoming[right]||
      outgoing[up]||incoming[up]||outgoing[down]||incoming[down]))) continue;
  const remaining=Math.max(0,original[i]-outgoing[i]),total=remaining+incoming[i];
  const deposited=Math.min(1,incoming[i]/20);
  const existing=source[k+3]/255;
  const coverage=existing+(1-existing)*deposited;
  if(!coverage) continue;
  const slope=((updated(right)-updated(left))*lx+(updated(down)-updated(up))*ly)/255;
  const lightGain=existing?1.35:2.7;
  const shade=unlit?0:Math.max(-.34,Math.min(.3,-slope*lightGain));
  for(let j=0;j<3;j++) {
   const rgb=total>0?(source[k+j]*remaining+color[i*3+j])/total:source[k+j];
   out[k+j]=shade<0?rgb*(1+shade):rgb+(255-rgb)*shade;
  }
  out[k+3]=coverage*255;
 }
 target.putImageData(frame,x,y);
 return true;
}

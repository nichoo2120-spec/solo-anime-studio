import type {Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';
import type {StampDab} from './stampBrush';
import {oilHeightTiles} from './oilHeightTiles';
import {flatOilCarry} from './flatOilCarry';

let headings: HTMLCanvasElement | undefined;

// Let wet paint spread a little between neighbouring deposits. Exchange
// height and pigment together and keep the same total amount inside the tip.
function settleDeposit(from:number,to:number,incoming:Float32Array,original:Float32Array,
                       outgoing:Float32Array,amount:Uint8ClampedArray,color?:Float32Array,limit=255) {
 const a=incoming[from],b=incoming[to];
 if(Math.abs(a-b)<.04||!amount[from*4+3]||!amount[to*4+3])return;
 if(a<b){const index=from;from=to;to=index;}
 const transfer=Math.min(Math.abs(a-b)*.19,Math.max(0,limit-original[to]+outgoing[to]-incoming[to]));
 if(!transfer)return;
 if(color){
  const ratio=transfer/incoming[from];
  for(let c=0;c<3;c++){
   const moved=color[from*3+c]*ratio;
   color[from*3+c]-=moved;
   color[to*3+c]+=moved;
  }
 }
 incoming[from]-=transfer;
 incoming[to]+=transfer;
}

/** Transfer height from each loaded source pixel into the footprint ahead of it. */
export function dragOilRelief(s: Stroke, box: RasterRegion, dabs: StampDab[],
                              mask: CanvasRenderingContext2D, height: HTMLCanvasElement,
                              pigment?: HTMLCanvasElement, target?: CanvasRenderingContext2D, unlit = false, pickupMask?: ImageData) {
 const {x,y,width:w,height:h} = box;
 const amount = (pickupMask??mask.getImageData(0,0,w,h)).data;
 const ctx=height.getContext('2d')!;
 const tiles=(s.impastoVersion??0)>=24?oilHeightTiles(height):undefined;
 const updatingHeight=!target||!pigment;
 const relief=updatingHeight||!tiles?ctx.getImageData(x,y,w,h):undefined;
 const high=tiles?.read(ctx,box,relief),limit=high?765:255;
 const size = w*h;
 const original = new Float32Array(size);
 let hasMaterial = false;
 for(let i=0,k=0;i<size;i++,k+=4) {
  const value = high?high[i]*255:relief!.data[k]*relief!.data[k+3]/255;
  original[i] = value;
  if(value && amount[k+3]) hasMaterial = true;
 }
 if(!hasMaterial) return false;
 const direction = headings ??= document.createElement('canvas');
 if(direction.width!==w) direction.width=w;
 if(direction.height!==h) direction.height=h;
 const dc=direction.getContext('2d',{willReadFrequently:true})!;
 const smooth=(s.impastoVersion??0)>=17;
 const flat=s.impastoVersion===16||smooth&&(s.oilTip==='bristle'||s.oilTip==='flat');
 const carry=flat?flatOilCarry(dabs,s.size,s.oilBristles??.75,smooth):undefined;
 dc.clearRect(0,0,w,h);
 for(const [index,dab] of dabs.entries()) {
  if(!dab.level) continue;
  const heading=dab.heading??0,cos=Math.cos(dab.angle),sin=Math.sin(dab.angle);
  dc.fillStyle=flat?`rgb(${index&255},${index>>8&255},${index>>16&255})`:
   `rgb(${Math.round(127+127*Math.cos(heading))},${Math.round(127+127*Math.sin(heading))},0)`;
  dc.setTransform(cos*dab.rx,sin*dab.rx,-sin*dab.ry,cos*dab.ry,dab.x-x,dab.y-y);
  dc.fillRect(-1,-1,2,2);
 }
 dc.resetTransform();
 const dirs=dc.getImageData(0,0,w,h).data;
 const source=pigment?.getContext('2d')?.getImageData(x,y,w,h).data;
 const incoming=new Float32Array(size), outgoing=new Float32Array(size);
 const color=source?new Float32Array(size*3):undefined;
 const dest={x:0,y:0,weight:0};
 const route=Array.from({length:5},()=>({...dest}));
 let moved=false;
 for(let py=0,i=0;py<h;py++) for(let px=0;px<w;px++,i++) {
  const k=i*4, lift=original[i]*amount[k+3]/255*s.opacity;
  if(lift<.04||!dirs[k+3]) continue;
  const dx=(dirs[k]-127)/127,dy=(dirs[k+1]-127)/127;
  const travel=Math.max(2,s.size*(.22+.8*amount[k+3]/255));
  if(carry){
   const station=Math.min(dabs.length-1,dirs[k]|dirs[k+1]<<8|dirs[k+2]<<16);
   carry(station,px+x,py+y,route);
  }
  const count=carry?5:3;
  for(let step=1;step<=count;step++) {
   if(carry){
    const deposit=route[step-1];
    dest.x=deposit.x-x;dest.y=deposit.y-y;dest.weight=deposit.weight;
   }
   else{
    dest.x=px+dx*travel*step/3;dest.y=py+dy*travel*step/3;
    dest.weight=step===3?.56:step===2?.29:.15;
   }
   const {x:tx,y:ty,weight}=dest;
   const left=Math.floor(tx),top=Math.floor(ty);
   const fx=tx-left,fy=ty-top;
   for(let oy=0;oy<2;oy++) for(let ox=0;ox<2;ox++) {
    const xx=left+ox,yy=top+oy,j=yy*w+xx;
    if(xx<0||xx>=w||yy<0||yy>=h||j===i||!amount[j*4+3]) continue;
    const share=lift*weight*(ox?fx:1-fx)*(oy?fy:1-fy);
    const transfer=Math.min(share,Math.max(0,limit-original[j]-incoming[j]));
    if(transfer<=0) continue;
    outgoing[i]+=transfer;
    incoming[j]+=transfer;
    if(source&&color) {
     const channel=j*3;
     color[channel]+=source[k]*transfer;
     color[channel+1]+=source[k+1]*transfer;
     color[channel+2]+=source[k+2]*transfer;
    }
    moved=true;
   }
  }
 }
 if(!moved) return false;
 if(smooth&&flat) {
  for(let py=0,i=0;py<h;py++) for(let px=0;px<w;px++,i++) {
   if(px+1<w)settleDeposit(i,i+1,incoming,original,outgoing,amount,color,limit);
   if(py+1<h)settleDeposit(i,i+w,incoming,original,outgoing,amount,color,limit);
  }
 }
 const updated=(i:number)=>original[i]-outgoing[i]+incoming[i];
 if(!target||!source||!color) {
  for(let i=0,k=0;i<size;i++,k+=4) {
   if(!outgoing[i]&&!incoming[i]) continue;
   const v=updated(i);
   if(high)high[i]=v/255;
   relief!.data[k]=relief!.data[k+1]=relief!.data[k+2]=v;
   relief!.data[k+3]=v>0?255:0;
  }
  if(high)tiles!.write(ctx,box,relief!,1,'replace',high);
  ctx.putImageData(relief!,x,y);
  return true;
 }
 const frame=target.getImageData(x,y,w,h),out=frame.data;
 const angle=(s.oilLight??-135)*Math.PI/180;
 const lx=Math.cos(angle),ly=Math.sin(angle);
 for(let py=0,i=0;py<h;py++) for(let px=0;px<w;px++,i++) {
  const k=i*4,left=px>0?i-1:i,right=px+1<w?i+1:i;
  const up=py>0?i-w:i,down=py+1<h?i+w:i;
  if(!incoming[i]&&!outgoing[i]){
   if(!source[k+3]) continue;
   let affected=outgoing[left]||incoming[left]||outgoing[right]||incoming[right]||
      outgoing[up]||incoming[up]||outgoing[down]||incoming[down];
   if(smooth&&!affected&&!unlit){
    const x1=i-Math.min(3,px),x2=i+Math.min(3,w-1-px);
    const y1=i-Math.min(3,py)*w,y2=i+Math.min(3,h-1-py)*w;
    affected=outgoing[x1]||incoming[x1]||outgoing[x2]||incoming[x2]||
      outgoing[y1]||incoming[y1]||outgoing[y2]||incoming[y2];
   }
   if(!affected) continue;
  }
  const remaining=Math.max(0,original[i]-outgoing[i]),total=remaining+incoming[i];
  const thickness=Math.min(1,Math.max(0,smooth?incoming[i]/5:(incoming[i]-.60)/4));
  const deposited=flat?thickness*thickness*(3-2*thickness):Math.min(1,incoming[i]/20);
  const existing=source[k+3]/255;
  const coverage=existing+(1-existing)*deposited;
  if(!coverage) continue;
  const retainedFinish=smooth&&!unlit&&total>0
   ? existing*remaining/total
   : 0;
  let slope=((updated(right)-updated(left))*lx+(updated(down)-updated(up))*ly)/255;
  if(smooth&&!unlit){
   const x1=i-Math.min(3,px),x2=i+Math.min(3,w-1-px);
   const y1=i-Math.min(3,py)*w,y2=i+Math.min(3,h-1-py)*w;
   const farX=updated(x2)-updated(x1),farY=updated(y2)-updated(y1);
   const originalNear=(original[right]-original[left])*lx+(original[down]-original[up])*ly;
   const originalFar=(original[x2]-original[x1])*lx+(original[y2]-original[y1])*ly;
   // The original surface is already lit. Shade the change in height where
   // that paint remains, so a light pass does not leave a flat band over it.
   slope=.32*(slope-retainedFinish*originalNear/255)
      +.68*(farX*lx+farY*ly-retainedFinish*originalFar)/765;
  }
  const lightGain=smooth?1.4:flat?3.1:existing?1.35:2.7;
  const shade=unlit?0:Math.max(-.34,Math.min(.3,-slope*lightGain));
  const specular=flat&&!unlit?Math.max(0,Math.min(smooth?.16:.23,-slope*(smooth?1.75:2.7)-.055)):0;
  for(let j=0;j<3;j++) {
   const pigment=total>0?(source[k+j]*remaining+color[i*3+j])/total:source[k+j];
   const rgb=retainedFinish?Math.max(0,Math.min(255,pigment+(out[k+j]-source[k+j])*retainedFinish)):pigment;
   const diffuse=shade<0?rgb*(1+shade):rgb+(255-rgb)*shade;
   out[k+j]=diffuse+(255-diffuse)*specular;
  }
  out[k+3]=coverage*255;
 }
 target.putImageData(frame,x,y);
 return true;
}

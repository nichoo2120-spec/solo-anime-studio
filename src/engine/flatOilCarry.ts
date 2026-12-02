import type {StampDab} from './stampBrush';

export type OilDestination = {x:number;y:number;weight:number};
type Contact = {x:number;y:number;dx:number;dy:number;width:number;distance:number};
const taps = [
 {reach:.22,weight:.11}, {reach:.43,weight:.12}, {reach:.65,weight:.13},
 {reach:.86,weight:.16}, {reach:1,weight:.48},
];

export function flatOilCarry(dabs:StampDab[],size:number,bristles:number,smooth=false) {
 const contact:Contact[]=[];
 let distance=0;
 for(const d of dabs) {
  const previous=contact.at(-1);
  if(previous)distance+=Math.hypot(d.x-previous.x,d.y-previous.y);
  const heading=d.heading??0,angle=d.angle-heading;
  contact.push({x:d.x,y:d.y,dx:Math.cos(heading),dy:Math.sin(heading),distance,
   width:Math.hypot(d.rx*Math.sin(angle),d.ry*Math.cos(angle))});
 }
 // Cache path searches once per dab. Each source pixel keeps its position
 // across the tip and follows that lane as the path turns.
 const last=contact.length-1;
 const stations=contact.map((point,i)=>taps.map(({reach})=>{
  const end=point.distance+size*.78*reach;
  let lo=i,hi=last;
  while(lo<hi){const mid=(lo+hi)>>1;if(contact[mid].distance<end)lo=mid+1;else hi=mid;}
  const a=contact[Math.max(i,lo-1)],b=contact[lo];
  const length=b.distance-a.distance;
  if(!smooth||length<=0||end>=b.distance)return {ahead:b,tail:lo===last};
  const t=Math.max(0,(end-a.distance)/length);
  return {ahead:{
   x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,
   dx:a.dx+(b.dx-a.dx)*t,dy:a.dy+(b.dy-a.dy)*t,
   width:a.width+(b.width-a.width)*t,distance:end,
  },tail:false};
 }));
 const cap=size*.065;
 return (index:number,x:number,y:number,out:OilDestination[])=>{
  const point=contact[index];
  const u=((y-point.y)*point.dx-(x-point.x)*point.dy)/Math.max(1,point.width);
  const along=(x-point.x)*point.dx+(y-point.y)*point.dy;
  const route=stations[index];
  const wiggle=route[4].tail?Math.sin(u*34+Math.sin(u*13)*.8)*Math.sin(u*89+.6):0;
  const tailLength=(1-Math.abs(u)*.42+wiggle*(smooth?.10:.22)*bristles)*size*.105;
  const rim=Math.sign(u)*Math.min(.88,Math.abs(u)**.75);
  for(let tap=0;tap<taps.length;tap++){
   const {ahead,tail}=route[tap],dest=out[tap];
   let travel=along;
   if(tail){
    if(smooth){
     const past=along-tailLength;
     const blend=Math.max(0,Math.min(1,(past+cap)/(2*cap)));
     travel=along-cap*blend*blend-Math.max(0,past-cap);
    }else travel=Math.min(tailLength,along);
   }
   const cross=(tap===4?(smooth?u*.75+rim*.25:u*.69+rim*.31):u)*ahead.width;
   dest.x=ahead.x+ahead.dx*travel-ahead.dy*cross;
   dest.y=ahead.y+ahead.dy*travel+ahead.dx*cross;
   dest.weight=taps[tap].weight;
  }
 };
}

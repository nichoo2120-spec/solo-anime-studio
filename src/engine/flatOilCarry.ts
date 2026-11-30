import type {StampDab} from './stampBrush';

export type OilDestination = {x:number;y:number;weight:number};
type Contact = {x:number;y:number;dx:number;dy:number;width:number;distance:number};
const taps = [
 {reach:.22,weight:.11}, {reach:.43,weight:.12}, {reach:.65,weight:.13},
 {reach:.86,weight:.16}, {reach:1,weight:.48},
];

export function flatOilCarry(dabs:StampDab[],size:number,bristles:number) {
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
  return lo;
 }));
 return (index:number,x:number,y:number,out:OilDestination[])=>{
  const point=contact[index];
  const u=((y-point.y)*point.dx-(x-point.x)*point.dy)/Math.max(1,point.width);
  const along=(x-point.x)*point.dx+(y-point.y)*point.dy;
  const route=stations[index];
  const wiggle=route[4]===last?Math.sin(u*34+Math.sin(u*13)*.8)*Math.sin(u*89+.6):0;
  const tailLength=(1- Math.abs(u)*.42+wiggle*.22*bristles)*size*.105;
  const rim=Math.sign(u)*Math.min(.88,Math.abs(u)**.75);
  for(let tap=0;tap<taps.length;tap++){
   const index=route[tap],ahead=contact[index],dest=out[tap];
   const travel=index===last?Math.min(tailLength,along):along;
   const cross=(tap===4?u*.69+rim*.31:u)*ahead.width;
   dest.x=ahead.x+ahead.dx*travel-ahead.dy*cross;
   dest.y=ahead.y+ahead.dy*travel+ahead.dx*cross;
   dest.weight=taps[tap].weight;
  }
 };
}

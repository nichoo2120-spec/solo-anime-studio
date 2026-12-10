import type {ImpastoControls} from '../core/impasto';
import type {StampDab} from './stampBrush';
import type {RasterRegion} from './liveRaster';

type CrossSection = {
 x:number;y:number;acrossX:number;acrossY:number;alongX:number;alongY:number;travel:number;load:number;bend:number;pressure:number;
};
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const ease=(value:number)=>{
 const t=clamp(value);
 return t*t*(3-2*t);
};

/** Offsets follow the bristle tips, including the turns in the stroke. */
export class SweptOil {
 private readonly sections:CrossSection[];
 private readonly width:number;

 constructor(dabs:StampDab[],box:RasterRegion,private readonly flexible=false,private readonly brushRadius?:number){
  let travel=0;
  this.sections=dabs.map((dab,i)=>{
   if(i)travel+=Math.hypot(dab.x-dabs[i-1].x,dab.y-dabs[i-1].y);
   const cos=Math.cos(dab.angle),sin=Math.sin(dab.angle);
   const turn=dabs[Math.min(i+2,dabs.length-1)].angle-dabs[Math.max(i-2,0)].angle;
   return {x:dab.x-box.x,y:dab.y-box.y,acrossX:cos*dab.rx,acrossY:sin*dab.rx,
    alongX:sin*dab.ry,alongY:-cos*dab.ry,travel,load:dab.paintLoad??1,bend:Math.sin(turn),pressure:dab.pressure??1};
  });
  this.width=Math.max(1,brushRadius??Math.abs(dabs[Math.floor(dabs.length*.5)].rx));
 }

 /** The leading and trailing edges split into small groups of bristles. */
 footprint(){
  const path=new Path2D(),last=this.sections.length-1;
  const begin=this.sections[0],end=this.sections[last];
  this.cap(path,begin,-1,true);
  for(let i=1;i<last;i++)this.point(path,this.sections[i],this.edge(this.sections[i],1));
  this.cap(path,end,1,false);
  for(let i=last-1;i>0;i--)this.point(path,this.sections[i],this.edge(this.sections[i],-1));
  path.closePath();
  return path;
 }

 /** A dry brush leaves less covered paper. Each tuft keeps its pigment
  * color, and pressure determines which tufts reach the canvas. */
 dryLanes(wholeStrokeDry?:boolean){
  // A provisional partial stroke passes the whole stroke's state (v0.5.290).
  if(wholeStrokeDry===false||wholeStrokeDry===undefined&&this.sections.every(section=>section.load>=.96))return undefined;
  const lanes=Math.min(29,Math.max(10,Math.round(this.width*.5)));
  const spacing=1.60/lanes,last=this.sections.length-1,path=new Path2D();
  for(let lane=0;lane<lanes;lane++){
   const center=(lane+.5)*spacing-.80;
   const seed=lane*2.371;
   const tooth=.055+.58*(.5+.5*Math.sin(seed))**2;
   const halfWidths=this.sections.map(section=>{
    const grain=.07*Math.sin(section.travel/this.width*8+seed)*Math.sin(section.travel/this.width*20+seed*2);
    return spacing*.53*ease((section.load-tooth+grain)/.23);
   });
   for(let start=0;start<last;){
    while(start<last&&!halfWidths[start]&&!halfWidths[start+1])start++;
    if(start===last)break;
    let end=start+1;
    while(end<last&&(halfWidths[end]||halfWidths[end+1]))end++;
    const tip=.36+.29*(.5+.5*Math.sin(seed*3.11));
    for(let j=start;j<=end;j++)
     this.point(path,this.sections[j],center+halfWidths[j],j===0?-tip:j===last?tip:0,j===start);
    for(let j=end;j>=start;j--)
     this.point(path,this.sections[j],center-halfWidths[j],j===0?-tip:j===last?tip:0);
    path.closePath();
    start=end;
   }
  }
  return path;
 }

 /** A little white space between the bristle groups gives the ends tooth. */
 chipEnds(ctx:CanvasRenderingContext2D){
  if(this.width<8)return;
  const cuts=new Path2D();
  for(const direction of [-1,1]){
   const section=direction<0?this.sections[0]:this.sections[this.sections.length-1];
   const angle=Math.atan2(section.alongY,section.alongX);
   const dry=this.flexible?1-section.load:0;
   if(this.brushRadius&&direction>0&&section.load>.82)continue;
   for(let tuft=0;tuft<27;tuft++){
    const offset=tuft/26*2-1;
    const extent=Math.sqrt(1-offset*offset);
    const across=offset*.72;
    for(let grain=0;grain<3;grain++){
     const seed=tuft*7.17+grain*3.31+direction;
     const scatter=.5+.5*Math.sin(seed*14.17);
     const along=direction*extent*(.13+.5*scatter)-direction*grain*.07;
     const x=section.x+across*section.acrossX+along*section.alongX;
     const y=section.y+across*section.acrossY+along*section.alongY;
     const size=this.width*(.003+(.012+dry*.013)*(.5+.5*Math.sin(seed*7.27))**2);
     const length=size*(1.25+scatter*1.8);
     cuts.moveTo(x+length*Math.cos(angle),y+length*Math.sin(angle));
     cuts.ellipse(x,y,length,size,angle,0,Math.PI*2);
    }
   }
  }
  const edgeCuts=new Path2D();
  if(this.flexible){
   // Paint skips over the peaks of the canvas along some exposed bristles.
   // Keep these openings on the edge so the wet center stays continuous.
   for(let i=1;i<this.sections.length;i+=2){
    const section=this.sections[i],angle=Math.atan2(section.alongY,section.alongX);
    for(const side of [-1,1]){
     const seed=section.travel/this.width*58+side*3.7;
     const grain=.5+.5*Math.sin(seed*2.37)*Math.cos(seed*.83);
     const dry=1-section.load;
     if(grain<.70-.27*dry)continue;
     const u=this.edge(section,side)-side*(.004+.026*Math.cos(seed*7.1)**2);
     const along=.15*Math.sin(seed*4.7);
     const x=section.x+u*section.acrossX+along*section.alongX;
     const y=section.y+u*section.acrossY+along*section.alongY;
     const radius=this.width*(.004+.009*grain)*(1+dry);
     const length=radius*(1.3+grain);
     const slant=angle+.6*Math.sin(seed*9.3);
     edgeCuts.moveTo(x+length*Math.cos(slant),y+length*Math.sin(slant));
     edgeCuts.ellipse(x,y,length,radius,slant,0,Math.PI*2);
    }
   }
  }
  ctx.globalCompositeOperation='destination-out';
  ctx.globalAlpha=.83;
  ctx.fill(cuts);
  if(this.flexible){
   ctx.globalAlpha=.56;
   ctx.fill(edgeCuts);
  }
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation='source-over';
 }

 private edge(section:CrossSection,side:number){
  const t=section.travel/this.width;
  if(this.flexible){
   const wobble=.014*Math.sin(t*4.2+side*.7)+.011*Math.sin(t*8.3+side*3)+.008*Math.sin(t*29.2);
   return side*(.731+wobble-.026*side*section.bend);
  }
  return side*(.727+.017*Math.sin(t*4.7+side*.7)+.011*Math.sin(t*11.3+side)+.006*Math.sin(t*27.2+side*2));
 }

 private point(path:Path2D,section:CrossSection,across:number,along=0,move=false){
  const x=section.x+across*section.acrossX+along*section.alongX;
  const y=section.y+across*section.acrossY+along*section.alongY;
  if(move)path.moveTo(x,y);
  else path.lineTo(x,y);
 }

 private cap(path:Path2D,section:CrossSection,direction:number,start:boolean){
  for(let tuft=0;tuft<=42;tuft++){
   const t=tuft/42,u=start?2*t-1:1-2*t;
   const across=u*Math.abs(this.edge(section,Math.sign(u)||1));
   const shoulder=Math.sqrt(Math.max(0,1-u*u));
   const uneven=.33+.19*Math.sin(tuft*.86+direction)+.13*Math.sin(tuft*2.4)+.12*Math.sin(tuft*1.69+direction*2);
   const pull=this.flexible?uneven*(.88+.28*(1-section.load))+.04*Math.sin(tuft*3):uneven;
   this.point(path,section,across,direction*shoulder*pull,start&&tuft===0);
  }
 }

 /** A rounded paint body and short ridges cast the highlights. */
 height(ctx:CanvasRenderingContext2D,s:ImpastoControls){
  const last=this.sections.length-1;
  const scale=this.width,loaded=(s.impastoVersion??0)>=24;
  const ribbon=(center:number,halfWidth:number,value:number,phase:number,start=0,end=last)=>{
   if(start>=end)return;
   const path=new Path2D();
   for(const side of [1,-1]){
    for(let index=0;index<=end-start;index++){
     const i=side===1?start+index:end-index,section=this.sections[i];
     const t=section.travel/scale;
     const distance=Math.min(section.travel-this.sections[start].travel,this.sections[end].travel-section.travel);
     const taper=phase===0?1:.06+.94*ease(distance/(scale*.31));
     const drift=phase===0?0:.021*Math.sin(t*1.9+phase)+.013*Math.sin(t*5.2-phase);
     // The rounded body extends under the whole cap. Stopping it across
     // the middle of the footprint would light up a line across the bristles.
     const capReach=this.flexible&&phase===0?.84:.21;
     const along=i===0?-(this.flexible&&phase===0?capReach:.18):i===last?capReach:0;
     const compression=this.flexible?section.bend*(.034-.04*Math.abs(center)):0;
     const wander=this.flexible&&phase!==0?.010*Math.sin(t*3.8+phase):0;
     const localWidth=this.flexible&&phase!==0?halfWidth*(.77+.23*Math.sin(t*4+phase)**2):halfWidth;
     this.point(path,section,center+drift+compression+wander+side*localWidth*taper,along,side===1&&index===0);
    }
   }
   const gray=Math.round(value*255);
   ctx.fillStyle=`rgb(${gray},${gray},${gray})`;
   ctx.fill(path);
  };
  // The outermost band extends beneath the translucent edge. The successively
  // higher bands make a convex body instead of dark outlines on the lip.
  for(let band=0;band<11;band++){
   const t=band/10;
   ribbon(0,.82-.41*t,.32+.53*ease(t),0);
  }
  const strength=s.oilBristles??.75;
  // At small raster sizes several sub-pixel grooves merge into one. Sample
  // fewer bundles there to keep the stroke clean and the live patch light.
  const lanes=this.flexible?Math.min(44,Math.max(8,Math.floor(this.width*.86))):44;
  for(let lane=0;lane<lanes;lane++){
   const u=(lane-(lanes-1)/2)*(.030*44/lanes)+.012*Math.sin(lane*2.1);
   const start=Math.floor(last*.46*Math.sin(lane*1.74)**2);
   const end=last-Math.floor(last*.40*Math.sin(lane*2.37)**2);
   const body=.32+.53*ease((.82-Math.abs(u))/.41);
   const cut=.013+strength*(.046+.049*Math.sin(lane*2.3)**2);
   ribbon(u,.005+.008*Math.sin(lane*1.69)**2,body-cut,lane*2.53,start,end);
  }
  for(const side of [-1,1]){
   if(this.brushRadius){
    // Lay down the raised paint at fixed intervals measured along the
    // stroke, so the crests do not slide when the artist adds a sample.
    let start=0,end=0;
    for(let i=0;start<last;i++){
     const from=scale*(i*.96+.10*(1+Math.sin(i*2.26+side)));
     const to=from+scale*(.56+.28*Math.sin(i*1.66+side)**2);
     while(start<last&&this.sections[start].travel<from)start++;
     end=Math.max(start,end);
     while(end<last&&this.sections[end].travel<to)end++;
     const center=side*(.61+.039*Math.sin(i*1.63+side));
     const footing=.67+.085*Math.sin(i*1.31+side)**2;
     ribbon(center,.064,footing,i*2.53+side,start,end);
     ribbon(center,.04,footing+.105,i*2.53+side,start,end);
     ribbon(center,.015,footing+.16,i*2.53+side,start,end);
    }
    continue;
   }
   for(let i=0;i<6;i++){
    const start=Math.floor(last*(i/6+.06*Math.sin(i*2.26+side)**2));
    const end=Math.min(last,start+Math.ceil(last*(.10+.14*Math.sin(i*1.66+side)**2)));
    const center=side*(.61+.039*Math.sin(i*1.63+side));
    if(this.flexible){
     // A loaded bristle bunch pushes up a broader ridge with a narrow crest.
     const footing=.67+.085*Math.sin(i*1.31+side)**2;
     ribbon(center,.064,footing,i*2.53+side,start,end);
     ribbon(center,.040,footing+.105,i*2.53+side,start,end);
     ribbon(center,.015,footing+.16,i*2.53+side,start,end);
    }else{
     ribbon(center,.036,.73,i*2.53+side,start,end);
     ribbon(center,.015,.81,i*2.53+side,start,end);
    }
   }
  }
  if(loaded){
   // A small raised lip catches the light where the bristles leave the paint.
   const end=this.sections[last],limit=end.travel-scale*.23;
   let from=last;
   while(from>0&&this.sections[from].travel>limit)from--;
   if(end.load>.55)ribbon(0,.54,.93,3.17,from,last);
   this.scaleDepth(ctx);
  }
 }

 private scaleDepth(ctx:CanvasRenderingContext2D){
  if(this.sections.every(section=>section.pressure>=.998))return;
  const gray=(p:number)=>{const v=Math.round((.2+.8*p)*255);return `rgb(${v},${v},${v})`;};
  const last=this.sections.length-1;
  ctx.save();
  ctx.globalCompositeOperation='multiply';
  if(this.sections.every(section=>Math.abs(section.pressure-this.sections[0].pressure)<.016)){
   ctx.fillStyle=gray(this.sections[0].pressure);
   ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  }else for(let i=0;i<last;){
   const start=this.sections[i];
   let j=i+1;
   while(j<last&&this.sections[j].travel-start.travel<this.width*.10&&Math.abs(this.sections[j].pressure-start.pressure)<.05)j++;
   const end=this.sections[j],a=i===0?-1:0,b=j===last?1:0;
   const patch=new Path2D();
   this.point(patch,start,-1.2,a,true);
   this.point(patch,start,1.2,a);
   this.point(patch,end,1.2,b);
   this.point(patch,end,-1.2,b);
   patch.closePath();
   if(start.x!==end.x||start.y!==end.y){
    const gradient=ctx.createLinearGradient(start.x,start.y,end.x,end.y);
    gradient.addColorStop(0,gray(start.pressure));
    gradient.addColorStop(1,gray(end.pressure));
    ctx.fillStyle=gradient;
    ctx.fill(patch);
   }
   i=j;
  }
  ctx.restore();
 }
}

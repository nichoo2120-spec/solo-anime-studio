import type {SweptOil} from './sweptOil';
import type { ImpastoControls } from '../core/impasto';
import type { StampDab } from './stampBrush';
import type { RasterRegion } from './liveRaster';
import {flatOilContactPath,loadedOilContactPath,oilSilhouette} from './oilSilhouette';

// Width is across the bristles. The long axis of each groove is the drag direction.
const profiles = {
  sketch:    { exponent: 2.4, bundles: 13, ridge: .13, dry: .21, crown: .37 },
  filbert:   { exponent: 2.0, bundles: 6,  ridge: .16, dry: .09, crown: .79 },
  bristle:   { exponent: 4.5, bundles: 11, ridge: .29, dry: .18, crown: .65 },
  flat:      { exponent: 5.8, bundles: 5,  ridge: .13, dry: .07, crown: .84 },
  highlight: { exponent: 2.7, bundles: 4,  ridge: .22, dry: .08, crown: .96 },
};
const flatOilProfile = { exponent: 3.2, bundles: 12, ridge: .16, dry: .18, crown: .88 };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function ease(v: number) {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
}

const cache = new Map<string, HTMLCanvasElement>();
const sweptContacts = new Map<string, HTMLCanvasElement>();
const contactBounds=new WeakMap<HTMLCanvasElement,{left:number;top:number;right:number;bottom:number}>();

export function oilContactBounds(s:ImpastoControls){
 const atlas=oilContact(s,1);
 return contactBounds.get(atlas);
}

function sweptContact(softness:number,loaded:boolean,cpu:boolean){
 const key=[softness,loaded,cpu].join(':');
 const hit=sweptContacts.get(key);
 if(hit)return hit;
 const canvas=Object.assign(document.createElement('canvas'),{width:256,height:256});
 const ctx=canvas.getContext('2d',cpu?{willReadFrequently:true}:undefined)!;
 ctx.scale(2,2);
 if(softness>0)ctx.filter=`blur(${softness*1.9}px)`;
 ctx.fillStyle='#fff';
 ctx.fill(loaded?loadedOilContactPath():flatOilContactPath());
 ctx.resetTransform();
 ctx.filter='none';
 if(cpu){
  const {width,height}=canvas,alpha=ctx.getImageData(0,0,width,height).data;
  let left=width,top=height,right=0,bottom=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(alpha[(y*width+x)*4+3]){
   left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
  }
  // Include a source texel for bilinear sampling near the contact boundary.
  contactBounds.set(canvas,{
   left:2*(left-1)/width-1,top:2*(top-1)/height-1,
   right:2*(right+1)/width-1,bottom:2*(bottom+1)/height-1,
  });
 }
 if(sweptContacts.size>=16)sweptContacts.delete(sweptContacts.keys().next().value!);
 sweptContacts.set(key,canvas);
 return canvas;
}

export function oilContact(s: ImpastoControls, pressure: number, heightOnly = false): HTMLCanvasElement {
  if((s.impastoVersion??0)>=21&&!heightOnly)return sweptContact(s.oilSoftness??.2,(s.impastoVersion??0)>=24,(s.impastoVersion??0)>=26);
  const flatOil = (s.impastoVersion ?? 0) >= 20;
  const loaded=(s.impastoVersion??0)>=24;
  const tip = s.oilTip ?? 'filbert', profile = flatOil && !loaded ? flatOilProfile : profiles[tip];
  const softness = s.oilSoftness ?? .2, strength = s.oilBristles ?? .75;
  const dry = 1 - Math.round(clamp(pressure) * 8) / 8;
  const irregular = (s.impastoVersion ?? 0) >= 9;
  const flat = (s.impastoVersion ?? 0) >= 12 && tip === 'bristle';
  const smooth = (s.impastoVersion ?? 0) >= 17;
  const size = smooth ? 256 : 128;
  const silhouette = (s.impastoVersion ?? 0) >= 10 ? oilSilhouette(tip, flat, size, flatOil,loaded) : undefined;
  const softEdge = (s.impastoVersion ?? 0) >= 13;
  const raisedLip = (s.impastoVersion === 16 || smooth && (tip === 'bristle' || tip === 'flat')) && heightOnly;
  const key = [tip, softness, strength, dry, heightOnly, irregular, !!silhouette, flat, softEdge, raisedLip, smooth, flatOil,loaded,(s.impastoVersion??0)>=26].join(':');
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d',(s.impastoVersion??0)>=26?{willReadFrequently:true}:undefined)!;
  const pixels = ctx.createImageData(size, size);
  const axial = Array.from({ length: size }, (_, y) => Math.abs((y + .5) * 2 / size - 1) ** profile.exponent);
  const tipEnds = irregular ? Array.from({ length: size }, (_, y) => Math.abs((y + .5) * 2 / size - 1) ** 2.4) : undefined;
  for (let x = 0; x < size; x++) {
    const u = (x + .5) * 2 / size - 1;
    const across = Math.abs(u) ** profile.exponent;
    const phase = Math.PI * profile.bundles * u + .72 * Math.sin(5.8 * u + .4)
      + (irregular ? .52 * Math.sin(14 * u + 1.9) + .3 * Math.sin(31 * u) : 0);
    const bundle = .5 + .5 * Math.cos(phase);
    const fine = .5 + .5 * Math.sin(phase * 3.17 + 1.6 * Math.sin(u * 19));
    const groove = .77 * bundle + .23 * fine;
    // Keep the bristle lanes aligned with travel, but give neighbouring
    // bundles different lengths and split the ends of the weaker lanes.
    const strand = irregular ? strength * (.42 + .58 * dry) *
      (.06 * (1 - fine) + .095 * (1 - bundle) + .048 * Math.sin(17 * u + .8)) : 0;
    for (let y = 0; y < size; y++) {
      const radius = (across + axial[y]) ** (1 / profile.exponent);
      const index = y * size + x;
      const edge = silhouette
        ? silhouette[index] * 1.3 - dry * strength * .028 * (1 - groove)
        : 1 - radius - profile.dry * strength * (.35 + dry) * (1 - groove) - strand * (tipEnds?.[y] ?? 0);
      const i = index * 4;
      let gray = 255, alpha = 255;
      if (heightOnly) {
        const bodyRadius = silhouette ? Math.min(1, radius * radius) : radius * radius;
        const rimWidth = tip === 'bristle' ? .095 : .14;
        // A low shoulder gathers at the edges and varies between the bristle lanes.
        const rim = flatOil
          ? (.12 + .10 * bundle) * ease(1 - Math.abs(silhouette![index] - .055) / .048) * ease((Math.abs(u) - .48) / .22)
          : raisedLip ? (smooth ? .32 : .45) * ease(1 - Math.abs(Math.abs(u) - .79 - .028*Math.sin(9*u)) / (smooth ? rimWidth * 1.28 : rimWidth)) : 0;
        const body = profile.crown * (.76 + .24 * (1 - bodyRadius)) + rim;
        gray = Math.round(255 * clamp(ease(edge / (raisedLip ? .16 : .22)) * (body - strength * profile.ridge * (1 - groove) * (smooth ? .76 : 1))));
      } else {
        const coverage = ease(edge / ((softEdge ? .055 : .025) + softness * .09 + dry * .07));
        const gap = irregular ? ease((radius - .48) / .47) * dry * strength * (1 - groove) ** 3 : 0;
        alpha = Math.round(255 * coverage * (1 - gap));
      }
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = gray;
      pixels.data[i + 3] = alpha;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if (cache.size >= 96) cache.delete(cache.keys().next().value!);
  cache.set(key, canvas);
  return canvas;
}

// Follow the stroke with overlapping height bands. Stamping relief at fixed
// intervals leaves a row of identical ridges along the outside of a turn.
function sweepFlatOil(ctx:CanvasRenderingContext2D,s:ImpastoControls,dabs:StampDab[],box:RasterRegion){
  const travel=[0];
  for(let i=1;i<dabs.length;i++){
    travel.push(travel[i-1]+Math.hypot(dabs[i].x-dabs[i-1].x,dabs[i].y-dabs[i-1].y));
  }
  const length=travel.at(-1)!;
  const acrossX=dabs.map(d=>Math.cos(d.angle)*d.rx);
  const acrossY=dabs.map(d=>Math.sin(d.angle)*d.rx);
  const positions=new Float32Array(dabs.length);
  const ribbon=(center:number,width:number,height:number,phase:number,start=0,end=dabs.length-1)=>{
    const path=new Path2D();
    for(let i=start;i<=end;i++){
      const t=travel[i];
      const drift=Math.sin(t*.026+phase)*.010+Math.sin(t*.091-phase)*.003;
      positions[i]=center+drift;
    }
    for(let side=0;side<2;side++){
      const sign=side===0?1:-1;
      for(let index=0;index<=end-start;index++){
        const i=side===0?start+index:end-index;
        const dab=dabs[i],distance=Math.min(travel[i],length-travel[i]);
        const roundEnd=Math.min(1,.45+distance/Math.max(1,Math.abs(dab.ry)*.55));
        const feather=.08+.92*Math.min(1,Math.min(i-start,end-i)/3);
        const u=(positions[i]+sign*width*feather*(.84+.16*Math.sin(travel[i]*.034+phase)))*roundEnd;
        const x=dab.x+u*acrossX[i]-box.x,y=dab.y+u*acrossY[i]-box.y;
        if(!side&&!index)path.moveTo(x,y);
        else path.lineTo(x,y);
      }
    }
    const gray=Math.round(height*255);
    ctx.fillStyle=`rgb(${gray},${gray},${gray})`;
    ctx.fill(path);
  };
  // Broad, shallow layers form the body. Thin uneven grooves and a raised
  // shoulder follow the same centerline, including through turns.
  for(let band=0;band<24;band++)ribbon(0,.96-band*.020,.06+ease((band+1)/24)*.76,band*.37);
  const strength=s.oilBristles??.75,last=dabs.length-1;
  for(let lane=0;lane<36;lane++){
    const u=(lane-17.5)*.044+.014*Math.sin(lane*2.27);
    const height=.82-strength*(.10-.08*Math.sin(lane*1.87)**2);
    const start=Math.floor(last*.20*Math.sin(lane*3.2)**2);
    const end=last-Math.floor(last*.30*Math.sin(lane*1.22)**2);
    ribbon(u,.007+.011*Math.sin(lane*1.31)**2,height,lane*2.41,start,end);
  }
  for(const side of [-1,1]){
    ribbon(side*.81,.045,.65,side*2.7);
    for(let i=0;i<4;i++){
      const start=Math.floor(last*(i*.24+.065*Math.sin(i*3.54+side)**2));
      const end=Math.min(last,start+Math.ceil(last*(.14+.16*Math.sin(i*2.1+side)**2)));
      ribbon(side*.81,.038,.72,i*3.17+side,start,end);
      ribbon(side*.81,.019,.80,i*3.17+side,start,end);
    }
  }
}

export function sweepOilHeight(ctx: CanvasRenderingContext2D, s: ImpastoControls, dabs: StampDab[], box: RasterRegion, swept?: SweptOil) {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, box.width, box.height);
  const depth = (s.oilDepth ?? .65)*((s.impastoVersion??0)>=24&&!swept? .2+.8*(dabs[0]?.pressure??1):1);
  if(swept){
    swept.height(ctx,s);
    ctx.globalAlpha=1-depth;
    ctx.fillStyle='#000';
    ctx.fillRect(0,0,box.width,box.height);
    ctx.restore();
    return;
  }
  // A single grayscale stamp over black needs no MAX blend. Source-over
  // gives the same relief and keeps the ordinary Canvas stamping fast path.
  ctx.globalCompositeOperation = (s.impastoVersion??0)>=26&&dabs.length===1?'source-over':'lighten';
  const continuous=s.impastoVersion===20&&dabs.length>2&&!s.oilCanvas;
  if(continuous){
    ctx.globalCompositeOperation='source-over';
    sweepFlatOil(ctx,s,dabs,box);
    ctx.globalCompositeOperation='lighten';
  }
  // Pressure controls the contact width and deposited alpha continuously. A
  // single relief atlas avoids terraces where the dry-mask bucket changes.
  const relief = oilContact(s, 1, true);
  let previous: StampDab | undefined;
  for (const dab of continuous?[dabs[0],dabs[dabs.length-1]]:dabs) {
    if (!depth || !dab.rx || !dab.ry) continue;
    // On straight runs the raised centre of adjacent dabs already overlaps.
    // Retain the endpoints, turns and width changes at the full input resolution.
    if (previous && dab !== dabs[dabs.length - 1]) {
      const spacing=s.impastoVersion===20?.19:(s.impastoVersion??0)>=13?.06:(s.impastoVersion??0)>=10?.09:.18;
      const step = spacing * Math.min(Math.abs(dab.rx), Math.abs(dab.ry));
      if ((dab.x - previous.x) ** 2 + (dab.y - previous.y) ** 2 < step * step &&
          Math.abs(dab.angle - previous.angle) < .025 && Math.abs(dab.rx - previous.rx) < .35 &&
          Math.abs(dab.ry - previous.ry) < .35) continue;
    }
    previous = dab;
    const cos = Math.cos(dab.angle), sin = Math.sin(dab.angle);
    // Use full opacity for the MAX operation. Alpha accumulation would make
    // relief depend on dab spacing. Scale intensity once after the sweep.
    ctx.setTransform(cos * dab.rx, sin * dab.rx, -sin * dab.ry, cos * dab.ry, dab.x - box.x, dab.y - box.y);
    ctx.drawImage(relief, -1, -1, 2, 2);
  }
  ctx.resetTransform();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1 - depth;
  ctx.fillRect(0, 0, box.width, box.height);
  ctx.restore();
}

import type {Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';
import type {StampDab} from './stampBrush';

let sampleCanvas: HTMLCanvasElement | undefined;
let tintCanvas: HTMLCanvasElement | undefined;
const clamp = (value: number, limit: number) => Math.max(0, Math.min(limit - 1, Math.floor(value)));

type PigmentLane = {r: number; g: number; b: number; amount: number; x: number; y: number; width: number};

function laneColor(lane: PigmentLane, step: number) {
 const alpha = step > .01
  ? 1 - (1 - lane.amount * .97) ** Math.min(1, 1.3 * step / lane.width)
  : lane.amount;
 return `rgba(${Math.round(lane.r)},${Math.round(lane.g)},${Math.round(lane.b)},${alpha})`;
}

/** Sample between pickup cells without mixing transparent black into the paint. */
function samplePigment(pixels:Uint8ClampedArray,w:number,h:number,x:number,y:number,
                       out:{r:number;g:number;b:number;coverage:number}) {
 const left=Math.floor(x),top=Math.floor(y),fx=x-left,fy=y-top;
 out.r=out.g=out.b=out.coverage=0;
 for(let oy=0;oy<2;oy++) for(let ox=0;ox<2;ox++) {
  const i=(clamp(top+oy,h)*w+clamp(left+ox,w))*4;
  const weight=pixels[i+3]/255*(ox?fx:1-fx)*(oy?fy:1-fy);
  out.r+=pixels[i]*weight;
  out.g+=pixels[i+1]*weight;
  out.b+=pixels[i+2]*weight;
  out.coverage+=weight;
 }
 if(out.coverage){
  out.r/=out.coverage;
  out.g/=out.coverage;
  out.b/=out.coverage;
 }
}

/** Each group of bristles carries the pigment directly behind that group. */
function combOilPigment(ctx: CanvasRenderingContext2D, s: Stroke, dabs: StampDab[],
                        pixels: Uint8ClampedArray, sw: number, sh: number,
                        left: number, top: number, scale: number, box: RasterRegion) {
 const lanes: (PigmentLane | undefined)[] = Array(5).fill(undefined);
 const last = dabs.at(-1);
 const fresh = parseInt(s.color.slice(1), 16);
 const wet = s.oilPickup ?? .15;
 const carry = Math.max(4, s.size * (.33 + wet * 1.5));
 const smooth=(s.impastoVersion??0)>=17;
 const sample={r:0,g:0,b:0,coverage:0};
 let previous: StampDab | undefined;
 for (const dab of dabs) {
  const distance = previous ? Math.hypot(dab.x - previous.x, dab.y - previous.y) : 0;
  if (previous && dab !== last && distance < scale &&
      Math.abs((dab.paintLoad ?? 0) - (previous.paintLoad ?? 0)) < .04 &&
      Math.abs((dab.heading ?? 0) - (previous.heading ?? 0)) < .12) continue;
  const heading = dab.heading ?? 0, dx = Math.cos(heading), dy = Math.sin(heading);
  const relative = dab.angle - heading;
  const across = Math.hypot(dab.rx * Math.sin(relative), dab.ry * Math.cos(relative));
  const reach = Math.max(1, across * .28);
  const width = Math.max(scale, across * .58);
  const retained = Math.exp(-distance / carry);
  const reload = Math.min(1, (dab.paintLoad ?? 0) * dab.level);
  for (let j = 0; j < lanes.length; j++) {
   const old = lanes[j], offset = (j - 2) * across * .43;
   const x = dab.x - dy * offset, y = dab.y + dx * offset;
   const sampleX=(x-dx*reach-left)/scale,sampleY=(y-dy*reach-top)/scale;
   const i=(clamp(sampleY,sh)*sw+clamp(sampleX,sw))*4;
   if(smooth) samplePigment(pixels,sw,sh,sampleX-.5,sampleY-.5,sample);
   else {
    sample.r=pixels[i]; sample.g=pixels[i+1]; sample.b=pixels[i+2]; sample.coverage=pixels[i+3]/255;
   }
   const held = (old?.amount ?? 0) * retained * (1 - reload);
   const picked = sample.coverage * (old?.amount ? 1 - retained : 1) * (1 - reload);
   const total = held + picked + reload;
   const amount = total > .005 ? total : 0;
   const r = amount ? ((old?.r ?? 0) * held + sample.r * picked + (fresh >> 16 & 255) * reload) / total : 0;
   const g = amount ? ((old?.g ?? 0) * held + sample.g * picked + (fresh >> 8 & 255) * reload) / total : 0;
   const b = amount ? ((old?.b ?? 0) * held + sample.b * picked + (fresh & 255) * reload) / total : 0;
   const lane = {r, g, b, amount, x: x - box.x, y: y - box.y, width};
   lanes[j] = lane;
   if (!amount && !old?.amount) continue;
   const step = old ? Math.hypot(lane.x - old.x, lane.y - old.y) : 0;
   if (!old || step <= .01) {
    if (!old || distance > .01) {
     ctx.fillStyle = laneColor(lane, 0);
     ctx.beginPath();
     ctx.arc(lane.x, lane.y, lane.width / 2, 0, Math.PI * 2);
     ctx.fill();
    }
    continue;
   }
   const start = laneColor(old, step), end = laneColor(lane, step);
   if (start === end) ctx.strokeStyle = end;
   else {
    const gradient = ctx.createLinearGradient(old.x, old.y, lane.x, lane.y);
    gradient.addColorStop(0, start);
    gradient.addColorStop(1, end);
    ctx.strokeStyle = gradient;
   }
   ctx.lineWidth = (old.width + lane.width) / 2;
   ctx.beginPath();
   ctx.moveTo(old.x, old.y);
   ctx.lineTo(lane.x, lane.y);
   ctx.stroke();
  }
  previous = dab;
 }
}

export function carriedOilPigment(base: HTMLCanvasElement, s: Stroke, dabs: StampDab[],
                                  box: RasterRegion, baseX: number, baseY: number) {
 const sample = sampleCanvas ??= document.createElement('canvas');
 const tint = tintCanvas ??= document.createElement('canvas');
 // The pickup grid is aligned to document pixels. Only the colour read is
 // reduced. The visible tip and its height are drawn at full resolution.
 const left = Math.max(baseX, Math.floor((box.x - 8) / 4) * 4);
 const top = Math.max(baseY, Math.floor((box.y - 8) / 4) * 4);
 const w = Math.min(baseX + base.width, box.x + box.width + 8) - left;
 const h = Math.min(baseY + base.height, box.y + box.height + 8) - top;
 if (w <= 0 || h <= 0) return;
 const scale = 4;
 const sw = Math.ceil(w / scale), sh = Math.ceil(h / scale);
 if (sample.width !== sw) sample.width = sw;
 if (sample.height !== sh) sample.height = sh;
 const read = sample.getContext('2d', {willReadFrequently: true})!;
 read.clearRect(0, 0, sw, sh);
 read.drawImage(base, left - baseX, top - baseY, w, h, 0, 0, w / scale, h / scale);
 const pixels = read.getImageData(0, 0, sw, sh).data;
 const loadsFreshPaint = (s.impastoVersion ?? 0) >= 11;
 const offsetX = loadsFreshPaint ? box.x % scale : 0, offsetY = loadsFreshPaint ? box.y % scale : 0;
 const tintWidth = loadsFreshPaint ? Math.ceil((box.width + offsetX) / scale) : box.width;
 const tintHeight = loadsFreshPaint ? Math.ceil((box.height + offsetY) / scale) : box.height;
 if (tint.width !== tintWidth) tint.width = tintWidth;
 if (tint.height !== tintHeight) tint.height = tintHeight;
 const ctx = tint.getContext('2d')!;
 ctx.resetTransform();
 ctx.clearRect(0, 0, tintWidth, tintHeight);
 if (loadsFreshPaint) ctx.setTransform(1 / scale, 0, 0, 1 / scale, offsetX / scale, offsetY / scale);
 ctx.lineCap = 'round';
 if ((s.impastoVersion ?? 0) >= 14) {
  combOilPigment(ctx, s, dabs, pixels, sw, sh, left, top, scale, box);
  ctx.resetTransform();
  return tint;
 }
 const reach = Math.max(2, s.size * .25);
 const carry = Math.max(4, s.size * (((s.impastoVersion ?? 0) >= 9 ? .33 : .18) + (s.oilPickup ?? .15) * 1.5));
 const fresh = parseInt(s.color.slice(1), 16);
 let r = 0, g = 0, b = 0, amount = 0;
 let previous: {x: number; y: number; color: string; amount: number} | undefined;
 for (const dab of dabs) {
  const x = dab.x - box.x, y = dab.y - box.y;
  const distance = previous ? Math.hypot(x - previous.x, y - previous.y) : 0;
  const retained = amount * Math.exp(-distance / carry);
  const heading = dab.heading ?? 0;
  const sx = clamp((dab.x - Math.cos(heading) * reach - left) / scale, sw);
  const sy = clamp((dab.y - Math.sin(heading) * reach - top) / scale, sh);
  const i = (sy * sw + sx) * 4;
  const pigment = pixels[i + 3] / 255;
  const picked = pigment * (amount === 0 ? 1 : 1 - Math.exp(-distance / carry));
  const total = retained + picked;
  if (total > .005) {
   r = (r * retained + pixels[i] * picked) / total;
   g = (g * retained + pixels[i + 1] * picked) / total;
   b = (b * retained + pixels[i + 2] * picked) / total;
  }
  amount = total > .005 ? Math.min(1, total) : 0;
  // A loaded contact reloads the brush even when this gesture began on
  // blank canvas. Relaxing the same contact can then pull that paint away.
  if (loadsFreshPaint) {
   const reload = (dab.paintLoad ?? 0) * dab.level;
   const contents = amount * (1 - reload) + reload;
   if (contents > 0) {
    r = (r * amount * (1 - reload) + (fresh >> 16 & 255) * reload) / contents;
    g = (g * amount * (1 - reload) + (fresh >> 8 & 255) * reload) / contents;
    b = (b * amount * (1 - reload) + (fresh & 255) * reload) / contents;
    amount = contents;
   }
  }
  const width = Math.max(1, 2 * Math.hypot(dab.rx, dab.ry));
  // Compensate for overlap between round segments so a brush carrying a
  // small amount of paint does not repeatedly build to full opacity.
  const alpha = loadsFreshPaint && distance > 0
   ? 1 - (1 - amount * .96) ** Math.min(1, 1.45 * distance / width)
   : amount;
  const color = `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;
  if (!amount && !previous?.amount) {
   previous = {x, y, color, amount};
   continue;
  }
  if (!previous || distance < .001) {
   ctx.fillStyle = color;
   ctx.beginPath();
   ctx.arc(x, y, width / 2, 0, Math.PI * 2);
   ctx.fill();
  } else {
   if (loadsFreshPaint && previous.color === color) ctx.strokeStyle = color;
   else {
    const gradient = ctx.createLinearGradient(previous.x, previous.y, x, y);
    gradient.addColorStop(0, previous.color);
    gradient.addColorStop(1, color);
    ctx.strokeStyle = gradient;
   }
   ctx.lineWidth = width;
   ctx.beginPath();
   ctx.moveTo(previous.x, previous.y);
   ctx.lineTo(x, y);
   ctx.stroke();
  }
  previous = {x, y, color, amount};
 }
 ctx.resetTransform();
 return tint;
}

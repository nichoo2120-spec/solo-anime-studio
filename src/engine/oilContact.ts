import type { ImpastoControls } from '../core/impasto';
import type { StampDab } from './stampBrush';
import type { RasterRegion } from './liveRaster';
import {oilSilhouette} from './oilSilhouette';

// Width is across the bristles. The long axis of each groove is the drag direction.
const profiles = {
  sketch:    { exponent: 2.4, bundles: 13, ridge: .13, dry: .21, crown: .37 },
  filbert:   { exponent: 2.0, bundles: 6,  ridge: .16, dry: .09, crown: .79 },
  bristle:   { exponent: 4.5, bundles: 11, ridge: .29, dry: .18, crown: .65 },
  flat:      { exponent: 5.8, bundles: 5,  ridge: .13, dry: .07, crown: .84 },
  highlight: { exponent: 2.7, bundles: 4,  ridge: .22, dry: .08, crown: .96 },
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function ease(v: number) {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
}

const cache = new Map<string, HTMLCanvasElement>();

export function oilContact(s: ImpastoControls, pressure: number, heightOnly = false): HTMLCanvasElement {
  const tip = s.oilTip ?? 'filbert', profile = profiles[tip];
  const softness = s.oilSoftness ?? .2, strength = s.oilBristles ?? .75;
  const dry = 1 - Math.round(clamp(pressure) * 8) / 8;
  const irregular = (s.impastoVersion ?? 0) >= 9;
  const flat = (s.impastoVersion ?? 0) >= 12 && tip === 'bristle';
  const smooth = (s.impastoVersion ?? 0) >= 17;
  const size = smooth ? 256 : 128;
  const silhouette = (s.impastoVersion ?? 0) >= 10 ? oilSilhouette(tip, flat, size) : undefined;
  const softEdge = (s.impastoVersion ?? 0) >= 13;
  const raisedLip = (s.impastoVersion === 16 || smooth && (tip === 'bristle' || tip === 'flat')) && heightOnly;
  const key = [tip, softness, strength, dry, heightOnly, irregular, !!silhouette, flat, softEdge, raisedLip, smooth].join(':');
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d')!;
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
        const rim = raisedLip ? (smooth ? .32 : .45) * ease(1 - Math.abs(Math.abs(u) - .79 - .028*Math.sin(9*u)) / (smooth ? rimWidth * 1.28 : rimWidth)) : 0;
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

export function sweepOilHeight(ctx: CanvasRenderingContext2D, s: ImpastoControls, dabs: StampDab[], box: RasterRegion) {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, box.width, box.height);
  ctx.globalCompositeOperation = 'lighten';
  const depth = s.oilDepth ?? .65;
  // Pressure controls the contact width and deposited alpha continuously. A
  // single relief atlas avoids terraces where the dry-mask bucket changes.
  const relief = oilContact(s, 1, true);
  let previous: StampDab | undefined;
  for (const dab of dabs) {
    if (!depth || !dab.rx || !dab.ry) continue;
    // On straight runs the raised centre of adjacent dabs already overlaps.
    // Retain the endpoints, turns and width changes at the full input resolution.
    if (previous && dab !== dabs[dabs.length - 1]) {
      const spacing=(s.impastoVersion??0)>=13?.06:(s.impastoVersion??0)>=10?.09:.18;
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

import type {ImpastoControls} from '../core/impasto';

type OilTip = NonNullable<ImpastoControls['oilTip']>;
const profiles = {
 sketch: 'M5 77 C4 64 14 57 24 57 C29 46 40 45 49 36 C60 27 72 26 81 24 C90 23 96 11 107 13 C115 14 114 26 109 31 C109 37 124 38 122 45 C122 52 101 54 91 58 C82 63 64 62 56 65 C40 69 39 85 31 99 C25 113 12 113 7 101 Z M49 89 C55 82 72 81 81 86 C74 92 56 96 49 89 Z',
 filbert: 'M5 67 C8 60 4 50 11 45 C22 39 36 45 46 34 C54 25 65 25 75 20 C82 18 90 22 97 16 C107 9 112 20 116 27 C119 35 111 37 103 41 C96 46 104 52 117 56 C125 58 123 66 114 70 C105 74 107 80 98 84 C90 88 82 85 76 89 C65 99 52 91 43 98 C33 107 20 109 11 107 Z M79 105 C84 101 93 100 98 105 C92 110 83 111 79 105 Z',
 flat: 'M5 61 C8 46 19 44 25 36 C31 29 38 34 44 28 C48 23 54 25 61 19 C68 13 74 23 81 17 C90 9 98 17 105 14 C113 10 121 13 121 21 C120 32 112 35 104 37 C111 44 118 49 120 59 C121 67 113 68 103 68 C100 77 87 76 80 85 C75 93 61 92 56 101 C47 108 40 100 34 105 C24 110 19 103 16 95 C10 92 5 83 5 61 Z M80 100 C86 93 96 85 105 86 C102 95 91 103 80 100 Z',
 highlight: 'M5 65 C10 54 8 44 16 39 C30 34 39 45 49 33 C54 27 66 29 75 22 C85 12 97 7 103 18 C111 30 102 38 108 45 C114 50 119 56 113 63 C105 69 114 71 122 75 C128 80 121 89 110 90 C100 91 103 102 93 103 C85 103 81 95 74 98 C67 101 65 116 54 116 C42 116 43 101 34 103 C22 105 13 96 11 87 Z M61 119 C65 113 76 109 81 112 C80 118 70 124 61 119 Z M88 113 C91 109 98 107 101 111 C99 116 92 119 88 113 Z',
};
const cache = new Map<string, Float32Array>();
const flatBristles = 'M12 24 Q12 16 21 16 L104 16 Q113 16 113 25 Q123 27 117 36 Q111 42 118 48 Q124 54 117 62 Q109 68 117 75 Q124 80 116 88 Q110 93 116 101 Q119 111 109 112 L21 112 Q12 112 12 103 Z';

export function oilSilhouette(tip: OilTip, flat=false, size=128) {
 const key = [tip, flat, size].join(':');
 const cached = cache.get(key);
 if (cached) return cached;
 const canvas = Object.assign(document.createElement('canvas'), {width: size, height: size});
 const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
 const scale = size / 128;
 if(flat) ctx.setTransform(0,scale,-scale,0,size,0);
 else ctx.scale(scale,scale);
 ctx.fill(new Path2D(flat ? flatBristles : profiles[tip === 'bristle' ? 'flat' : tip]));
 const {data} = ctx.getImageData(0, 0, size, size);
 const distance = new Float32Array(size * size);
 for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
  const i = y * size + x;
  const coverage = data[i * 4 + 3] / 255;
  distance[i] = size === 128 ? (coverage >= 128 / 255 ? size : 0) : coverage === 1 ? size : coverage;
 }
 // Distance inside the tip supplies the soft edge and shoulder from the
 // same footprint. Detached bristles retain their own edge distance.
 for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
  const i = y * size + x;
  distance[i] = Math.min(distance[i], distance[i - 1] + 1, distance[i - size] + 1,
   distance[i - size - 1] + Math.SQRT2, distance[i - size + 1] + Math.SQRT2);
 }
 for (let y = size - 2; y > 0; y--) for (let x = size - 2; x > 0; x--) {
  const i = y * size + x;
  distance[i] = Math.min(distance[i], distance[i + 1] + 1, distance[i + size] + 1,
   distance[i + size - 1] + Math.SQRT2, distance[i + size + 1] + Math.SQRT2);
 }
 for (let i = 0; i < distance.length; i++) distance[i] = Math.max(0, distance[i] - .35) / (size / 2);
 cache.set(key, distance);
 return distance;
}

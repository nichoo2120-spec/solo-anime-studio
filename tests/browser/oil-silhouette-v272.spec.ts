import {expect, test} from '@playwright/test';

test('an oil pen tap paints the same silhouette used by its cursor', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {brushCursorTip} = await load('/src/engine/brushTipCursor.ts');
  const {drawStroke} = await load('/src/engine/renderer.ts');
  const make = (size: number) => Object.assign(document.createElement('canvas'), {width: size, height: size})
   .getContext('2d', {willReadFrequently: true})!;
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   const settings = {...p.settings, size: 128};
   const tip = brushCursorTip(settings, false)({direction: 0, pressure: 1, speed: 1, pen: true});
   const {alpha, width} = tip.mask.mask(128);
   const nib = make(width), input = nib.createImageData(width, width);
   for (let i = 0; i < alpha.length; i++) input.data[i * 4 + 3] = alpha[i];
   nib.putImageData(input, 0, 0);
   const expected = make(192);
   expected.translate(96, 96);
   expected.rotate(tip.angle);
   expected.scale(tip.x * settings.size, tip.y * settings.size);
   expected.drawImage(nib.canvas, -.5, -.5, 1, 1);
   const actual = make(192);
   drawStroke(actual, {...brushStrokeMetadata(settings, true), id: 'tip-contact', kind: 'stroke',
    tool: 'brush', size: settings.size, color: '#1f56c1', opacity: 1, pressure: true, response: 1,
    points: [{x: 96, y: 96, p: 1}]});
   const a = actual.getImageData(0, 0, 192, 192).data, b = expected.getImageData(0, 0, 192, 192).data;
   let overlap = 0, union = 0;
   for (let i = 3; i < a.length; i += 4) {
    overlap += Number(a[i] >= 128 && b[i] >= 128);
    union += Number(a[i] >= 128 || b[i] >= 128);
   }
   return {id: p.id, coverage: union, match: overlap / union, outline: alpha.join(',')};
  });
 });
 expect(results).toHaveLength(5);
 expect(new Set(results.map(r => r.outline)).size).toBeGreaterThanOrEqual(4);
 for (const r of results) {
  expect(r.coverage, r.id).toBeGreaterThan(500);
  expect(r.match, r.id).toBeGreaterThan(.99);
 }
});

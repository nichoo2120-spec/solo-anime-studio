import {expect, test} from '@playwright/test';

test('a light oil pen leaves a faint mark on blank paper and carries green across a red edge', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {drawStroke} = await load('/src/engine/renderer.ts');
  const {compositePaintStroke} = await load('/src/engine/paintCompositing.ts');
  const {mapPenPressure} = await load('/src/core/penPressure.ts');
  const make = () => Object.assign(document.createElement('canvas'), {width: 300, height: 160})
   .getContext('2d', {willReadFrequently: true})!;
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   function render(pressure: number, wetBase: boolean, pickup?: number) {
    const canvas = make(), source = make();
    if (wetBase) {
     canvas.fillStyle = '#23a835'; canvas.fillRect(0, 0, 130, 160);
     canvas.fillStyle = '#cc241e'; canvas.fillRect(130, 0, 170, 160);
    }
    const stroke = {...brushStrokeMetadata(p.settings, true), impastoVersion: 10, id: 'material-test', kind: 'stroke', tool: 'brush',
     pressure: true, pressureWidth: true, size: 85, color: '#193de7', opacity: p.settings.opacity,
     response: 1, oilPickup: pickup ?? p.settings.oilPickup,
     points: [60, 105, 160, 200, 245].map(x => ({x, y: 80, p: mapPenPressure(pressure)}))};
    drawStroke(source, stroke, 'final', undefined, false, true);
    compositePaintStroke(canvas, source.canvas, stroke);
    return [...canvas.getImageData(145, 80, 1, 1).data];
   }
   return {id: p.id, light: render(.22, false), wet: render(.22, true),
    dry: render(.22, true, 0), heavy: render(1, false)};
  });
 });
 expect(results).toHaveLength(5);
 for (const brush of results) {
  expect(brush.light[3], brush.id).toBeGreaterThanOrEqual(8);
  expect(brush.light[3], brush.id).toBeLessThan(100);
  expect(brush.wet[1], brush.id).toBeGreaterThan(brush.dry[1] + 14);
  expect(brush.wet[1], brush.id).toBeGreaterThan(brush.wet[2] + 14);
  expect(brush.heavy[3], brush.id).toBeGreaterThan(150);
 }
});

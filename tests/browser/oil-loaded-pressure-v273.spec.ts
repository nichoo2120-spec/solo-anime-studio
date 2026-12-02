import {expect, test} from '@playwright/test';

test('light pressure moves loaded oil and firmer pressure reloads the brush', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {drawStroke} = await load('/src/engine/renderer.ts');
  const {compositePaintStroke} = await load('/src/engine/paintCompositing.ts');
  const make = () => Object.assign(document.createElement('canvas'), {width: 410, height: 180})
   .getContext('2d', {willReadFrequently: true})!;
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   function render(sequence: number[], existing = false) {
    const canvas = make(), source = make();
    if (existing) {
     canvas.fillStyle = '#237b42'; canvas.fillRect(0, 0, 135, 180);
     canvas.fillStyle = '#b62730'; canvas.fillRect(135, 0, 275, 180);
    }
    const stroke = {...brushStrokeMetadata(p.settings, true), impastoVersion: 11, id: 'loaded-oil', kind: 'stroke', tool: 'brush',
     size: 85, color: '#2446dd', opacity: p.settings.opacity, pressure: true, pressureWidth: true, response: 1,
     points: [70, 95, 125, 160, 195, 260, 295, 335].map((x, i) => ({x, y: 90, p: sequence[i]}))};
    drawStroke(source, stroke, 'final', undefined, false, true);
    compositePaintStroke(canvas, source.canvas, stroke);
    const at = (x: number) => [...canvas.getImageData(x, 90, 1, 1).data];
    return {first: at(95), spread: at(160), gap: at(195), reload: at(295)};
   }
   const light = Array(8).fill(.35);
   const loaded = render([.72, .72, .35, .35, .35, .35, .72, .72]);
   return {id: p.id, light: render(light), wet: render(light, true), loaded};
  });
 });
 expect(results).toHaveLength(5);
 for (const {id, light, wet, loaded} of results) {
  expect(light.first[3], id).toBe(0);
  expect(light.spread[3], id).toBe(0);
  expect(wet.spread[1], id).toBeGreaterThan(46);
  expect(wet.spread[2], id).toBeLessThanOrEqual(0x42 + 1);
  expect(wet.spread[0], id).toBeLessThan(0xb6);
  expect(loaded.first[3], id).toBeGreaterThan(135);
  expect(loaded.spread[3], id).toBeGreaterThan(36);
  expect(loaded.spread[2], id).toBeGreaterThan(125);
  expect(loaded.reload[3], id).toBeGreaterThan(loaded.gap[3] + 35);
 }
});

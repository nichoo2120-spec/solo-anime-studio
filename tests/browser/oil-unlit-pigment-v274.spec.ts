import {expect, test} from '@playwright/test';

test('oil pickup carries the same pigment under either light angle and reduces the source ridge', async ({page}) => {
 await page.goto('/');
 const result = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {newProject, activeLayer} = await load('/src/core/model.ts');
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {LayerRenderer} = await load('/src/engine/renderer.ts');
  const settings = stockPresets.find((p: {id: string}) => p.id === 'oil-bristle').settings;
  const paint = {...brushStrokeMetadata(settings, true), impastoVersion: 12, size: 84, color: '#83b628', opacity: 1,
   kind: 'stroke', tool: 'brush', pressure: true, pressureWidth: true, response: 1};
  function render(oilLight: number) {
   const p = newProject('Oil pigment and height', 340, 220);
   const layer = activeLayer(p);
   const source = {...paint, id: 'ridge', oilLight, points: [{x: 120, y: 45, p: 1}, {x: 120, y: 180, p: 1}]};
   const spread = {...paint, id: 'spread', color: '#0c18dc',
    points: [{x: 95, y: 110, p: .35}, {x: 130, y: 110, p: .35}, {x: 168, y: 110, p: .35}, {x: 236, y: 110, p: .35}]};
   const renderer = new LayerRenderer(false);
   const before = {...layer, operations: [source]};
   const after = {...layer, operations: [source, spread]};
   const pixel = (canvas: HTMLCanvasElement, x: number, y: number) =>
    [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data];
   const old = renderer.getImpastoHeight(before, p);
   const next = renderer.getImpastoHeight(after, p);
   let reduced = 0;
   for (let y = 99; y < 121; y++) for (let x = 105; x < 138; x++)
    if (pixel(old, x, y)[0] > pixel(next, x, y)[0] + 4) reduced++;
   const final = renderer.get(after, p);
   const strip = [...final.getContext('2d')!.getImageData(166, 101, 33, 18).data];
   return {strip, outside: pixel(final, 170, 111), reduced};
  }
  const a = render(-90), b = render(90);
  return {different: a.strip.some((v, i) => v !== b.strip[i]), outside: a.outside, reduced: a.reduced};
 });
 expect(result.different).toBe(false);
 expect(result.outside[3]).toBeGreaterThan(10);
 expect(result.outside[1]).toBeGreaterThan(result.outside[2] + 40);
 expect(result.reduced).toBeGreaterThan(50);
});

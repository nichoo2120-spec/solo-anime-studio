import {expect, test} from '@playwright/test';

test('overlapping brush dabs remove only the pressure fraction of a ridge per pass', async ({page}) => {
 await page.goto('/');
 const checks = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {flattenOilHeight} = await load('/src/engine/stampBrush.ts');
  const {finalGeometry} = await load('/src/engine/geometryCache.ts');
  const {oilNib} = await load('/src/engine/impasto.ts');
  const box = {x: 0, y: 0, width: 280, height: 150};
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   const brush = {...brushStrokeMetadata(p.settings, true), impastoVersion: 13, size: 100, pressure: true, pressureWidth: true,
    response: 1, opacity: 1, oilPickup: .15, color: '#83b628', id: 'lift', kind: 'stroke', tool: 'brush'};
   function rest(fraction: number, spacing: number) {
    const height = Object.assign(document.createElement('canvas'), {width: 280, height: 150}).getContext('2d')!;
    height.fillStyle = '#c8c8c8'; height.fillRect(0, 0, 280, 150);
    const stroke = {...brush, tipSpacing: spacing,
     points: [45, 95, 145, 195, 235].map(x => ({x, y: 75, p: Math.sqrt(fraction)}))};
    flattenOilHeight(height, stroke, finalGeometry(stroke), box);
    const data = height.getImageData(75, 44, 100, 62).data;
    let smallest = 200;
    for (let i = 0; i < data.length; i += 4) smallest = Math.min(smallest, data[i]);
    return smallest / 200;
   }
   const softened = oilNib(brush, 1), previous = oilNib({...brush, impastoVersion: 12}, 1);
   const edgePixels = (nib: HTMLCanvasElement) => {
    const data = nib.getContext('2d')!.getImageData(0, 0, nib.width, nib.height).data;
    return data.filter((v, i) => i % 4 === 3 && v >= 12 && v <= 243).length;
   };
   return {id: p.id, five: rest(.05, .055), twenty: rest(.2, .055),
    frequent: rest(.2, .021), soft: edgePixels(softened), old: edgePixels(previous)};
  });
 });
 expect(checks).toHaveLength(5);
 for (const r of checks) {
  expect(r.five, r.id).toBeGreaterThanOrEqual(.935);
  expect(r.five, r.id).toBeLessThanOrEqual(.965);
  expect(r.twenty, r.id).toBeGreaterThanOrEqual(.78);
  expect(r.twenty, r.id).toBeLessThanOrEqual(.83);
  expect(Math.abs(r.twenty - r.frequent), r.id).toBeLessThanOrEqual(.015);
  expect(r.soft, r.id).toBeGreaterThan(r.old);
 }
});

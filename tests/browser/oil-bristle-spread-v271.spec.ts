import {expect, test} from '@playwright/test';

test('oil tips and their outlines spread across the stroke at steady light pressure', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {brushCursorTip} = await load('/src/engine/brushTipCursor.ts');
  const {stampPlan} = await load('/src/engine/stampBrush.ts');
  const {finalGeometry} = await load('/src/engine/geometryCache.ts');
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   const settings = {...p.settings, size: 60};
   const pressure = .3;
   const stroke = {...brushStrokeMetadata(settings, true), id: 'steady-pen', kind: 'stroke', tool: 'brush',
    size: settings.size, pressure: true, pressureWidth: true, color: '#2655c0', opacity: 1,
    response: 1, points: [40, 90, 140, 190, 240].map(x => ({x, y: 80, p: pressure}))};
   const {dabs} = stampPlan(stroke, finalGeometry(stroke));
   const start = dabs[0], middle = dabs.reduce((best: any, dab: any) => Math.abs(dab.x - 140) < Math.abs(best.x - 140) ? dab : best);
   const cursor = brushCursorTip(settings, false);
   const hover = cursor({direction: 0, pressure, speed: 1, pen: true});
   const moving = cursor({direction: 0, pressure, speed: 1, pen: true, drawing: true, travel: 100});
   return {id: p.id, widthRatio: middle.rx / start.rx, lengthRatio: middle.ry / start.ry,
    outlineRatio: moving.x / hover.x, thinOutline: moving.thinOutline, angle: moving.angle - hover.angle};
  });
 });
 expect(results).toHaveLength(5);
 for (const brush of results) {
  expect(brush.widthRatio, brush.id).toBeGreaterThan(1.22);
  expect(brush.lengthRatio, brush.id).toBeCloseTo(1, 5);
  expect(brush.outlineRatio, brush.id).toBeCloseTo(brush.widthRatio, 5);
  expect(brush.thinOutline, brush.id).toBe(true);
  expect(brush.angle, brush.id).toBeCloseTo(Math.PI / 2, 5);
 }
});

import {expect, test} from '@playwright/test';

test('light pressure combs existing pigment and firm pressure deposits fresh paint in the same gesture', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {newProject, activeLayer} = await load('/src/core/model.ts');
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {LayerRenderer} = await load('/src/engine/renderer.ts');
  const project = newProject('Wet oil gesture', 380, 240);
  const layer = activeLayer(project);
  const read = (canvas: HTMLCanvasElement, x: number, y: number) =>
   [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data];
  return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto').map((p: any) => {
   const brush = {...brushStrokeMetadata(p.settings, true), impastoVersion: 14, kind: 'stroke', tool: 'brush',
    opacity: 1, size: 100, pressure: true, pressureWidth: true, response: 1};
   const source = {...brush, id: 'ridge', color: '#83b628', points: [{x: 100, y: 55, p: 1}, {x: 100, y: 180, p: 1}]};
   const pull = {...brush, id: 'pull', color: '#2047da', points: [
    {x: 95, y: 110, p: .32}, {x: 122, y: 110, p: .32}, {x: 157, y: 110, p: .32},
    {x: 188, y: 110, p: .32}, {x: 213, y: 115, p: .42}, {x: 250, y: 128, p: .65},
    {x: 280, y: 135, p: .78}, {x: 320, y: 139, p: .85},
   ]};
   const renderer = new LayerRenderer(false);
   const before = {...layer, operations: [source]};
   const after = {...layer, operations: [source, pull]};
   const during = {...layer, operations: [source, {...pull, points: pull.points.slice(0, 5)}]};
   const blank = {...layer, operations: [{...pull, points: pull.points.slice(0, 4)}]};
   const originalHeight = read(renderer.getImpastoHeight(before, project), 105, 110)[0];
   const remainingHeight = read(renderer.getImpastoHeight(after, project), 105, 110)[0];
   const duringColor = read(renderer.get(during, project), 166, 110);
   const committed = renderer.get(after, project);
   return {id: p.id, originalHeight, remainingHeight, duringColor, spread: read(committed, 166, 110),
    reload: read(committed, 300, 137), blank: read(new LayerRenderer(false).get(blank, project), 166, 110)[3]};
  });
 });
 expect(results).toHaveLength(5);
 for (const {id, originalHeight, remainingHeight, duringColor, spread, reload, blank} of results) {
  expect(remainingHeight / originalHeight, id).toBeGreaterThan(.85);
  expect(remainingHeight, id).toBeLessThan(originalHeight);
  for (const carried of [duringColor, spread]) {
   expect(carried[3], id).toBeGreaterThan(7);
   expect(carried[3], id).toBeLessThan(64);
   expect(carried[1], id).toBeGreaterThan(carried[2] + 70);
  }
  expect(blank, id).toBe(0);
  expect(reload[3], id).toBeGreaterThan(240);
  expect(reload[2], id).toBeGreaterThan(reload[1] + 70);
 }
});

test('adjacent wet colors stay in their bristle paths through a turn', async ({page}) => {
 await page.goto('/');
 const result = await page.evaluate(async () => {
  const module = '/src/engine/oilPigment.ts';
  const {carriedOilPigment} = await import(module);
  const width = 240, height = 220;
  const canvas = Object.assign(document.createElement('canvas'), {width, height});
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8fc120';
  ctx.fillRect(0, 0, 106, 88);
  ctx.fillStyle = '#c52a27';
  ctx.fillRect(0, 88, 106, 65);
  const dabs = Array.from({length: 29}, (_, i) => {
   const theta = i * .03;
   return {x: 65 + 130 * Math.sin(theta), y: 88 + 130 * (1 - Math.cos(theta)),
    rx: 32, ry: 22, angle: theta + Math.PI / 2, heading: theta, level: 1, pressure: .32, paintLoad: 0, index: i};
  });
  function read(version: number) {
   const tint = carriedOilPigment(canvas, {impastoVersion: version, size: 92, oilPickup: .15, color: '#2047da'},
    dabs, {x: 0, y: 0, width, height}, 0, 0);
   const point = dabs[19];
   const at = (offset: number) => [...tint.getContext('2d').getImageData(
    Math.floor((point.x - Math.sin(point.heading) * offset) / 4),
    Math.floor((point.y + Math.cos(point.heading) * offset) / 4), 1, 1).data];
   return {inside: at(-15), outside: at(15)};
  }
  return {combed: read(14), old: read(13)};
 });
 expect(result.combed.inside[3]).toBeGreaterThan(40);
 expect(result.combed.outside[3]).toBeGreaterThan(40);
 expect(result.combed.inside[1]).toBeGreaterThan(result.combed.inside[0] + 35);
 expect(result.combed.outside[0]).toBeGreaterThan(result.combed.outside[1] + 65);
 expect(Math.sign(result.old.inside[0] - result.old.inside[1]))
  .toBe(Math.sign(result.old.outside[0] - result.old.outside[1]));
});

import { expect, test } from '@playwright/test';

test('each pen tip leaves a crowned end and its own continuous bristle relief', async ({ page }) => {
  await page.goto('/');
  const brushes = await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
    const { brushStrokeMetadata } = await load('/src/core/paintTips.ts');
    const { drawStroke } = await load('/src/engine/renderer.ts');
    return stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto')
      .map(({settings}: {settings: Record<string, unknown>}) => {
        const material = brushStrokeMetadata(settings, true);
        const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 150});
        const ctx = canvas.getContext('2d', {willReadFrequently: true})!;
        const stroke = {...material, kind: 'stroke', tool: 'brush', id: 'contact', size: 92,
          opacity: 1, color: '#ad7866', response: 1, pressure: true, pressureWidth: true,
          points: [{x: 65, y: 75, p: 1}, {x: 240, y: 75, p: 1}]};
        drawStroke(ctx, stroke, 'final', undefined, true, true);
        const data = ctx.getImageData(0, 0, 320, 150).data;
        const sample = (x: number, y: number) => data[(y * 320 + x) * 4];
        const mid = Array.from({length: 59}, (_, i) => sample(140, 46 + i));
        const drift = mid.map((value, i) => Math.abs(value - sample(175, 46 + i)));
        const cap = Array.from({length: 55}, (_, i) => sample(240 + i, 75));
        return {tip:material.oilTip,version: material.impastoVersion, peak: Math.max(...mid),
          relief: Math.max(...mid) - Math.min(...mid), drift: Math.max(...drift),
          capSteps: new Set(cap.filter(v => v > 0)).size, profile: mid.join(',')};
      });
  });
  expect(brushes).toHaveLength(5);
  expect(new Set(brushes.map(b => b.profile)).size).toBe(5);
  for (const brush of brushes) {
    expect(brush.version).toBe(19);
    expect(brush.relief).toBeGreaterThan(2);
    expect(brush.drift).toBeLessThanOrEqual(3);
    expect(brush.capSteps).toBeGreaterThan(4);
  }
});

test('the moving pen matches a fresh render after each group of samples', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
    const { brushStrokeMetadata } = await load('/src/core/paintTips.ts');
    const { drawStroke } = await load('/src/engine/renderer.ts');
    const { strokeGeometry } = await load('/src/engine/strokeGeometry.ts');
    const { LiveStrokeRaster } = await load('/src/engine/liveRaster.ts');
    const context = () => Object.assign(document.createElement('canvas'), {width: 400, height: 200})
      .getContext('2d', {willReadFrequently: true})!;
    const mismatches: string[] = [];
    for (const preset of stockPresets.filter((p: {category: string}) => p.category === 'Oil / Impasto')) {
      const live = new LiveStrokeRaster(), shown = context(), replay = context();
      const points = Array.from({length: 32}, (_, i) => ({
        x: 22 + 10 * i, y: 96 + 34 * Math.sin(i * .19), p: .4 + .6 * Math.sin(i / 32 * Math.PI),
      }));
      for (const n of [1, 3, 7, 11, 16, 24, 32]) {
        const stroke = {...brushStrokeMetadata(preset.settings, true), kind: 'stroke', tool: 'brush',
          id: 'moving', size: 50, opacity: 1, response: 1, pressure: true, pressureWidth: true,
          color: '#bd8870', points: points.slice(0, n)};
        const geometry = strokeGeometry(stroke);
        live.paint(shown, stroke, geometry);
        replay.clearRect(0, 0, 400, 200);
        drawStroke(replay, stroke, 'final', geometry, false, true);
        const a = shown.getImageData(0, 0, 400, 200).data, b = replay.getImageData(0, 0, 400, 200).data;
        if (a.some((v, i) => v !== b[i])) mismatches.push(preset.id + ' sample ' + n);
      }
    }
    return mismatches;
  });
  expect(result).toEqual([]);
});

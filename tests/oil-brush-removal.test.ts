import {expect,it} from 'vitest';
import {mergeCustomBrushes,newBrushLibrary,restoreBrushLibrary,stockPresets} from '../src/core/brushes';
import {savedOilPresets} from './fixtures/saved-oil-presets';

it('archives saved oil settings and selects a usable brush after upgrading',()=>{
 const old=savedOilPresets[3];
 const copy={...old,id:'custom-flat-copy',name:'Rainy Road',custom:true};
 const restored=restoreBrushLibrary({brushId:copy.id,presets:[...savedOilPresets,copy]});
 expect(restored.brushId).toBe('soft-paint');
 expect(restored.presets.some(p=>p.id===copy.id)).toBe(false);
 expect(restored.archivedOilPresets).toEqual([...savedOilPresets,copy]);
 expect(restoreBrushLibrary(restored).archivedOilPresets).toEqual(restored.archivedOilPresets);
 expect(mergeCustomBrushes(newBrushLibrary(),[copy]).added).toBe(0);
});

it('keeps oil preset definitions for replay checks and removes them from new libraries',()=>{
 const library=newBrushLibrary();
 expect(library.presets.some(p=>!!p.settings.impastoVersion)).toBe(false);
 expect(library.presets.filter(p=>p.settings.brushKind==='real-oil').map(p=>p.name)).toEqual(['Real Oil']);
 expect(stockPresets.filter(p=>p.settings.impastoVersion===27).map(p=>p.name))
  .toEqual(['Filbert Thick','Thick Flat','Flat Impasto Bristle','Sketch Painting','Impasto Highlight']);
 expect(stockPresets.find(p=>p.id==='flat-bristle-oil')?.settings.impastoVersion).toBe(23);
 expect(restoreBrushLibrary({brushId:'oil-flat'}).brushId).toBe('soft-paint');
});

import {expect,it} from 'vitest';
import {mergeCustomBrushes,newBrushLibrary,restoreBrushLibrary,updatePreset} from '../src/core/brushes';
import {savedOilPresets} from './fixtures/saved-oil-presets';

it('restores historical oil presets and custom settings for the next stroke',()=>{
 const library=newBrushLibrary(),old=savedOilPresets[3];
 const copy={...old,id:'custom-flat-copy',name:'Rainy Road',custom:true};
 const restored=restoreBrushLibrary({brushId:copy.id,presets:[...savedOilPresets,copy]});
 expect(restored.brushId).toBe(copy.id);
 expect(restored.presets.find(p=>p.id===copy.id)?.settings.impastoVersion).toBe(25);
 expect(restored.presets.find(p=>p.id===old.id)?.settings.size).toBe(old.settings.size);
 expect(mergeCustomBrushes(library,[copy]).added).toBe(1);
});

it('keeps flat bristle oil and restores all five impasto presets with their own controls',()=>{
 const library=newBrushLibrary();
 const restored=library.presets.filter(p=>p.settings.impastoVersion===25);
 expect(restored.map(p=>p.name)).toEqual(['Filbert Thick','Thick Flat','Flat Impasto Bristle','Sketch Painting','Impasto Highlight']);
 expect(library.presets.find(p=>p.id==='flat-bristle-oil')?.settings.impastoVersion).toBe(23);
 const [preset]=restored;
 const tuned=updatePreset(library,preset.id,{...preset.settings,size:300,oilLight:30,oilGloss:.76,oilSpecular:.15});
 const saved=restoreBrushLibrary({...tuned,brushId:preset.id});
 expect(saved.brushId).toBe(preset.id);
 expect(saved.presets.find(p=>p.id===preset.id)?.settings).toMatchObject({impastoVersion:25,size:300,oilLight:30,oilGloss:.76,oilSpecular:.15});
});

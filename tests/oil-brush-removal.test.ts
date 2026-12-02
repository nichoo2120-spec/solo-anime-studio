import {expect,it} from 'vitest';
import {mergeCustomBrushes,newBrushLibrary,restoreBrushLibrary} from '../src/core/brushes';
import {savedOilPresets} from './fixtures/saved-oil-presets';

it('retires oil presets and custom oil copies from existing and imported libraries',()=>{
 const library=newBrushLibrary();
 const oil=savedOilPresets[3];
 const copy={...oil,id:'custom-flat-copy',name:'Rainy Road',category:'Paint',custom:true};
 const pencil=library.presets[0];
 const customPencil={...pencil,id:'custom-pencil',name:'My pencil',custom:true,settings:{...pencil.settings,size:19}};
 const saved={...library,brushId:copy.id,presets:[...library.presets,...savedOilPresets,copy,customPencil]};
 const restored=restoreBrushLibrary(saved);
 expect(restored.brushId).toBe(library.brushId);
 expect(restored.presets.map(p=>p.id)).toEqual([...library.presets.map(p=>p.id),customPencil.id]);
 expect(restored.presets.find(p=>p.id===customPencil.id)?.settings.size).toBe(19);
 expect(restoreBrushLibrary({...saved,brushId:oil.id}).brushId).toBe(library.brushId);
 expect(mergeCustomBrushes(library,[copy,customPencil]).added).toBe(1);
});

import {oilCategory,type ImpastoControls} from '../../src/core/impasto';
import type {BrushSettings} from '../../src/engine/StudioEngine';
import {linearPressure} from '../../src/engine/strokeGeometry';

// Authoring settings from 0.5.281, used to construct saved-stroke fixtures.
const common:BrushSettings={size:4,opacity:.85,color:'#30343a',stabilization:.25,smoothness:25,pressure:true,pressureWidth:true,pressureOpacity:false,response:1,pressureCurve:linearPressure,taperStart:0,taperEnd:0,tolerance:24,textureStrength:.12};
function oil(id:NonNullable<ImpastoControls['oilTip']>,name:string,depth:number,size:number,rounded:boolean){
 const sketch=id==='sketch';
 const settings:BrushSettings={...common,brushKind:'oil-'+id,impastoVersion:19,oilPressureLoad:true,oilMinLoad:0,oilMaxLoad:1,oilJitter:.065,oilTip:id,oilDepth:depth,oilBristles:id==='bristle'?.95:.7,
  oilLight:-135,oilSoftness:rounded?.27:.12,oilPickup:.15,oilCanvas:sketch,tsEnabled:true,tsFollow:true,
  tsScaleX:id==='flat'?1.18:1,tsScaleY:rounded?.66:.44,brushTip:rounded?'soft-round':'flat-bristle',
  size,opacity:sketch?.69:1,flow:1,hardness:1,textureStrength:0,tipSpacing:.055,minSize:.09,stabilization:.12};
 return {id:settings.brushKind!,name,category:oilCategory,defaults:{...settings},settings};
}
export const savedOilPresets=[
 oil('sketch','Sketch Painting',.24,32,true),
 oil('filbert','Filbert Thick',.66,56,true),
 oil('bristle','Flat Impasto Bristle',.83,64,false),
 oil('flat','Thick Flat',.72,89,false),
 oil('highlight','Impasto Highlight',1,25,true),
];

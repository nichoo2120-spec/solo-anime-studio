import {impastoMetadata,oilCategory,type ImpastoControls} from './impasto';
import {importedCategory} from './bitmapBrush';
import type {BrushImportAsset} from './brushImport/types';
import {isInkAntialiasing} from './inkTip';
import {natureTipFromKind,natureCategory,naturePresets,natureSettings} from './natureBrush';
import {sanitizeBrushShape} from './brushShape';
import {sanitizeBrushBlend} from './brushBlend';
import {validCurve} from './brushCurves';
import {validImportedGrain} from './importedGrain';
import {smudgeMetadata,smudgeLimits} from './smudge';
import {dryControlLimits} from './dryBrush';
import {isColoringTip,isColorNib,coloringNibs,defaultColorNib,type ColorNib} from './coloring';
import {isPaintTip,isWatercolorTip,isMixTip,canMixTips} from './paintTips';
import type {BrushSettings} from '../engine/StudioEngine';
import {linearPressure} from '../engine/strokeGeometry';
import {sanitizeSilk} from './silkBlend';
export type BrushCategory='Pencil'|'Ink'|'Paint'|'Eraser'|typeof natureCategory|typeof importedCategory|typeof oilCategory;
export type BrushFamily='coloring'|'paint'|'media'|'watercolor'|'blend';
export type BrushPreset={id:string;name:string;category:BrushCategory;family?:BrushFamily;defaults:BrushSettings;settings:BrushSettings;custom?:boolean;pack?:string};
export type BrushMode='paint'|'mix';
export type BrushLibrary={brushId:string;eraserId:string;mode:BrushMode;presets:BrushPreset[];archivedOilPresets?:BrushPreset[]};
const common:BrushSettings={size:4,opacity:.85,color:'#30343a',stabilization:.25,smoothness:25,pressure:true,pressureWidth:true,pressureOpacity:false,response:1,pressureCurve:linearPressure,taperStart:0,taperEnd:0,tolerance:24,textureStrength:.12};
function preset(id:string,name:string,category:BrushCategory,patch:Partial<BrushSettings>,family?:BrushFamily):BrushPreset{const defaults={...common,brushKind:id,...patch};return {id,name,category,family,defaults,settings:{...defaults}};}
/** Retired library entry; its renderer and custom saved variants stay supported. */
export const legacyAirbrushPreset=preset('airbrush','Airbrush','Paint',{brushTip:'soft-round',tipAngle:0,tipSpacing:.08,flow:.08,hardness:0,pressureFlow:true,size:65,opacity:.3,textureStrength:0,pressureOpacity:true,pressureWidth:false},'media');
export const retiredBlendPresetIds=['color-blender','smudge-bristle','blender-soft','wet-mix'] as const;
export const isRetiredBlendPresetId=(id:string)=>retiredBlendPresetIds.includes(id as typeof retiredBlendPresetIds[number]);
const flatBristleOilId='flat-bristle-oil';
const oilPresets=[
 ['filbert','Filbert Thick',.68,56,.84,.61,1],
 ['flat','Thick Flat',.77,89,1.12,.49,1],
 ['bristle','Flat Impasto Bristle',.86,64,1,.56,1],
 ['sketch','Sketch Painting',.36,32,.90,.66,.90],
 ['highlight','Impasto Highlight',.96,25,.82,.46,1],
] as const;
function impastoPreset([tip,name,depth,size,x,y,opacity]:typeof oilPresets[number]){
 return preset('oil-'+tip,name,oilCategory,{
  impastoVersion:27,oilTip:tip,brushTip:'flat-bristle',oilDepth:depth,oilGloss:.55,oilSpecular:.48,
  oilLight:-135,oilCanvas:tip==='sketch',oilBristles:tip==='bristle'?.86:.72,oilSoftness:.18,
  oilPickup:.30,oilPressureLoad:true,oilMinLoad:0,oilMaxLoad:1,oilJitter:.035,
  tsEnabled:true,tsFollow:true,tsScaleX:x,tsScaleY:y,size,opacity,flow:1,hardness:1,
  minSize:.14,pressureOpacity:true,minOpacity:.24,tipSpacing:.075,textureStrength:0,stabilization:.10,smoothness:18,
 });
}
export const stockPresets:BrushPreset[]=[
 preset('hb','HB Pencil','Pencil',{brushKind:'graphite-hb',opacity:.78,size:4,textureStrength:.66,pressureOpacity:true}),
 preset('2b','2B Pencil','Pencil',{brushKind:'graphite-2b',size:6,opacity:.76,textureStrength:.82,response:.85,pressureOpacity:true}),
 preset('mechanical','Mechanical Pencil','Pencil',{brushKind:'graphite-mechanical',size:2,opacity:.9,textureStrength:.4,stabilization:.15,pressureOpacity:true}),
 preset('blue','Blue Animation Pencil','Pencil',{brushKind:'graphite-blue',color:'#649bd1',size:4,opacity:.68,textureStrength:.62,pressureOpacity:true}),
 preset('g-pen','G-Pen','Ink',{size:7,opacity:1,response:.7,taperStart:.025,taperEnd:.09,textureStrength:0}),
 preset('mapping','Mapping Pen','Ink',{size:4,opacity:1,response:1.6,taperStart:.04,taperEnd:.13,textureStrength:0}),
 preset('technical','Technical Pen','Ink',{size:4,opacity:1,pressureWidth:false,textureStrength:0,smoothness:40}),
 preset('brush-pen','Brush Pen','Ink',{size:14,opacity:1,response:.65,taperStart:.06,taperEnd:.15,textureStrength:0}),
 preset('ink-marker','Marker','Ink',{size:18,opacity:1,response:.8,taperStart:.025,taperEnd:.07,textureStrength:0}),
 preset('studio-ink','Studio Ink','Ink',{inkFlowAmount:.65,inkFlowLength:180,pressureWidth:false,velocityTaper:false,size:6,opacity:1,stabilization:.08,smoothness:28,response:.9,minSize:.08,maxSize:1,pressureCurve:[{x:0,y:0},{x:.25,y:.18},{x:.5,y:.45},{x:.75,y:.73},{x:1,y:1}],taperStart:.08,taperEnd:.2,textureStrength:0}),
 preset('contour-flow','Contour Flow','Ink',{inkFlowAmount:.92,inkFlowLength:160,pressureWidth:false,size:9,opacity:1,stabilization:.05,smoothness:18,response:1.1,minSize:.035,maxSize:1,pressureCurve:[{x:0,y:0},{x:.25,y:.06},{x:.5,y:.32},{x:.75,y:.72},{x:1,y:1}],taperStart:.025,taperEnd:.09,textureStrength:0,velocityTaper:false}),
 preset('color-solid','Solid Paint','Paint',{brushKind:'coloring-solid',brushTip:'color-solid',coloringEngine:1,colorNib:'chisel',colorNibFollow:false,tipAngle:-25,size:45,opacity:1,flow:1,hardness:1,pressureFlow:false,pressureWidth:true,minSize:.08,textureStrength:0,stabilization:.08,smoothness:18},'coloring'),
 preset('color-soft','Soft Paint','Paint',{brushKind:'coloring-soft',brushTip:'color-soft',coloringEngine:1,colorNib:'filbert',colorNibFollow:false,tipAngle:-20,size:65,opacity:1,flow:.8,hardness:.4,pressureFlow:true,pressureWidth:true,minSize:.15,textureStrength:0,stabilization:.08,smoothness:18},'coloring'),
 preset('color-air','Airbrush','Paint',{brushKind:'coloring-air',brushTip:'color-air',coloringEngine:1,colorNib:'oval',colorNibFollow:false,tipAngle:-15,size:90,opacity:1,flow:.55,hardness:0,pressureFlow:true,pressureWidth:true,minSize:.25,textureStrength:0,stabilization:.06,smoothness:18},'coloring'),
 preset('color-texture','Textured Paint','Paint',{brushKind:'coloring-texture',brushTip:'color-texture',coloringEngine:1,coloringAppearanceVersion:3,colorNib:'bristle',colorNibFollow:true,tipAngle:0,size:60,opacity:1,flow:.95,hardness:.85,pressureFlow:false,pressureWidth:true,minSize:.1,textureStrength:.7,stabilization:.08,smoothness:18},'coloring'),
 // v0.5.238: Silk Blend, a brand-new blending brush (replaces the removed Mix brush).
 preset('silk-blend','Silk Blend','Paint',{brushKind:'silk-blend',bbEnabled:true,bbRenderStyle:'silk',size:60,opacity:1,pressure:true,pressureWidth:true,pressureOpacity:false,minSize:.25,tipSpacing:.08,stabilization:.12,smoothness:20,textureStrength:0,silkMode:'soft',silkStrength:.55,silkPickup:.7,silkWetness:.35,silkTexture:0},'blend'),
 preset('blend-mix','Mix','Paint',{brushKind:'coloring-blender',brushTip:'color-blender',coloringEngine:1,coloringAppearanceVersion:3,smudgeVersion:3,colorNib:'bristle',colorNibFollow:true,bbEnabled:true,bbRenderStyle:'auto',size:85,opacity:1,flow:.8,hardness:.45,tipSpacing:.08,textureStrength:.22,stabilization:.08,smoothness:18},'blend'),
 preset('color-blender','Blender','Paint',{brushKind:'coloring-blender',brushTip:'color-blender',coloringEngine:1,coloringAppearanceVersion:3,smudgeVersion:3,blendPreserveAlpha:true,colorNib:'round',colorNibFollow:true,tipAngle:0,size:60,opacity:.75,flow:.75,hardness:.25,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:0,mixColors:false,mixAmount:.44,pickupLen:.9,holdLen:.5,smearStreak:0,useSelectedColour:0,stabilization:.08,smoothness:18},'coloring'),
 preset('smudge-bristle','Smudge Bristle','Paint',{brushKind:'coloring-blender',brushTip:'color-blender',coloringEngine:1,coloringAppearanceVersion:3,smudgeVersion:2,blendPreserveAlpha:false,colorNib:'bristle',colorNibFollow:true,tipAngle:0,size:60,opacity:1,flow:.85,hardness:.8,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:.55,mixColors:false,mixAmount:.75,pickupLen:.9,holdLen:3.5,smearStreak:.5,useSelectedColour:0,stabilization:.08,smoothness:18},'coloring'),
 preset('blender-soft','Blender Soft','Paint',{brushKind:'coloring-blender',brushTip:'color-blender',coloringEngine:1,coloringAppearanceVersion:3,smudgeVersion:2,blendPreserveAlpha:false,colorNib:'round',colorNibFollow:true,tipAngle:0,size:65,opacity:1,flow:.8,hardness:.2,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:.15,mixColors:false,mixAmount:.85,pickupLen:.9,holdLen:4.5,smearStreak:.15,useSelectedColour:0,stabilization:.08,smoothness:18},'coloring'),
 preset('wet-mix','Wet Mix','Paint',{brushKind:'coloring-blender',brushTip:'color-blender',coloringEngine:1,coloringAppearanceVersion:3,smudgeVersion:2,blendPreserveAlpha:false,colorNib:'bristle',colorNibFollow:true,tipAngle:0,size:60,opacity:1,flow:.85,hardness:.8,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:.55,mixColors:false,mixAmount:.75,pickupLen:.9,holdLen:3.5,smearStreak:.5,useSelectedColour:.25,stabilization:.08,smoothness:18},'coloring'),
 preset('soft-paint','Soft Paint','Paint',{brushKind:'paint',brushTip:'soft-round',tipAngle:0,tipSpacing:.06,size:65,opacity:1,flow:.18,hardness:0,textureStrength:0,pressureFlow:true,pressureWidth:false,pressureOpacity:false,stabilization:.08,smoothness:18},'paint'),
 preset('marker','Soft Marker','Paint',{brushTip:'felt',tipAngle:-35,tipSpacing:.06,flow:.75,hardness:.85,pressureFlow:true,size:28,opacity:.45,textureStrength:0,pressureOpacity:true},'media'),
 preset('flat','Flat Brush','Paint',{brushTip:'flat-bristle',tipAngle:-30,tipSpacing:.05,flow:.7,hardness:.8,pressureFlow:true,minSize:.25,size:22,opacity:.95,textureStrength:0,response:.8},'paint'),
 ...oilPresets.map(impastoPreset),
 preset(flatBristleOilId,'Flat Bristle Oil','Paint',{
  brushTip:'flat-bristle',impastoVersion:23,oilTip:'bristle',oilDepth:.86,oilLight:-135,
  oilBristles:.78,oilSoftness:.19,oilPickup:.35,oilJitter:.035,oilCanvas:false,
  oilPressureLoad:true,oilMinLoad:0,oilMaxLoad:1,tsEnabled:true,tsFollow:true,tsScaleX:1,tsScaleY:.56,
  size:64,opacity:1,flow:1,hardness:1,textureStrength:0,tipSpacing:.075,minSize:.14,
  stabilization:.10,smoothness:18,
 },'paint'),
 preset('paint','Simple Paint Brush','Paint',{brushTip:'bristle',tipAngle:0,tipSpacing:.05,flow:.6,hardness:.7,pressureFlow:true,minSize:.2,size:20,opacity:.9,textureStrength:.18},'paint'),
 preset('dry','Dry Brush (old)','Paint',{brushTip:'chalk',tipAngle:-12,tipSpacing:.08,flow:.5,hardness:.8,pressureFlow:true,minSize:.2,brushKind:'dry-round',size:38,opacity:.88,textureStrength:.98},'media'),
 preset('dry-ink-bristle','Dry Ink Brush','Paint',{brushKind:'dry-bristle',brushTip:'chalk',dryBristleVersion:3,dryMaterial:'ink',taperEnd:.12,size:90,color:'#000000',opacity:1,flow:1,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:0,tipAngle:0,stabilization:.08,smoothness:18,dryLoad:.97,dryDepletion:15,drySpeedDry:2.6,dryLag:.55,dryClumps:16,dryClumpAmp:.30,dryFray:.09,dryHair:.35,dryFlecks:1.8,dryLift:.8,dryTooth:.9,dryToothScale:2.2,dryBlur:.7,dryWash:.15},'media'),
 preset('dry-paint','Dry Paint Brush','Paint',{brushKind:'dry-bristle',brushTip:'chalk',dryBristleVersion:3,dryMaterial:'paint',taperEnd:.15,size:70,opacity:1,flow:1,pressureFlow:false,pressureWidth:true,minSize:.2,textureStrength:0,tipAngle:0,stabilization:.08,smoothness:18,dryLoad:.85,dryDepletion:6,drySpeedDry:2,dryLag:.45,dryClumps:10,dryClumpAmp:.22,dryFray:.14,dryHair:.20,dryFlecks:1,dryLift:1,dryTooth:.6,dryToothScale:3,dryBlur:.5,dryWash:.25},'paint'),
 preset('water-smooth','Smooth Watercolor','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-smooth',watercolorShape:'round',watercolorMode:'even',size:85,opacity:.85,flow:.65,pressureFlow:true,pressureWidth:true,minSize:.08,textureStrength:.2,stabilization:.1,smoothness:18,pigmentAmount:.76,waterAmount:.38,edgeSoftness:.18,dryness:.03,pigmentBuildup:.4},'watercolor'),
 preset('water-rough','Rough Watercolor','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-rough',watercolorShape:'round',watercolorMode:'even',size:85,opacity:.82,flow:.65,pressureFlow:true,pressureWidth:true,minSize:.08,textureStrength:.4,stabilization:.1,smoothness:18,pigmentAmount:.76,waterAmount:.23,edgeSoftness:.12,dryness:.72,pigmentBuildup:.45},'watercolor'),
 preset('water-wet','Soft Wet Watercolor','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-wet',watercolorShape:'mop',watercolorMode:'wet',size:85,opacity:.8,flow:.7,pressureFlow:true,pressureWidth:true,minSize:.1,textureStrength:.18,stabilization:.1,smoothness:18,pigmentAmount:.78,waterAmount:.85,edgeSoftness:.75,dryness:0,pigmentBuildup:.4,wetDiffusion:.75,edgeBleeding:.7,mixColors:true,mixAmount:.6},'watercolor'),
 preset('water-flat','Flat Watercolor','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-flat',watercolorShape:'angular',watercolorMode:'even',size:85,opacity:.88,flow:.75,pressureFlow:true,pressureWidth:true,minSize:.1,textureStrength:.23,stabilization:.1,smoothness:18,pigmentAmount:.84,waterAmount:.28,edgeSoftness:.12,dryness:.08,pigmentBuildup:.5,tipAngle:0},'watercolor'),
 preset('water-gradient','Gradient Watercolor','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-gradient',watercolorShape:'angular',watercolorMode:'even',size:85,opacity:.88,flow:.75,pressureFlow:true,pressureWidth:true,minSize:.1,textureStrength:.23,stabilization:.1,smoothness:18,pigmentAmount:.92,waterAmount:.4,edgeSoftness:.17,dryness:.08,pigmentBuildup:.4,pigmentDepletion:.9,pigmentReload:false,tipAngle:0},'watercolor'),
 preset('water-edge','Watercolor Edge','Paint',{brushKind:'watercolor-new',watercolorAppearanceVersion:1,brushTip:'water-wet',watercolorShape:'mop',watercolorMode:'wet',size:85,opacity:.8,flow:.7,pressureFlow:true,pressureWidth:true,minSize:.1,textureStrength:.18,stabilization:.1,smoothness:18,pigmentAmount:.78,waterAmount:.85,edgeSoftness:.75,dryness:0,pigmentBuildup:.4,wetDiffusion:.75,edgeBleeding:.7,mixColors:true,mixAmount:.6,edgeDarkness:1},'watercolor'),
 preset('eraser-hard','Hard Eraser','Eraser',{size:24,opacity:1,textureStrength:0,smoothness:0}),
 preset('eraser-soft','Soft Eraser','Eraser',{size:45,opacity:.6,textureStrength:0,smoothness:0}),
 ...naturePresets.map(([id,name,color])=>preset('nature-'+id,name,natureCategory,{color,size:id.startsWith('cloud')?96:58,nature:natureSettings(id),brushTip:'round',pressureOpacity:false,taperStart:0,taperEnd:0})),
 preset('real-oil','Real Oil','Paint',{brushTip:'flat-bristle',size:67,opacity:1,pressureWidth:true,stabilization:0,smoothness:0,textureStrength:0},'media'),
];
const watercolorSettings=(s:Partial<BrushSettings>|undefined)=>s?.brushKind==='watercolor'||typeof s?.brushTip==='string'&&isWatercolorTip(s.brushTip)||s?.watercolorStyle!==undefined;
/** Retired preset identities stay retired even if their cached settings changed. */
const retiredWatercolorPreset=(p:Partial<BrushPreset>|undefined)=>!!p&&(typeof p.id==='string'&&/^watercolor(?:-|$)/.test(p.id)||watercolorSettings(p.settings)||watercolorSettings(p.defaults));
const retiredOilPreset=(p:Partial<BrushPreset>|undefined)=>!!p&&(p.category===oilCategory||
 (typeof p.id==='string'&&p.id.startsWith('oil-'))||!!p.settings?.impastoVersion||!!p.defaults?.impastoVersion);
export function newBrushLibrary():BrushLibrary{return {brushId:'hb',eraserId:'eraser-hard',mode:'paint',presets:stockPresets.filter(p=>!retiredOilPreset(p)).map(p=>({...p,defaults:{...p.defaults},settings:{...p.settings}}))};}
export function sanitizeBrush(value:unknown,fallback:BrushSettings):BrushSettings{
 if(!value||typeof value!=='object')return {...fallback};const p=value as Partial<BrushSettings>,result={...fallback};
 for(const [key,min,max] of [['inkEdgeSharpness',0,1],['inkProfileLength',24,1000],['edgeDarkness',0,1],['inkImageAmount',0,1],['inkImageScale',.25,8],['inkTipRoundness',.1,1],['inkTipAngle',-180,180],['inkGrainScale',.25,8],['inkFlowAmount',0,1],['inkFlowLength',24,1000],['size',.1,500],['opacity',0,1],['stabilization',0,1],['smoothness',0,100],['response',.2,3],['taperStart',0,1],['taperEnd',0,1],['minSize',0,1],['maxSize',0,1],['minOpacity',0,1],['maxOpacity',0,1],['textureStrength',0,1],['tolerance',0,255],['tipAngle',-180,180],['tipSpacing',.02,.5],['flow',0,1],['hardness',0,1],['mixAmount',0,1],['mixPickupLen',.2,4],['mixHoldLen',.5,12],['mixStreak',0,1],['mixPaintLoad',0,1],['pigmentPooling',0,1],['pigmentAmount',0,1],['waterAmount',0,1],['edgeSoftness',0,1],['dryness',0,1],['pigmentBuildup',0,1],['pigmentDepletion',0,1],['wetDiffusion',0,1],['edgeBleeding',0,1]] as const){const n=p[key];if(typeof n==='number'&&Number.isFinite(n))(result[key] as number)=Math.max(min,Math.min(max,n));}
 if(p.inkProfileVersion===1&&validCurve(p.inkProfile,false))result.inkProfileVersion=1;else if(p.inkProfileVersion===undefined)delete result.inkProfileVersion;
 if(validCurve(p.inkProfile,false))result.inkProfile=p.inkProfile.map(n=>({...n}));
 if(p.inkImage===undefined)delete result.inkImage;else if(validImportedGrain(p.inkImage))result.inkImage={...p.inkImage};
 if(typeof p.inkImageInvert==='boolean')result.inkImageInvert=p.inkImageInvert;
 if(isInkAntialiasing(p.inkAntialiasing))result.inkAntialiasing=p.inkAntialiasing;
 if(p.inkTipVersion===1)result.inkTipVersion=1;
 if(p.inkTipShape==='round'||p.inkTipShape==='oval')result.inkTipShape=p.inkTipShape;
 if(typeof p.inkTipFollow==='boolean')result.inkTipFollow=p.inkTipFollow;
 // Retired watercolor settings cannot re-enable a removed tip on a stock brush.
 delete result.watercolorStyle;delete result.pigmentPooling;
 if(isPaintTip(p.brushTip)&&!isWatercolorTip(p.brushTip))result.brushTip=p.brushTip;
 for(const key of ['pressure','pressureWidth','pressureOpacity','pressureFlow','velocityTaper','mixColors','pigmentReload'] as const)if(typeof p[key]==='boolean')result[key]=p[key];
 if(isColoringTip(result.brushTip)){result.coloringEngine=1;if(result.brushTip==='color-texture'||result.brushTip==='color-blender')result.coloringAppearanceVersion=3;else delete result.coloringAppearanceVersion;result.colorNib=isColorNib(p.colorNib)&&coloringNibs(result.brushTip).includes(p.colorNib)?p.colorNib:result.colorNib&&coloringNibs(result.brushTip).includes(result.colorNib)?result.colorNib:defaultColorNib(result.brushTip);if(typeof p.colorNibFollow==='boolean')result.colorNibFollow=p.colorNibFollow;}else{delete result.blendPreserveAlpha;delete result.coloringAppearanceVersion;delete result.coloringEngine;delete result.colorNib;delete result.colorNibFollow;delete result.colorSeed;}
 if(result.brushTip==='color-blender'){if(typeof p.blendPreserveAlpha==='boolean')result.blendPreserveAlpha=p.blendPreserveAlpha;}else delete result.blendPreserveAlpha;
 if(result.brushTip==='color-blender'&&(fallback.smudgeVersion===2||fallback.smudgeVersion===3))Object.assign(result,smudgeMetadata({...result,...p,smudgeVersion:fallback.smudgeVersion,brushTip:'color-blender'}));else{delete result.smudgeVersion;for(const [key]of smudgeLimits)if(key!=='mixAmount')delete result[key];}
 if(p.watercolorAppearanceVersion===1)result.watercolorAppearanceVersion=1;
 if(['round','filbert','angular','liner','mop'].includes(p.watercolorShape??''))result.watercolorShape=p.watercolorShape;
 if(['wet','glaze','even'].includes(p.watercolorMode??''))result.watercolorMode=p.watercolorMode;
 if(typeof p.color==='string'&&/^#[\da-f]{6}$/i.test(p.color))result.color=p.color;
 if(typeof p.brushKind==='string'&&[...stockPresets,legacyAirbrushPreset].some(s=>s.id===p.brushKind||s.settings.brushKind===p.brushKind))result.brushKind=p.brushKind;
 if(fallback.dryBristleVersion===1||fallback.dryBristleVersion===2||fallback.dryBristleVersion===3){result.dryBristleVersion=fallback.dryBristleVersion;if(fallback.dryBristleVersion===2||fallback.dryBristleVersion===3)result.dryMaterial=p.dryMaterial==='ink'||p.dryMaterial==='paint'?p.dryMaterial:fallback.dryMaterial;else delete result.dryMaterial;for(const [key,min,max]of dryControlLimits){const v=p[key];if(typeof v==='number'&&Number.isFinite(v))(result[key] as number)=Math.max(min,Math.min(max,v));}if(Number.isInteger(p.dryBristleSeed)&&p.dryBristleSeed!>=0&&p.dryBristleSeed!<=4294967295)result.dryBristleSeed=p.dryBristleSeed;}else{delete result.dryMaterial;delete result.dryBristleVersion;delete result.dryBristleSeed;for(const [key]of dryControlLimits)delete result[key];}
 const c=p.pressureCurve;if(validCurve(c))result.pressureCurve=c.map(n=>({...n}));
 if((result.minSize??0)>(result.maxSize??1))result.minSize=result.maxSize;if((result.minOpacity??0)>(result.maxOpacity??1))result.minOpacity=result.maxOpacity;
 sanitizeBrushBlend(p,result,fallback);
 sanitizeSilk(p,result,fallback);
 sanitizeBrushShape(p,result,fallback);
 if((fallback.impastoVersion??0)>=23){
  Object.assign(result,impastoMetadata({...fallback,...p,impastoVersion:fallback.impastoVersion,oilTip:fallback.oilTip} as ImpastoControls));
  result.brushKind=fallback.brushKind;
  result.brushTip=fallback.brushTip;
 }
 const natureTip=natureTipFromKind(result.brushKind);
 if(natureTip)result.nature=natureSettings(natureTip,p.nature??fallback.nature);
 if(canMixTips(result.brushTip)&&!result.dryBristleVersion){for(const key of ['mixTipA','mixTipB']as const)if(isMixTip(p[key]))result[key]=p[key];if(typeof p.mixBlend==='number'&&Number.isFinite(p.mixBlend))result.mixBlend=Math.max(0,Math.min(1,p.mixBlend));}else{delete result.mixTipA;delete result.mixTipB;delete result.mixBlend;}
 return result;
}
export function restoreBrushLibrary(value:unknown):BrushLibrary{
 const fresh=newBrushLibrary();if(!value||typeof value!=='object')return fresh;const old=value as BrushLibrary;
 const savedPresets=Array.isArray(old.presets)?old.presets:[];
 const archived=new Map<string,BrushPreset>();
 for(const preset of [...(Array.isArray(old.archivedOilPresets)?old.archivedOilPresets:[]),...savedPresets]){
  if(retiredOilPreset(preset)&&typeof preset.id==='string')archived.set(preset.id,preset);
 }
 if(archived.size)fresh.archivedOilPresets=[...archived.values()];
 if(Array.isArray(old.presets)){
  fresh.presets=fresh.presets.map(stock=>{const saved=old.presets.find(p=>p?.id===stock.id);if(!saved)return stock;const settings=sanitizeBrush(saved.settings,stock.defaults);
   if(['studio-ink','contour-flow'].includes(stock.id)&&saved.defaults?.inkFlowAmount===undefined){
    if(saved.settings?.pressureWidth===saved.defaults?.pressureWidth)settings.pressureWidth=false;
    if(saved.settings?.velocityTaper===saved.defaults?.velocityTaper)settings.velocityTaper=false;
   }
   if(stock.defaults.dryBristleVersion===3&&saved.defaults?.dryBristleVersion===1&&saved.settings.opacity===saved.defaults.opacity)settings.opacity=stock.defaults.opacity;
   if(stock.id==='color-blender'&&saved.settings?.smudgeVersion!==3){
    // Old Blender STROKES keep their old unversioned renderer. Only the brush
    // selected for the NEXT stroke is moved to the gentle local Blender.
    settings.smudgeVersion=3;settings.colorNib='round';settings.blendPreserveAlpha=true;
    settings.mixAmount=.44;settings.holdLen=.5;settings.smearStreak=0;settings.useSelectedColour=0;
    if(saved.settings?.opacity===saved.defaults?.opacity)settings.opacity=stock.defaults.opacity;
    if(saved.settings?.flow===saved.defaults?.flow)settings.flow=stock.defaults.flow;
   }
   if(stock.defaults.coloringAppearanceVersion===3&&saved.defaults?.coloringAppearanceVersion!==3)for(const key of ['flow','pressureFlow','hardness','textureStrength','colorNib','colorNibFollow'] as const)if(saved.settings?.[key]===saved.defaults?.[key])(settings[key] as unknown)=stock.defaults[key];
   // Upgrade the default Dry Brush for new strokes only. Saved strokes retain
   // the old 'dry' rasterizer and will not change when their project is reopened.
   if(stock.id==='dry'&&['dry','dry-grain'].includes(settings.brushKind??''))settings.brushKind='dry-round';
   // Brush presets saved before Patch 5 keep customized sizes/opacity, but
   // receive the new drawing media engine when the original stock preset is selected.
   const graphite:{[key:string]:string}={hb:'graphite-hb','2b':'graphite-2b',mechanical:'graphite-mechanical',blue:'graphite-blue'};
   if(graphite[stock.id]&&settings.brushKind===stock.id)settings.brushKind=graphite[stock.id];
   return {...stock,settings};});
  for(const custom of old.presets)if(custom?.custom&&!retiredWatercolorPreset(custom)&&!retiredOilPreset(custom)&&typeof custom.id==='string'&&!fresh.presets.some(p=>p.id===custom.id)&&typeof custom.name==='string'&&['Pencil','Ink','Paint','Eraser',natureCategory,importedCategory].includes(custom.category)){let fallback=[...stockPresets,legacyAirbrushPreset].find(p=>p.settings.brushKind===custom.settings?.brushKind)?.settings??common;if(['studio-ink','contour-flow'].includes(custom.settings?.brushKind??'')&&custom.settings?.inkFlowAmount===undefined)fallback={...fallback,inkFlowAmount:undefined,inkFlowLength:undefined};if(custom.settings?.smudgeVersion===2&&custom.settings?.brushTip==='color-blender')fallback=stockPresets.find(p=>p.id==='smudge-bristle')!.settings;if((custom.settings?.dryBristleVersion===1||custom.settings?.dryBristleVersion===2)&&fallback.dryBristleVersion===3)fallback={...fallback,dryBristleVersion:custom.settings.dryBristleVersion,dryMaterial:custom.settings.dryBristleVersion===1?undefined:custom.settings.dryMaterial};fresh.presets.push({...custom,name:custom.name.slice(0,custom.category===importedCategory?512:60),defaults:{...sanitizeBrush(custom.defaults,fallback),brushTip:isPaintTip(custom.defaults?.brushTip)?custom.defaults.brushTip:'round'},settings:{...sanitizeBrush(custom.settings,fallback),brushTip:isPaintTip(custom.settings?.brushTip)?custom.settings.brushTip:'round'}});}
 }
 if(old.brushId==='airbrush'){fresh.brushId='color-air';const saved=old.presets?.find(p=>p.id==='airbrush'),target=fresh.presets.find(p=>p.id==='color-air')!;if(saved){const migrated=sanitizeBrush(saved.settings,legacyAirbrushPreset.defaults);target.settings={...target.settings,size:migrated.size,color:migrated.color};}}
 else if(archived.has(old.brushId)||stockPresets.some(p=>p.id===old.brushId&&retiredOilPreset(p)))fresh.brushId='soft-paint';
 else if(fresh.presets.some(p=>p.id===old.brushId&&p.category!=='Eraser'))fresh.brushId=old.brushId;
 else if(typeof old.brushId==='string'&&/^watercolor(?:-|$)/.test(old.brushId)||Array.isArray(old.presets)&&old.presets.some(p=>p?.id===old.brushId&&retiredWatercolorPreset(p)))fresh.brushId='soft-paint';
 // Mix mode was removed from the brush UI. Always open saved brush libraries
 // in Paint mode while retaining their preset data for compatibility.
 if(isRetiredBlendPresetId(fresh.brushId)){
  fresh.brushId=fresh.brushId==='wet-mix'?'water-wet':fresh.brushId==='smudge-bristle'?'color-texture':'color-soft';
 }
 if(fresh.presets.some(p=>p.id===old.eraserId&&p.category==='Eraser'))fresh.eraserId=old.eraserId;

 fresh.mode='paint';
 return fresh;
}
export function activePreset(library:BrushLibrary,eraser=false){return library.presets.find(p=>p.id===(eraser?library.eraserId:library.brushId))!;}
export function updatePreset(library:BrushLibrary,id:string,settings:BrushSettings):BrushLibrary{return {...library,presets:library.presets.map(p=>p.id===id?{...p,settings:sanitizeBrush(settings,p.defaults)}:p)};}

export function brushList(library:BrushLibrary,category:BrushCategory,family?:BrushFamily){
 return library.presets.filter(p=>p.category===category&&(!family||p.family===family)&&!isRetiredBlendPresetId(p.id));
}
export const brushSupportsMix=(preset:BrushPreset)=>preset.settings.brushKind!=='real-oil'&&preset.category!=='Eraser'&&preset.category!==natureCategory&&preset.category!==importedCategory;
export function mixifiedBrushSettings(settings:BrushSettings):BrushSettings{
 return {...settings,nativeMixEnabled:true,mixColors:false,bbEnabled:true,
  bbMix:settings.bbMix??settings.mixAmount,bbPaintLoad:settings.bbPaintLoad??settings.mixPaintLoad,
  bbStretch:settings.bbStretch??Math.min(1,(settings.mixPickupLen??1)/2)};
}
export function activeInputPreset(library:BrushLibrary,eraser=false){
 const preset=activePreset(library,eraser);
 if(eraser||library.mode!=='mix'||!brushSupportsMix(preset))return preset;
 return {...preset,name:preset.name+' · Mix',settings:mixifiedBrushSettings(preset.settings)};
}


/* v0.5.241 Create Your Own Brush. Stock brushes can never be renamed or deleted. */
export const CUSTOM_NAME_MAX=24;
export const customBrushName=(name:string)=>name.replace(/\s+/g,' ').trim().slice(0,CUSTOM_NAME_MAX);
const customId=()=>'custom-'+(typeof crypto!=='undefined'&&'randomUUID' in crypto?crypto.randomUUID():Math.random().toString(36).slice(2)+Date.now().toString(36));
/** A plain round brush to start "from scratch". */
export const scratchBrushSettings=():BrushSettings=>({...stockPresets.find(p=>p.id==='paint')!.defaults,brushTip:'soft-round',hardness:.85,textureStrength:0,flow:.8,size:24,opacity:1});
/** New custom brush from the given settings (current brush or scratch). It is selected. */
export function createCustomBrush(library:BrushLibrary,name:string,source:BrushPreset,settings:BrushSettings,eraser=false):BrushLibrary{
 const clean=customBrushName(name);if(!clean)return library;
 const s=sanitizeBrush(settings,source.defaults),copy:BrushPreset={id:customId(),name:clean,category:source.category,family:source.family,pack:source.pack,custom:true,defaults:{...s},settings:{...s}};
 return {...library,[eraser?'eraserId':'brushId']:copy.id,presets:[...library.presets,copy]};
}
export function renameCustomBrush(library:BrushLibrary,id:string,name:string):BrushLibrary{
 const clean=customBrushName(name);if(!clean)return library;
 return {...library,presets:library.presets.map(p=>p.id===id&&p.custom?{...p,name:clean}:p)};
}
export function duplicateCustomBrush(library:BrushLibrary,id:string):BrushLibrary{
 const p=library.presets.find(q=>q.id===id);if(!p)return library;
 const copy:BrushPreset={...p,id:customId(),name:customBrushName(p.name+' copy'),custom:true,defaults:{...p.settings},settings:{...p.settings}};
 const eraser=p.category==='Eraser';return {...library,[eraser?'eraserId':'brushId']:copy.id,presets:[...library.presets,copy]};
}
export function deleteCustomBrush(library:BrushLibrary,id:string):BrushLibrary{
 const p=library.presets.find(q=>q.id===id);if(!p?.custom)return library;
 const presets=library.presets.filter(q=>q.id!==id),fallback=(category:BrushCategory)=>(presets.find(q=>q.category===category&&!q.custom&&q.settings.brushKind===p.settings.brushKind)??presets.find(q=>q.category===category)??presets.find(q=>q.category!=='Eraser'))!.id;
 return {...library,presets,brushId:library.brushId===id?fallback(p.category==='Eraser'?'Paint':p.category):library.brushId,eraserId:library.eraserId===id?fallback('Eraser'):library.eraserId};
}
export const customBrushes=(library:BrushLibrary)=>library.presets.filter(p=>p.custom);
export const portableCustomBrushes=(library:BrushLibrary)=>customBrushes(library).filter(p=>p.category!==importedCategory||!p.id.startsWith('import-')).slice(0,100);
/** Add custom brushes carried by a project or backup (new ids only, cleaned). */
export function mergeCustomBrushes(library:BrushLibrary,incoming:unknown):{library:BrushLibrary;added:number}{
 if(!Array.isArray(incoming))return {library,added:0};
 const fresh=incoming.filter((p:Partial<BrushPreset>)=>p&&p.custom===true&&typeof p.id==='string'&&!library.presets.some(q=>q.id===p.id)).slice(0,100);
 if(!fresh.length)return {library,added:0};
 const restored=restoreBrushLibrary({...library,presets:[...library.presets,...fresh]});
 const kept=restored.presets.filter(p=>fresh.some((f:BrushPreset)=>f.id===p.id));
 return {library:{...library,presets:[...library.presets,...kept]},added:kept.length};
}

/** Convert worker data to ordinary brush presets, so existing controls and shortcuts apply. */
export function addImportedBrushes(library:BrushLibrary,pack:string,assets:BrushImportAsset[]):BrushLibrary{
 const fallback=stockPresets.find(p=>p.id==='nature-leaves-round')!.defaults;
 const added=assets.map((asset):BrushPreset=>{
  const id='import-'+crypto.randomUUID();
  const radius=Math.max(1,asset.size);
  const clamp01=(n:number|undefined)=>n===undefined||!Number.isFinite(n)?undefined:Math.max(0,Math.min(1,n));
  const nature=natureSettings('leaves-round',{
   scatter:0,count:1,sizeJitter:0,rotation:0,spacing:.25,opacityJitter:0,density:1,
   hue:0,saturation:0,brightness:0,grain:0,scale:1,mix:false,flipX:false,flipY:false,...Object.fromEntries(Object.entries(asset.settings??{}).filter(([,value])=>value!==undefined)),
   bitmap:{version:1,tips:asset.tips,grain:asset.grain,roundnessJitter:clamp01(asset.roundnessJitter)??0,
    textureMode:asset.textureMode??'multiply',bothAxes:asset.bothAxes??true,countJitter:clamp01(asset.countJitter)??0,
    selection:asset.selection,minSize:clamp01(asset.minSize),minRoundness:clamp01(asset.minRoundness)},
  });
  const dual=asset.dual;
  const settings=sanitizeBrush({...fallback,nature,size:radius,opacity:clamp01(asset.opacity)??1,flow:clamp01(asset.flow)??1,color:'#252632',
   pressureWidth:asset.pressureWidth??true,pressureOpacity:asset.pressureOpacity??false,minSize:asset.pressureMinSize??asset.minSize,
   tsEnabled:!!(asset.angle||asset.roundness&&asset.roundness!==1||asset.flipX||asset.flipY),
   tsAngle:asset.angle,tsRoundness:asset.roundness,tsFlipX:asset.flipX,tsFlipY:asset.flipY,
   ...(dual?{dbEnabled:true,dbTip:'soft-round',dbBitmap:dual.mask,dbScale:dual.size/radius,dbSpacing:dual.spacing,dbScatter:dual.scatter,dbCount:dual.count,dbMode:dual.mode}:{})
  },fallback);
  return {id,name:asset.name.trim().slice(0,512)||'Imported brush',category:importedCategory,pack,custom:true,settings,defaults:settings};
 });
 if(!added.length)return library;
 return {...library,brushId:added[0].id,presets:[...library.presets,...added]};
}

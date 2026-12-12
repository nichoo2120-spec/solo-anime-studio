import {impastoMetadata,type ImpastoControls} from './impasto';
import {natureTipFromKind,natureSettings,type NatureControls} from './natureBrush';
import {silkStrokeMetadata,type SilkBlendControls} from './silkBlend';
import {brushBlendMetadata,type BrushBlendSettings} from './brushBlend';
import {brushShapeMetadata,type BrushShapeSettings} from './brushShape';
import {isInkAntialiasing,supportsInkTip,type InkEdgeControls} from './inkTip';
import {inkTipMetadata} from './inkTip';
import {isFlowInk,type InkFlowControls} from './inkFlow';
import {smudgeMetadata} from './smudge';
import {dryStrokeMetadata,type DryBristleControls} from './dryBrush';
import type {WatercolorControls} from './model';
import {coloringTips,isColoringTip,defaultColorNib,type ColoringControls} from './coloring';
export const paintTips=[
 ...coloringTips,
 {id:'soft-round',name:'Soft paint'},
 {id:'bristle',name:'Bristle paint'},
 {id:'flat-bristle',name:'Flat bristles'},
 {id:'chalk',name:'Chalk grain'},
 {id:'felt',name:'Chisel felt'},
 {id:'wash',name:'Watercolor edge'},
 {id:'wash-flat',name:'Watercolor flat wash'},
 {id:'wash-dagger',name:'Watercolor dagger'},
 {id:'wash-cats-tongue',name:"Watercolor cat’s tongue"},
 {id:'wash-liner',name:'Watercolor liner'},
 {id:'water-smooth',name:'Smooth watercolor'},
 {id:'water-rough',name:'Rough watercolor'},
 {id:'water-wet',name:'Soft wet watercolor'},
 {id:'water-flat',name:'Flat watercolor'},
 {id:'water-gradient',name:'Gradient watercolor'},
 {id:'round',name:'Original tip'},
] as const;
export type PaintTip=typeof paintTips[number]['id'];
export type TipMixControls={mixTipA?:PaintTip;mixTipB?:PaintTip;mixBlend?:number};
const mixTips=['soft-round','bristle','flat-bristle','chalk','felt'] as const;
export const isMixTip=(value:unknown):value is typeof mixTips[number]=>mixTips.some(t=>t===value);
export const canMixTips=(tip:PaintTip|undefined)=>tip==='round'||isMixTip(tip);
/** Explicit nib mixes only: existing presets without these fields keep their
 * original renderer. At either endpoint, use that physical tip on its own. */
export function tipMixMetadata(s:TipMixControls&{brushTip?:PaintTip;dryBristleVersion?:number}):TipMixControls&{brushTip?:PaintTip}{
 const {mixTipA:a,mixTipB:b,mixBlend:t}=s;
 if(s.dryBristleVersion||!canMixTips(s.brushTip)||!isMixTip(a)||!isMixTip(b)||typeof t!=='number'||!Number.isFinite(t))return{};
 if(a===b||t<=.01||t>=.99)return{brushTip:t>=.99?b:a,mixTipA:undefined,mixTipB:undefined,mixBlend:undefined};
 return{brushTip:a,mixTipA:a,mixTipB:b,mixBlend:t};
}
export const isNewWatercolorTip=(tip:PaintTip|undefined)=>!!tip?.startsWith('water-');
export const isWatercolorTip=(tip:PaintTip|undefined)=>tip==='wash'||!!tip?.startsWith('wash-');
/** Drawing choices exclude retired watercolor tips; saved artwork still validates. */
export const selectablePaintTips=paintTips.filter(t=>!isWatercolorTip(t.id));
export const isPaintTip=(value:unknown):value is PaintTip=>paintTips.some(t=>t.id===value);
/** Stable seed stored at contact, independent of replay or display updates. */
export function watercolorSeedFor(id:string){let h=2166136261;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);return h>>>0;}
function paintStrokeMetadata(s:InkFlowControls&WatercolorControls&ColoringControls&DryBristleControls&TipMixControls&SilkBlendControls&BrushBlendSettings&BrushShapeSettings&{brushKind?:string;brushTip?:PaintTip;tipAngle?:number;tipSpacing?:number;flow?:number;hardness?:number;textureStrength?:number;stabilization?:number;pressureFlow?:boolean;mixColors?:boolean;nativeMixEnabled?:boolean;watercolorStyle?:'paper'|'dry'|'bloom';pigmentPooling?:number}){
 const mix=tipMixMetadata(s),tip=mix.brushTip??s.brushTip,textured=!!tip&&tip!=='round',kind=s.brushKind??'';
 return {...smudgeMetadata(s),...dryStrokeMetadata(s),...brushBlendMetadata({...s,...mix}),...(isNewWatercolorTip(s.brushTip)?{edgeDarkness:Math.max(0,Math.min(1,s.edgeDarkness??0))}:{}),blendPreserveAlpha:s.brushTip==='color-blender'?s.blendPreserveAlpha:undefined,coloringAppearanceVersion:s.brushTip==='color-texture'||s.brushTip==='color-blender'?3 as const:undefined,coloringEngine:isColoringTip(s.brushTip)?1 as const:undefined,colorNib:isColoringTip(s.brushTip)?s.colorNib??defaultColorNib(s.brushTip):undefined,colorNibFollow:isColoringTip(s.brushTip)?s.colorNibFollow:undefined,colorSeed:isColoringTip(s.brushTip)?s.colorSeed:undefined,watercolorAppearanceVersion:isNewWatercolorTip(s.brushTip)?s.watercolorAppearanceVersion:undefined,watercolorShape:isNewWatercolorTip(s.brushTip)?s.watercolorShape:undefined,watercolorMode:isNewWatercolorTip(s.brushTip)?s.watercolorMode:undefined,mixVersion:s.mixColors||s.watercolorMode==='wet'?2 as const:undefined,watercolorEngine:isNewWatercolorTip(s.brushTip)?1 as const:undefined,pigmentAmount:s.pigmentAmount,waterAmount:s.waterAmount,edgeSoftness:s.edgeSoftness,dryness:s.dryness,pigmentBuildup:s.pigmentBuildup,pigmentDepletion:s.pigmentDepletion,pigmentReload:s.pigmentReload,wetDiffusion:s.wetDiffusion,edgeBleeding:s.edgeBleeding,watercolorMaterialVersion:isWatercolorTip(s.brushTip)?2 as const:undefined,watercolorStyle:s.watercolorStyle,pigmentPooling:s.pigmentPooling,brushTip:s.brushTip,tipAngle:s.tipAngle,tipSpacing:s.tipSpacing,flow:s.flow,hardness:s.hardness,pressureFlow:s.pressureFlow,paintTipVersion:textured?2 as const:undefined,watercolorVersion:isWatercolorTip(s.brushTip)?3 as const:undefined,
  ...mix,...inkTipMetadata(s),...(supportsInkTip(kind)&&s.inkProfileVersion===1?{inkProfileVersion:1 as const,inkProfile:s.inkProfile?.map(p=>({...p})),inkProfileLength:s.inkProfileLength??180}:{}),...(isFlowInk(kind)&&s.inkFlowAmount!==undefined?{inkFlowVersion:1 as const,inkFlowAmount:s.inkFlowAmount,inkFlowLength:s.inkFlowLength??160}:{}),liveRefinementVersion:s.inkProfileVersion===1||s.inkTipVersion===1||textured||['studio-ink','contour-flow','g-pen','mapping','brush-pen','marker','paint','dry-round','dry-grain','watercolor','airbrush','flat','eraser-soft'].includes(kind)?3 as const:2 as const,
  flatNibVersion:kind==='flat'&&!textured?1 as const:undefined,
  paintNibVersion:textured||['paint','marker','eraser-soft','dry-round','dry-grain','watercolor'].includes(kind)?1 as const:undefined,
  engineVersion:kind==='dry-round'||kind.startsWith('graphite-')?9 as const:['dry-grain','watercolor','airbrush'].includes(kind)?8 as const:10 as const};
}


/** Ink Paint capture and preview opt in to the versioned edge renderer. */
export function brushStrokeMetadata(s:ImpastoControls&NatureControls&InkFlowControls&WatercolorControls&ColoringControls&DryBristleControls&TipMixControls&SilkBlendControls&BrushBlendSettings&BrushShapeSettings&{brushKind?:string;brushTip?:PaintTip;tipAngle?:number;tipSpacing?:number;flow?:number;hardness?:number;textureStrength?:number;stabilization?:number;pressureFlow?:boolean;mixColors?:boolean;nativeMixEnabled?:boolean;watercolorStyle?:'paper'|'dry'|'bloom';pigmentPooling?:number},inkPaint=false):Partial<ReturnType<typeof paintStrokeMetadata>>&SilkBlendControls&InkEdgeControls&NatureControls&ImpastoControls&{pressureOpacity?:false;realOilVersion?:1}{
 if(inkPaint&&s.brushKind==='real-oil')return {realOilVersion:1};
 const silk=silkStrokeMetadata(s);
 if(silk.silkBlendVersion){
  s={...s,bbEnabled:true,bbMode:silk.silkMode,bbStrength:silk.silkStrength,bbPickup:silk.silkPickup,
   bbWetness:silk.silkWetness,bbTextureKeep:silk.silkTexture,bbRenderStyle:'silk'};
 }
 const natureTip=natureTipFromKind(s.brushKind);
 if(natureTip)return {
  ...brushBlendMetadata(s),stampVersion:1,stampTip:'soft-round',...brushShapeMetadata(s),
  engineVersion:10,liveRefinementVersion:3,natureVersion:1,nature:natureSettings(natureTip,s.nature),
  flow:s.flow,pressureFlow:s.pressureFlow,
 };
 if(inkPaint&&!s.nativeMixEnabled&&supportsInkTip(s.brushKind)){
  // Isolate Ink Paint from stamp, watercolor and pigment transport routing.
  return {
   ...brushBlendMetadata(s),...inkTipMetadata(s),engineVersion:10,liveRefinementVersion:s.brushKind==='technical'&&!s.inkTipVersion&&!s.inkProfileVersion?2:3,
   ...(s.inkProfileVersion===1?{inkProfileVersion:1 as const,inkProfile:s.inkProfile?.map(p=>({...p})),inkProfileLength:s.inkProfileLength??180}:{}),
   ...(isFlowInk(s.brushKind)&&s.inkFlowAmount!==undefined?{inkFlowVersion:1 as const,inkFlowAmount:s.inkFlowAmount,inkFlowLength:s.inkFlowLength??160}:{}),
   pressureOpacity:false,
   inkEdgeVersion:1,inkEdgeSharpness:s.inkEdgeSharpness??1,
   inkAntialiasing:isInkAntialiasing(s.inkAntialiasing)?s.inkAntialiasing:'low',
  };
 }
 // v0.5.241 Tip shape / Dual Brush: the stamp engine draws this stroke, so it
 // carries only the stamp fields (plus Blend), never another engine's routing.
 const shape=brushShapeMetadata(s);
 if(shape.stampVersion===1)return {...impastoMetadata(s),...brushBlendMetadata(s),...shape,tipSpacing:s.tipSpacing,flow:s.flow,pressureFlow:s.pressureFlow} as unknown as ReturnType<typeof paintStrokeMetadata>;
 return paintStrokeMetadata(s);
}

export const oilCategory='Oil / Impasto' as const;
export type ImpastoControls={
 impastoVersion?:1|2|3|4|5|6|7|8|9|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27;
 oilJitter?:number;
 oilDepth?:number;
 oilGloss?:number;
 oilSpecular?:number;
 oilLight?:number;
 oilBristles?:number;
 oilSoftness?:number;
 oilPickup?:number;
 oilPressureLoad?:boolean;
 oilMinLoad?:number;
 oilMaxLoad?:number;
 oilCanvas?:boolean;
 oilTip?:'sketch'|'filbert'|'bristle'|'flat'|'highlight';
};
export function oilUsesPressureLoad(s:ImpastoControls&{pressure?:boolean}){
 return (s.impastoVersion??0)>=5&&s.pressure===true&&s.oilPressureLoad!==false;
}
export function oilPaintLoad(s:ImpastoControls,pressure:number){
 const response=(s.impastoVersion??0)>=21?(pressure-.35)/.31:(s.impastoVersion??0)>=11?(pressure-.43)/.27:(s.impastoVersion??0)>=7?(pressure-.42)/.58:(pressure-.50)/.41;
 const t=Math.max(0,Math.min(1,response));
 const min=s.oilMinLoad??0,max=s.oilMaxLoad??1;
 if((s.impastoVersion??0)>=27){
  const loaded=t*t*(3-2*t);
  // Leave a small trace of fresh pigment before the full paint-load curve.
  // The rest of the brush still picks up paint at light pressure.
  const light=Math.max(0,Math.min(1,pressure/.28));
  const trace=.22*light*(2-light);
  return min+(max-min)*(trace+(1-trace)*loaded);
 }
 return min+(max-min)*t*t*(3-2*t);
}
export function oilWidthPressure(s:ImpastoControls,pressure:number){
 if((s.impastoVersion??0)>=7)return .64*pressure+.36*Math.sqrt(pressure);
 if((s.impastoVersion??0)>=3)return pressure*(.8+.2*pressure);
 return s.impastoVersion===2?pressure*pressure*(3-2*pressure):pressure;
}
export function oilBristleSpread(size:number,distance:number,pressure:number){
 const travel=Math.min(1,distance/Math.max(1,size*.85));
 const spread=.36-.27*pressure;
 return 1+spread*travel*travel*(3-2*travel);
}
export function oilFlatSpread(pressure:number){
 return 1+.23*pressure*pressure*(3-2*pressure);
}
export function oilFlatLength(pressure:number){
 return 1-.16*pressure;
}
export const oilTips=['sketch','filbert','bristle','flat','highlight'] as const;
export function impastoMetadata(s:ImpastoControls):ImpastoControls{
 if((s.impastoVersion!==1&&s.impastoVersion!==2&&s.impastoVersion!==3&&s.impastoVersion!==4&&s.impastoVersion!==5&&s.impastoVersion!==6&&s.impastoVersion!==7&&s.impastoVersion!==8&&s.impastoVersion!==9&&s.impastoVersion!==10&&s.impastoVersion!==11&&s.impastoVersion!==12&&s.impastoVersion!==13&&s.impastoVersion!==14&&s.impastoVersion!==15&&s.impastoVersion!==16&&s.impastoVersion!==17&&s.impastoVersion!==18&&s.impastoVersion!==19&&s.impastoVersion!==20&&s.impastoVersion!==21&&s.impastoVersion!==22&&s.impastoVersion!==23&&s.impastoVersion!==24&&s.impastoVersion!==25&&s.impastoVersion!==26&&s.impastoVersion!==27)||!s.oilTip||!oilTips.includes(s.oilTip))return {};
 const limit=(n:number|undefined,fallback:number,min=0,max=1)=>Number.isFinite(n)?Math.min(max,Math.max(min,n!)):fallback;
 const minLoad=limit(s.oilMinLoad,0),maxLoad=limit(s.oilMaxLoad,1,minLoad);
 return {...((s.impastoVersion??0)>=5?{oilPressureLoad:s.oilPressureLoad!==false,oilMinLoad:minLoad,oilMaxLoad:maxLoad}:{}),impastoVersion:s.impastoVersion,...(s.impastoVersion>=2?{oilJitter:limit(s.oilJitter,.065)}:{}),oilTip:s.oilTip,...(s.impastoVersion>=24?{oilGloss:limit(s.oilGloss,.55),oilSpecular:limit(s.oilSpecular,.48)}:{}),oilDepth:limit(s.oilDepth,.65),oilLight:limit(s.oilLight,-135,-180,180),
  oilBristles:limit(s.oilBristles,.75),oilSoftness:limit(s.oilSoftness,.2),oilPickup:limit(s.oilPickup,.08),oilCanvas:!!s.oilCanvas};
}

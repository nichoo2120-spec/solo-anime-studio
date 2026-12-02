import {expect, test} from '@playwright/test';

test('a light oil pass relocates existing relief and pigment without laying fresh color', async ({page}) => {
 await page.goto('/');
 const result = await page.evaluate(async () => {
  const load = (path: string) => import(path);
  const {newProject, activeLayer} = await load('/src/core/model.ts');
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {LayerRenderer} = await load('/src/engine/renderer.ts');
  const width=320,height=220, project=newProject('Moved paint',width,height);
  const layer=activeLayer(project);
  const draw = (canvas:HTMLCanvasElement)=>canvas.getContext('2d')!.getImageData(0,0,width,height).data;
  const thick=stockPresets.find((p:any)=>p.id==='oil-bristle');
  return stockPresets.filter((p:any)=>p.category==='Oil / Impasto').map((p:any)=>{
   const brush={...brushStrokeMetadata(p.settings,true),impastoVersion:15,kind:'stroke',tool:'brush',
    size:86,response:1,pressure:true,pressureWidth:true,opacity:1};
   const ridge={...brush,...brushStrokeMetadata(thick.settings,true),impastoVersion:14,id:'ridge',color:'#83b628',
    points:[{x:90,y:45,p:1},{x:90,y:175,p:1}]};
   const pull={...brush,id:'pull',color:'#2545dd',size:108,
    points:[{x:92,y:105,p:.36},{x:122,y:105,p:.36},{x:160,y:106,p:.36},{x:194,y:110,p:.36}]};
   const renderer=new LayerRenderer(false);
   const before={...layer,operations:[ridge]};
   const after={...layer,operations:[ridge,pull]};
   const original=draw(renderer.getImpastoHeight(before,project));
   const moved=draw(renderer.getImpastoHeight(after,project));
   const lit=draw(renderer.get(after,project));
   const old=draw(renderer.getImpastoHeight({...layer,operations:[ridge,{...pull,impastoVersion:14}]},project));
   let mass=0,afterMass=0,lowered=0,newRidge=0,oldOutside=0,color=0,relief=0,maxLoss=0;
   for(let i=0;i<width*height;i++){
    const k=i*4,a=original[k]*original[k+3]/255,b=moved[k]*moved[k+3]/255;
    mass+=a;afterMass+=b;
    maxLoss=Math.max(maxLoss,a-b);
    if(a-b>3)lowered++;
    if(a===0&&b>=2){
     newRidge++;
     relief=Math.max(relief,b);
     if(old[k]>0)oldOutside++;
     if(lit[k+3]&&lit[k+1]>lit[k+2]+45)color++;
    }
   }
   return {id:p.id,version:pull.impastoVersion,mass,massError:Math.abs(afterMass-mass)/mass,lowered,newRidge,oldOutside,color,relief,maxLoss};
  });
 });
 expect(result).toHaveLength(5);
 for(const r of result){
  expect(r.lowered,JSON.stringify(r)).toBeGreaterThan(30);
  expect(r.newRidge,r.id).toBeGreaterThan(15);
  expect(r.relief,r.id).toBeGreaterThan(3);
  expect(r.oldOutside,r.id).toBe(0);
  expect(r.color,r.id).toBeGreaterThan(r.newRidge*.85);
  expect(r.massError,r.id).toBeLessThan(.015);
 }
});

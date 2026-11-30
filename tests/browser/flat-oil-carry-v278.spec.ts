import {expect, test} from '@playwright/test';

test('the two flat oil brushes pull a solid raised lip out of an existing patch', async ({page}) => {
 await page.goto('/');
 const results = await page.evaluate(async () => {
  const load = (path:string) => import(path);
  const {activeLayer,newProject} = await load('/src/core/model.ts');
  const {stockPresets} = await load('/src/core/brushes.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {LayerRenderer} = await load('/src/engine/renderer.ts');
  const width=340,height=240,p=newProject('Flat oil lip',width,height),layer=activeLayer(p);
  const oil=stockPresets.filter((preset:any)=>preset.category==='Oil / Impasto');
  const read=(canvas:HTMLCanvasElement)=>canvas.getContext('2d')!.getImageData(0,0,width,height).data;
  const reports=[];
  for(const preset of oil.filter((preset:any)=>preset.settings.impastoVersion===16)){
   const brush={...brushStrokeMetadata(preset.settings,true),kind:'stroke',tool:'brush',
    opacity:1,size:92,pressure:true,pressureWidth:true,response:1};
   const patch={...brush,id:'patch',color:'#bd8227',points:[{x:90,y:55,p:1},{x:90,y:185,p:1}]};
   const gesture={...brush,id:'drag',size:114,color:'#2554c8',points:[
    {x:92,y:123,p:.34},{x:133,y:123,p:.34},{x:167,y:127,p:.34},{x:194,y:134,p:.34},
   ]};
   const renderer=new LayerRenderer(false),before={...layer,operations:[patch]};
   const original=read(renderer.getImpastoHeight(before,p));
   const sample=(drag:any)=>{
    const result={...layer,operations:[patch,drag]};
    const relief=read(renderer.getImpastoHeight(result,p)), image=read(renderer.get(result,p));
    let oldMass=0,mass=0,peak=0,opaque=0,furthest=0,lowered=0,gold=0;
    for(let i=0;i<width*height;i++){
     const k=i*4;
     const a=original[k]*original[k+3]/255,b=relief[k]*relief[k+3]/255;
     oldMass+=a;mass+=b;
     if(a-b>3)lowered++;
     if(a||b<2)continue;
     peak=Math.max(peak,b);
     if(image[k+3]>=235){
      opaque++;
      if(image[k]>image[k+2]+65)gold++;
      furthest=Math.max(furthest,i%width);
     }
    }
    return {peak,opaque,furthest,lowered,gold,massError:Math.abs(mass-oldMass)/oldMass};
   };
   reports.push({id:preset.id,old:sample({...gesture,impastoVersion:15}),
    early:sample({...gesture,points:gesture.points.slice(0,3)}),next:sample(gesture)});
  }
  return {reports,versions:oil.map((preset:any)=>[preset.id,preset.settings.impastoVersion])};
 });
 expect(results.versions.filter(([,version]:[string,number])=>version===16).map(([id]:[string,number])=>id))
  .toEqual(['oil-bristle','oil-flat']);
 for(const {id,old,early,next} of results.reports){
  expect(next.peak,id).toBeGreaterThan(old.peak);
  expect(next.opaque,id).toBeGreaterThan(55);
  expect(next.furthest,id).toBeGreaterThan(166);
  expect(early.opaque,id).toBeGreaterThan(30);
  expect(next.furthest,id).toBeGreaterThan(early.furthest+5);
  expect(next.gold,id).toBeGreaterThan(next.opaque*.95);
  expect(next.lowered,id).toBeGreaterThan(60);
  expect(next.massError,id).toBeLessThan(.015);
 }
});

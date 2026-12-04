import {expect,test} from '@playwright/test';

for(const cpu of [false,true])test.describe(cpu?'CPU':'WebGL available',()=>{

 test('flat bristle oil deposits and smears with the cursor footprint',async({page})=>{
  if(cpu)await page.addInitScript(()=>{
   const getContext=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(type:string,...options:unknown[]){
    if(type==='webgl2')return null;
    return Reflect.apply(getContext,this,[type,...options]);
   } as typeof getContext;
  });
  await page.goto('/');
  const result=await page.evaluate(async()=>{
   const load=(path:string)=>import(path);
   const {stockPresets}=await load('/src/core/brushes.ts');
   const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
   const {oilNib}=await load('/src/engine/impasto.ts');
   const {brushCursorTip}=await load('/src/engine/brushTipCursor.ts');
   const {newProject,activeLayer,validateProject}=await load('/src/core/model.ts');
   const {LayerRenderer}=await load('/src/engine/renderer.ts');
   const settings=stockPresets.find((p:{id:string})=>p.id==='flat-bristle-oil').settings;
   const project=newProject('Flat bristle oil',520,280);
   const layer=activeLayer(project);
   const common={...brushStrokeMetadata(settings,true),kind:'stroke',tool:'brush',pressure:true,
    pressureWidth:true,response:1,opacity:1,size:100,color:'#bd8227'};
   const firm={...common,id:'firm',points:[{x:100,y:77,p:1},{x:105,y:209,p:1}]};
   const light={...common,id:'light',color:'#2400ff',points:[
    {x:103,y:127,p:.32},{x:145,y:127,p:.32},{x:193,y:131,p:.32},{x:259,y:134,p:.32},
   ]};
   const render=(operations:unknown[])=>{
    const reloaded=validateProject(JSON.parse(JSON.stringify({
     ...project,layers:project.layers.map((l:{id:string})=>l.id===layer.id?{...l,operations}:l),
    })));
    const ctx=new LayerRenderer(false).get(activeLayer(reloaded),reloaded).getContext('2d')!;
    return ctx.getImageData(0,0,520,280).data;
   };
   const alphaSum=(bytes:Uint8ClampedArray)=>bytes.reduce((sum,value,index)=>index%4===3?sum+value:sum,0);
   const blank=render([light]),loaded=render([firm]),smeared=render([firm,light]);
   const cursor=brushCursorTip(settings,false);
   const sample={pen:true,drawing:true,direction:0,pressure:1,speed:0,travel:0};
   const tip=cursor(sample),rotated=cursor({...sample,direction:Math.PI/2});
   const shape=oilNib(settings,1);
   const context=shape.getContext('2d')!;
   const pixels=context.getImageData(0,0,shape.width,shape.height).data;
   const outline=tip.path();
   let union=0,overlap=0;
   for(let y=0;y<shape.height;y+=4)for(let x=0;x<shape.width;x+=4){
    const cursorCovers=context.isPointInPath(outline,(x+.5)/shape.width-.5,(y+.5)/shape.height-.5);
    const nibCovers=pixels[(y*shape.width+x)*4+3]>127;
    if(cursorCovers||nibCovers)union++;
    if(cursorCovers&&nibCovers)overlap++;
   }
   return {
    blank:alphaSum(blank),loaded:alphaSum(loaded),
    changed:smeared.some((value,index)=>value!==loaded[index]),
    wrongPigment:smeared.some((value,index)=>index%4===2&&smeared[index+1]>80&&value>smeared[index-2]),
    thinOutline:tip.thinOutline&&tip.x>tip.y,rotation:rotated.angle-tip.angle,
    matchingMask:overlap/union,
   };
  });
  expect(result.blank).toBe(0);
  expect(result.loaded).toBeGreaterThan(100000);
  expect(result.changed).toBe(true);
  expect(result.wrongPigment).toBe(false);
  expect(result.thinOutline).toBe(true);
  expect(result.rotation).toBeCloseTo(Math.PI/2);
  expect(result.matchingMask).toBeGreaterThan(.85);
 });
});

test('separate pen contacts commit exact oil pixels without a connecting line',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const settings=stockPresets.find((p:{id:string})=>p.id==='flat-bristle-oil').settings;
  const canvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;left:0;top:0;width:500px;height:320px';
  canvas.setPointerCapture=()=>{};
  canvas.hasPointerCapture=()=>false;
  document.body.append(canvas);
  const store=new DocumentStore(newProject('Two contacts',500,320));
  const engine=new StudioEngine(canvas,store,()=>{});
  const read=(source:HTMLCanvasElement)=>source.getContext('2d')!.getImageData(0,0,500,320).data;
  const frame=()=>new Promise(requestAnimationFrame);
  const send=(type:string,x:number,y:number)=>canvas.dispatchEvent(new PointerEvent(type,{
   pointerId:2,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,
   pressure:type==='pointerup'?0:.9,clientX:x,clientY:y,
  }));
  try{
   engine.setView({x:0,y:0,zoom:1,rotation:0});
   engine.setInput('brush',{...settings,size:64,color:'#bd8227'});
   await frame();await frame();
   const worker=engine.blendWorker,receive=worker.receive.bind(worker);
   let holdAt=1,held:Parameters<typeof receive>[0]|undefined;
   let priorityFinal=false,reusedLastPreview=false;
   worker.receive=(reply:Parameters<typeof receive>[0])=>{
    if(!reply.final&&reply.bitmap&&worker.job?.pointCount>=holdAt){held=reply;return;}
    if(reply.final&&held){
     if(reply.unchanged)reusedLastPreview=true;
     else priorityFinal=true;
     receive(held);
     held=undefined;
    }
    receive(reply);
   };
   for(const x of [95,400]){
    holdAt=x===95?1:9;
    send('pointerdown',x,90);
    for(let i=1;i<=8;i++){send('pointermove',x+i,90+i*12);await frame();}
    const deadline=performance.now()+3000;
    while(!held&&performance.now()<deadline)await frame();
    send('pointerup',x+8,186);
    holdAt=Infinity;
    await engine.renderer.whenSettled();
   }
   const project=store.getSnapshot(),layer=activeLayer(project);
   const committed=read(engine.renderer.get(layer,project));
   const reopened=read(new LayerRenderer(false).get(layer,project));
   let middleAlpha=0;
   for(let y=0;y<320;y++)for(let x=170;x<325;x++)middleAlpha+=reopened[(y*500+x)*4+3];
   return {
    strokes:layer.operations.length,middleAlpha,priorityFinal,reusedLastPreview,
    different:committed.some((value,index)=>value!==reopened[index]),
    paintLeft:reopened[(138*500+99)*4+3],
    paintRight:reopened[(138*500+404)*4+3],
   };
  }finally{engine.dispose();canvas.remove();}
 });
 expect(result.strokes).toBe(2);
 expect(result.priorityFinal).toBe(true);
 expect(result.reusedLastPreview).toBe(true);
 expect(result.paintLeft).toBeGreaterThan(200);
 expect(result.paintRight).toBeGreaterThan(200);
 expect(result.middleAlpha).toBe(0);
 expect(result.different).toBe(false);
});

test('dry oil keeps solid bristle marks and settled highlights shift less as the stroke grows',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
  const {drawStroke}=await load('/src/engine/renderer.ts');
  const settings=stockPresets.find((p:{id:string})=>p.id==='flat-bristle-oil').settings;
  const stroke={...brushStrokeMetadata(settings,true),kind:'stroke',tool:'brush',
   id:'dry-and-wet',size:100,color:'#b87920',pressure:true,pressureWidth:true,response:1,opacity:1};
  const path=(length:number,pressure:number)=>Array.from({length},(_,i)=>({x:70+i*10,y:95,p:pressure}));
  const render=(points:{x:number;y:number;p:number}[],impastoVersion=23)=>{
   const canvas=Object.assign(document.createElement('canvas'),{width:550,height:190});
   const ctx=canvas.getContext('2d')!;
   drawStroke(ctx,{...stroke,points,impastoVersion},'final',undefined,false,true);
   return ctx;
  };
  const alpha=render(path(29,.50)).getImageData(162,81,140,28).data;
  const before=render(path(32,1)).getImageData(115,62,175,66).data;
  const after=render(path(46,1)).getImageData(115,62,175,66).data;
  const oldBefore=render(path(32,1),22).getImageData(115,62,175,66).data;
  const oldAfter=render(path(46,1),22).getImageData(115,62,175,66).data;
  let clear=0,opaque=0,mid=0,repainted=0,oldRepainted=0;
  for(let i=3;i<alpha.length;i+=4){
   if(alpha[i]<12)clear++;
   else if(alpha[i]>243)opaque++;
   else mid++;
  }
  for(let i=0;i<before.length;i+=4){
   if([0,1,2,3].some(channel=>Math.abs(before[i+channel]-after[i+channel])>8))repainted++;
   if([0,1,2,3].some(channel=>Math.abs(oldBefore[i+channel]-oldAfter[i+channel])>8))oldRepainted++;
  }
  return {clear,opaque,mid,repainted,oldRepainted,pixels:before.length/4};
 });
 expect(result.clear).toBeGreaterThan(500);
 expect(result.opaque).toBeGreaterThan(220);
 expect(result.clear+result.opaque).toBeGreaterThan(result.mid);
 expect(result.repainted/result.pixels).toBeLessThan(.03);
 expect(result.repainted).toBeLessThan(result.oldRepainted/2);
});

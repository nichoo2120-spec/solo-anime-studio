import {expect,test} from '@playwright/test';

test.use({launchOptions:{args:['--disable-gpu','--disable-webgl']}});

// 0.5.290: while the exact oil worker is behind, a provisional nib keeps
// paint under the pen. The nib is display-only: it is never written into the
// layer, so committed pixels stay identical to a replay of the saved stroke.
test('oil nib follows the pen while exact oil lags and never reaches saved pixels',async({page})=>{
 test.setTimeout(120000);
 await page.goto('/');
 const results=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const frame=()=>new Promise(requestAnimationFrame);
  const W=900,H=420;
  const read=(canvas:HTMLCanvasElement,x=0,y=0,w=W,h=H)=>canvas.getContext('2d')!.getImageData(x,y,w,h).data;
  const rows=[];
  for(const id of ['oil-filbert','oil-flat','oil-bristle','oil-sketch','oil-highlight']){
   const preset=stockPresets.find((p:any)=>p.id===id);
   const canvas=Object.assign(document.createElement('canvas'),{width:W,height:H});
   canvas.style.cssText=`position:fixed;left:0;top:0;width:${W}px;height:${H}px`;
   document.body.append(canvas);
   canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
   const project=newProject('Oil nib',W,H);
   const store=new DocumentStore(project),engine:any=new StudioEngine(canvas,store,()=>{});
   const y=(x:number)=>210+Math.sin(x*.012)*30;
   const send=(type:string,x:number,p:number)=>canvas.dispatchEvent(new PointerEvent(type,{
    pointerId:7,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,pressure:p,clientX:x,clientY:y(x),
   }));
   try{
    engine.setView({x:0,y:0,zoom:1,rotation:0});
    engine.setInput('brush',{...preset.settings,size:60,color:'#a64350'});
    await frame();await frame();
    const bw=engine.blendWorker;bw.warm();
    const receive=bw.receive.bind(bw);
    let accepted=0,hold=false;const held:any[]=[];const errors:string[]=[];
    bw.receive=(reply:any)=>{
     if(reply.error)errors.push(reply.error);
     if(hold&&!reply.final&&!reply.error){held.push(reply);return;}
     if(!reply.final&&!reply.error)accepted++;
     receive(reply);
    };
    send('pointerdown',80,.8);
    let x=80;
    for(let i=0;i<8;i++){x+=12;send('pointermove',x,.8);await frame();}
    const deadline=performance.now()+3000;
    while(!accepted&&performance.now()<deadline)await frame();
    // From here the exact worker's previews are held back: only the nib can
    // show paint under the moving pen.
    hold=true;
    const before=read(canvas,620,0,280,H);
    for(let i=0;i<30;i++){x+=18;send('pointermove',x,.8);await frame();}
    let nibFrames=0;
    for(let k=0;k<20;k++){
     const tip=read(canvas,Math.round(x)-40,Math.round(y(x))-20,40,40);
     let painted=false;
     for(let i=0;i<tip.length;i+=4)if(tip[i+3]>0&&tip[i+2]+15<tip[i]){painted=true;break;}
     if(painted){nibFrames=k+1;break;}
     await frame();
    }
    const nearPen=read(canvas,620,0,280,H).some((v,i)=>v!==before[i]);
    hold=false;
    for(const r of held.splice(0))receive(r);
    send('pointerup',x,0);
    await engine.renderer.whenSettled();
    for(let i=0;i<3;i++)await frame();
    const current=store.getSnapshot(),layer=activeLayer(current);
    const rendered=read(engine.renderer.get(layer,current));
    const replay=read(new LayerRenderer(false).get(layer,current));
    const different=rendered.reduce((n:number,v:number,i:number)=>n+Number(v!==replay[i]),0);
    rows.push({id,accepted,nibFrames,nearPen,errors,different,nibLeft:!!bw.nib.shown});
   }finally{engine.dispose();canvas.remove();}
  }
  return rows;
 });
 console.log('oil nib v290',JSON.stringify(results));
 for(const row of results){
  expect(row.errors).toEqual([]);
  expect(row.accepted).toBeGreaterThan(0);
  expect(row.nearPen).toBe(true);
  expect(row.nibFrames).toBeGreaterThan(0);
  expect(row.different).toBe(0);
  expect(row.nibLeft).toBe(false);
 }
});

// A stroke that starts while the previous oil stroke is still being finished
// used to stay invisible until that work arrived. Its nib shows it at once.
test('next oil stroke shows while the previous stroke is still finishing',async({page})=>{
 test.setTimeout(120000);
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const frame=()=>new Promise(requestAnimationFrame);
  const W=900,H=420;
  const read=(canvas:HTMLCanvasElement,x=0,y=0,w=W,h=H)=>canvas.getContext('2d')!.getImageData(x,y,w,h).data;
  const preset=stockPresets.find((p:any)=>p.id==='oil-filbert');
  const canvas=Object.assign(document.createElement('canvas'),{width:W,height:H});
  canvas.style.cssText=`position:fixed;left:0;top:0;width:${W}px;height:${H}px`;
  document.body.append(canvas);
  canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
  const store=new DocumentStore(newProject('Oil queue',W,H)),engine:any=new StudioEngine(canvas,store,()=>{});
  let id=20;
  const send=(type:string,x:number,y:number,p:number)=>canvas.dispatchEvent(new PointerEvent(type,{
   pointerId:id,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,pressure:p,clientX:x,clientY:y,
  }));
  try{
   engine.setView({x:0,y:0,zoom:1,rotation:0});
   engine.setInput('brush',{...preset.settings,size:50,color:'#a64350'});
   await frame();await frame();
   const bw=engine.blendWorker;bw.warm();
   const receive=bw.receive.bind(bw);
   let hold=false,heldFinal=0;const held:any[]=[];
   bw.receive=(reply:any)=>{if(hold){if(reply.final||reply.unchanged)heldFinal++;held.push(reply);return;}receive(reply);};
   send('pointerdown',80,120,.8);
   for(let x=92;x<=700;x+=12){if(x>=640)hold=true;send('pointermove',x,120+Math.sin(x*.01)*20,.8);await frame();}
   send('pointerup',700,120+Math.sin(7)*20,0);
   await frame();
   const waiting=!!engine.renderer.hasPendingLayerResult();
   const before=read(canvas,180,260,240,80);
   id++;
   send('pointerdown',200,300,.8);
   let shownAfter=0;
   for(let k=1;k<=12;k++){
    send('pointermove',200+k*15,300,.8);await frame();
    const now=read(canvas,180,260,240,80);
    if(!shownAfter&&now.some((v,i)=>Math.abs(v-before[i])>8))shownAfter=k;
   }
   const stillWaiting=!!engine.renderer.hasPendingLayerResult();
   send('pointerup',380,300,0);
   hold=false;
   for(const r of held.splice(0))receive(r);
   for(let i=0;i<300&&engine.renderer.hasPendingLayerResult();i++)await frame();
   await engine.renderer.whenSettled();
   for(let i=0;i<5;i++)await frame();
   const current=store.getSnapshot(),layer=activeLayer(current);
   const rendered=read(engine.renderer.get(layer,current));
   const replay=read(new LayerRenderer(false).get(layer,current));
   const different=rendered.reduce((n:number,v:number,i:number)=>n+Number(v!==replay[i]),0);
   return {waiting,stillWaiting,heldFinal,shownAfter,strokes:layer.operations.length,different};
  }finally{engine.dispose();canvas.remove();}
 });
 console.log('oil queue v290',JSON.stringify(result));
 expect(result.waiting).toBe(true);
 expect(result.stillWaiting).toBe(true);
 expect(result.shownAfter).toBeGreaterThan(0);
 expect(result.shownAfter).toBeLessThanOrEqual(3);
 expect(result.strokes).toBe(2);
 expect(result.different).toBe(0);
});

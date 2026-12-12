import {expect,test} from '@playwright/test';

test.use({viewport:{width:900,height:640},launchOptions:{args:['--disable-gpu','--disable-webgl']}});

test('Real Oil moves wet pigment and height, and keeps the same pixels through release and replay',async({page})=>{
 await page.route(url=>url.pathname==='/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('/');
 await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {importProject}=await load('/src/core/persistence.ts');
  const {encodeProjectBrushMasks}=await load('/src/core/brushImport/portableMasks.ts');
  const canvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;inset:0;width:900px;height:640px;touch-action:none';
  document.body.append(canvas);
  const store=new DocumentStore(newProject('Real Oil test',900,640));
  const engine=new StudioEngine(canvas,store,()=>{});
  const frame=()=>new Promise(requestAnimationFrame);
  await frame();await frame();engine.setView({x:0,y:0,zoom:1,rotation:0});
  const preset=stockPresets.find((p:{id:string})=>p.id==='real-oil');
  const set=(color:string,size=100)=>engine.setInput('brush',{...preset.settings,color,size});
  const pixels=(c:HTMLCanvasElement)=>c.getContext('2d')!.getImageData(0,0,900,640).data;
  const equal=(a:Uint8ClampedArray,b:Uint8ClampedArray)=>a.every((value,index)=>value===b[index]);
  const area=(c:HTMLCanvasElement,x:number,y:number,w:number,h:number)=>{
   const pixels=c.getContext('2d')!.getImageData(x,y,w,h).data;
   let blue=0,red=0,shine=0,opaque=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>20){
    if(pixels[i+2]>pixels[i]+25)blue++;
    if(pixels[i]>pixels[i+2]+25)red++;
    if(pixels[i]>68&&pixels[i+2]>160)shine++;
    if(pixels[i+3]>245)opaque++;
   }
   return {blue,red,shine,opaque};
  };
  let trusted=0,live:Uint8ClampedArray,visible:Uint8ClampedArray,previous:Uint8ClampedArray;
  canvas.addEventListener('pointerdown',e=>{if(e.isTrusted&&e.pointerType==='pen')trusted++;});
  const committed=()=>{const p=store.getSnapshot();return engine.renderer.get(activeLayer(p),p);};
  (window as any).probe={set,frame,
   beforeRelease:()=>{engine.render();live=pixels(engine.realOil.canvas);visible=pixels(canvas);},
   verify:()=>{
    engine.render();
    const p=store.getSnapshot(),c=committed();
    return {live:equal(live,pixels(c)),screen:equal(visible,pixels(canvas)),replay:equal(pixels(c),pixels(new LayerRenderer(false).get(activeLayer(p),p)))};
   },
   first:()=>{const c=committed();previous=pixels(c);return area(c,100,125,400,105);},
   spread:()=>{const p=store.getSnapshot(),layer=activeLayer(p),c=committed();
    const material=engine.renderer.realOilLayers.get(layer.operations);
    let height=0;
    for(const t of material.values())for(let y=Math.max(255,t.y);y<t.y+t.pixels.height;y++)for(let x=Math.max(280,t.x);x<Math.min(420,t.x+t.pixels.width);x++){
     height=Math.max(height,t.pigment[((y-t.y)*t.pixels.width+x-t.x)*5+4]);
    }
    return {...area(c,280,255,140,95),height};
   },
   last:async()=>{
    const final=pixels(committed()),p=store.getSnapshot(),red=area(committed(),330,380,380,110).red;
    engine.historyNavigation('undo');engine.historyNavigation('undo');const undo=equal(previous,pixels(committed()));
    engine.historyNavigation('redo');engine.historyNavigation('redo');const redo=equal(final,pixels(committed()));
    const reopened=await importProject(new File([encodeProjectBrushMasks(p)],'Oil.solo.json')),replay=new LayerRenderer(false);
    const layered={...p,layers:p.layers.map((l:any)=>l.id===p.activeLayerId?{...l,opacity:.64,blend:'multiply'}:l)};
    const exported=pixels(engine.renderer.composite(layered));
    const exportedReplay=pixels(replay.composite({...layered,layers:reopened.layers.map((l:any)=>l.id===p.activeLayerId?{...l,opacity:.64,blend:'multiply'}:l)}));
    const layer=activeLayer(p),erase={kind:'stroke',id:'eraser-test',tool:'eraser',size:62,opacity:1,color:'#000000',
     pressure:false,response:1,points:[{x:200,y:112,p:1},{x:200,y:244,p:1}]};
    const erased={...layer,operations:[...layer.operations,erase]};
    const after=engine.renderer.get(erased,p),restored=replay.get({...activeLayer(reopened),operations:[...activeLayer(reopened).operations,erase]},reopened);
    return {trusted,red,undo,redo,export:equal(exported,exportedReplay),eraser:equal(pixels(after),pixels(restored)),
     reopen:equal(final,pixels(new LayerRenderer(false).get(activeLayer(reopened),reopened)))};
   }};
 });
 const cdp=await page.context().newCDPSession(page);
 const draw=async(points:[number,number,number][])=>{
  for(let i=0;i<points.length;i++){
   const [x,y,force]=points[i];
   await cdp.send('Input.dispatchMouseEvent',{type:i?'mouseMoved':'mousePressed',x,y,force,pointerType:'pen',button:i?'none':'left',buttons:1,clickCount:1});
  }
  await page.evaluate(()=> (window as any).probe.beforeRelease());
  const [x,y]=points.at(-1)!;
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,force:0,pointerType:'pen',button:'left',buttons:0,clickCount:1});
  expect(await page.evaluate(()=> (window as any).probe.verify())).toEqual({live:true,screen:true,replay:true});
 };
 await page.evaluate(()=> (window as any).probe.set('#195daf'));
 await draw(Array.from({length:28},(_,i)=>[120+i*14,177+Math.sin(i*.14)*17,.95]));
 const first=await page.evaluate(()=> (window as any).probe.first());
 expect(first.opaque).toBeGreaterThan(3000);
 expect(first.shine).toBeGreaterThan(20);
 await page.evaluate(()=> (window as any).probe.set('#c33225'));
 await draw(Array.from({length:18},(_,i)=>[350,179+i*8,.14]));
 const spread=await page.evaluate(()=> (window as any).probe.spread());
 expect(spread.blue).toBeGreaterThan(10);
 expect(spread.height).toBeGreaterThan(.015);
 expect(spread.red).toBe(0);
 await draw(Array.from({length:23},(_,i)=>[355+i*14,431,.97]));
 const last=await page.evaluate(()=> (window as any).probe.last());
 expect(last.red).toBeGreaterThan(1000);
 expect(last).toMatchObject({trusted:3,undo:true,redo:true,reopen:true,export:true,eraser:true});
});

test('records CPU render time for trusted pen and mouse strokes',async({page})=>{
 await page.route(url=>url.pathname==='/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('/');
 await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {newProject}=await load('/src/core/model.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const canvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;inset:0;width:900px;height:640px;touch-action:none';
  document.body.append(canvas);
  const e=new StudioEngine(canvas,new DocumentStore(newProject('CPU oil timings',900,640)),()=>{});
  const frame=()=>new Promise(requestAnimationFrame),preset=stockPresets.find((p:{id:string})=>p.id==='real-oil');
  const render=e.render.bind(e);
  let samples:number[]=[],input=0,first=NaN,released=0,up=NaN;
  const quantile=(p:number)=>[...samples].sort((a,b)=>a-b)[Math.ceil(samples.length*p)-1];
  canvas.addEventListener('pointerdown',()=>{input=performance.now();},true);
  canvas.addEventListener('pointerup',()=>{released=performance.now();},true);
  e.render=()=>{
   const t=performance.now(),drawing=e.drawing;render();const end=performance.now();
   if(drawing&&input){
    samples.push(end-t);
    if(!Number.isFinite(first)&&e.realOil)first=end-input;
   }
   if(!drawing&&released&&!Number.isFinite(up))up=end-released;
  };
  await frame();await frame();e.setView({x:0,y:0,zoom:1,rotation:0});
  (window as any).perf={
   prepare:async(size:number)=>{e.setInput('brush',{...preset.settings,size,color:'#195daf'});await frame();await frame();samples=[];input=released=0;first=up=NaN;},
   results:async()=>{
    await frame();
    const start=performance.now();e.historyNavigation('undo');e.render();
    return {p50:quantile(.5),p95:quantile(.95),first,up,undo:performance.now()-start,frames:samples.length};
   }
  };
 });
 const cdp=await page.context().newCDPSession(page),rows=[];
 for(const pointerType of ['pen','mouse'] as const)for(const size of [50,150,300,500]){
  await page.evaluate(size=> (window as any).perf.prepare(size),size);
  for(let i=0;i<28;i++){
   await cdp.send('Input.dispatchMouseEvent',{type:i?'mouseMoved':'mousePressed',x:260+i*14,y:320+Math.sin(i*.13)*48,
    pointerType,force:pointerType==='pen'?.78+.17*Math.sin(i*.19):1,button:i?'none':'left',buttons:1,clickCount:1});
  }
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:638,y:303,pointerType,force:0,button:'left',buttons:0,clickCount:1});
  rows.push({pointerType,size,...await page.evaluate(()=> (window as any).perf.results())});
 }
 console.log('Real Oil CPU',JSON.stringify(rows));
 expect(rows.every(row=>row.frames>=10&&row.first!==null&&row.up!==null)).toBe(true);
});

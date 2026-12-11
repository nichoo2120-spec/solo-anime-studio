import {chromium,expect,test} from '@playwright/test';

for(const backend of ['cpu','legacy-webgl2','software-webgl','hardware-webgl'] as const){
 const version=backend==='legacy-webgl2'?24:27;
 const expectedBackend=backend==='legacy-webgl2'||backend==='hardware-webgl'?'webgl2':'cpu';
 const args=backend==='cpu'?['--disable-gpu','--disable-webgl']:backend==='hardware-webgl'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
 async function checkHardware(page:import('@playwright/test').Page){
  if(backend!=='hardware-webgl')return;
  const native=await page.evaluate(async(version)=>{
   const load=(path:string)=>import(path);
   const {warmOilLighting,oilLightingBackend}=await load('/src/engine/oilLightV24.ts');
   warmOilLighting(version);
   return oilLightingBackend()==='webgl2';
  },version);
  test.skip(!native,'Hardware WebGL2 is unavailable on this runner');
 }

 test(`oil v${version} material, highlights and pressure on ${backend}`,async({baseURL,channel},info)=>{
  const browser=await chromium.launch({channel,args});
  try{
   const page=await browser.newPage({baseURL});
   await page.goto('/');
   await checkHardware(page);
   const result=await page.evaluate(async(version)=>{
    const load=(path:string)=>import(path);
    const {stockPresets}=await load('/src/core/brushes.ts');
    const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
    const {newProject,activeLayer}=await load('/src/core/model.ts');
    const {LayerRenderer}=await load('/src/engine/renderer.ts');
    const {oilLightingBackend}=await load('/src/engine/oilLightV24.ts');
    const {oilHeightTiles}=await load('/src/engine/oilHeightTiles.ts');
    const settings=stockPresets.find((p:{id:string})=>p.id==='oil-bristle').settings;
    const project=newProject('Layered oil',430,240),layer=activeLayer(project);
    const points=[{x:66,y:118,p:1},{x:159,y:92,p:1},{x:241,y:119,p:1},{x:359,y:104,p:1}];
    const stroke={...settings,...brushStrokeMetadata(settings,true),impastoVersion:version,kind:'stroke',tool:'brush',id:'gold-1',points,size:86,color:'#bb761c',opacity:1};
    const sample=(operations:any[])=>{
     const changed={...layer,operations},renderer=new LayerRenderer(false);
     const color=renderer.get(changed,project),ctx=color.getContext('2d')!;
     const height=renderer.getImpastoHeight(changed,project);
     const floats=height&&oilHeightTiles(height)?.read(height.getContext('2d')!,{x:0,y:0,width:430,height:240});
     return {color,bytes:ctx.getImageData(0,0,430,240).data,floats};
    };
    const first=sample([stroke]),second=sample([stroke,{...stroke,id:'gold-2'}]);
    const matte=sample([{...stroke,oilSpecular:0}]);
    const lightStroke={...stroke,id:'light',color:'#233cff',points:points.map(p=>({...p,p:.22}))};
    const dry=sample([lightStroke]),medium=sample([{...stroke,points:points.map(p=>({...p,p:.52}))}]);
    const smear=sample([stroke,lightStroke]);
    // Thick Flat at 31 px was the brush in the reported light-pressure trace.
    const flat=stockPresets.find((p:{id:string})=>p.id==='oil-flat').settings;
    const contact={...stroke,...brushStrokeMetadata(flat,true),id:'light-contact',size:31,impastoVersion:version,
     points:[{x:66,y:118,p:.051}]};
    const tap=sample([contact]);
    const olderTap=sample([{...contact,impastoVersion:26}]);
    const coverage=(data:Uint8ClampedArray)=>data.reduce((sum,value,i)=>i%4===3?sum+value:sum,0);
    let highlights=0,shadeMin=255,shadeMax=0,peak=0,stack=0;
    for(let i=0;i<first.bytes.length;i+=4){
     if(first.bytes[i+3]<245)continue;
     if(first.bytes[i+2]>matte.bytes[i+2]+8)highlights++;
     shadeMin=Math.min(shadeMin,matte.bytes[i]);
     shadeMax=Math.max(shadeMax,matte.bytes[i]);
     peak=Math.max(peak,first.floats?.[i/4]??0);
     stack=Math.max(stack,second.floats?.[i/4]??0);
    }
    return {backend:oilLightingBackend(),highlights,shading:shadeMax-shadeMin,peak,stack,
     tap:coverage(tap.bytes),olderTap:coverage(olderTap.bytes),light:coverage(dry.bytes),medium:coverage(medium.bytes),firm:coverage(first.bytes),
     freshBlue:smear.bytes.some((v,i)=>i%4===2&&smear.bytes[i+1]>64&&v>smear.bytes[i-2]),
     smeared:smear.bytes.some((v,i)=>v!==first.bytes[i]),image:first.color.toDataURL()};
   },version);
   await info.attach(`oil-v24-${backend}.png`,{body:Buffer.from(result.image.split(',')[1],'base64'),contentType:'image/png'});
   expect(result.backend).toBe(expectedBackend);
   expect(result.highlights).toBeGreaterThan(50);
   expect(result.shading).toBeGreaterThan(20);
   expect(result.peak).toBeGreaterThan(.3);
   expect(result.stack).toBeGreaterThan(result.peak*1.6);
   if(version>=27){
    expect(result.tap).toBeGreaterThan(0);
    expect(result.olderTap).toBe(0);
    expect(result.light).toBeGreaterThan(0);
    expect(result.light).toBeLessThan(result.firm*.2);
   }else{
    expect(result.light).toBe(0);
    expect(result.freshBlue).toBe(false);
   }
   expect(result.medium).toBeLessThan(result.firm*.8);
   expect(result.smeared).toBe(true);
  }finally{await browser.close();}
 });

 test(`oil v${version} live pixels match commit and replay on ${backend}`,async({baseURL,channel})=>{
  const browser=await chromium.launch({channel,args});
  try{
   const page=await browser.newPage({baseURL,viewport:{width:1024,height:768}});
   await page.goto('/');
   await checkHardware(page);
   const result=await page.evaluate(async(version)=>{
    const load=(path:string)=>import(path);
    const {stockPresets}=await load('/src/core/brushes.ts');
    const {newProject,activeLayer}=await load('/src/core/model.ts');
    const {DocumentStore}=await load('/src/core/history.ts');
    const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
    const {LayerRenderer}=await load('/src/engine/renderer.ts');
    const brush=stockPresets.find((preset:{id:string})=>preset.id==='oil-bristle').settings;
    const canvas=document.createElement('canvas');
    canvas.style.cssText='position:fixed;left:0;top:0;width:500px;height:320px';
    canvas.setPointerCapture=()=>{};
    canvas.hasPointerCapture=()=>false;
    document.body.append(canvas);
    const store=new DocumentStore(newProject('Oil preview parity',500,320));
    const engine=new StudioEngine(canvas,store,()=>{});
    const frame=()=>new Promise(requestAnimationFrame);
    const read=(input:HTMLCanvasElement)=>input.getContext('2d')!.getImageData(0,0,500,320).data;
    const send=(type:string,x:number,y:number,pressure:number)=>canvas.dispatchEvent(new PointerEvent(type,{
     pointerId:2,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,
     pressure,clientX:x,clientY:y,
    }));
    try{
     engine.setView({x:0,y:0,zoom:1,rotation:0});
     engine.setInput('brush',{...brush,impastoVersion:version,size:82,color:'#bb761c'});
     await frame();await frame();
     let tapDifferences=0;
     if(version>=26){
      send('pointerdown',108.25,76.5,.93);
      const contact=engine.blendWorker.initialOilContact(engine.stroke);
      if(!contact)throw Error('The first tap was never drawn');
      const visual=document.createElement('canvas');
      visual.width=500;visual.height=320;
      visual.getContext('2d',{willReadFrequently:true})!.drawImage(contact.canvas,contact.bounds.x,contact.bounds.y);
      const live=read(visual);
      send('pointerup',108.25,76.5,0);
      await engine.renderer.whenSettled();
      const tapped=store.getSnapshot(),layer=activeLayer(tapped);
      const saved=read(new LayerRenderer(false).get(layer,tapped));
      const committed=read(engine.renderer.get(layer,tapped));
      for(let i=0;i<live.length;i++)if(live[i]!==committed[i]||committed[i]!==saved[i])tapDifferences++;
      engine.historyNavigation('undo');
      await frame();
     }
     let presented=0,heldReply:any,hold=false,reusedPending=false;
     const worker=engine.blendWorker,receive=worker.receive.bind(worker);
     worker.receive=(reply:any)=>{
      if(!reply.final&&(reply.bitmap||reply.oilPixels)){
       presented=worker.job?.pointCount??0;
       if(hold&&presented===9){heldReply=reply;return;}
      }
      receive(reply);
     };
     let differences=0,clearContact=false,overlapContact=false;
     for(const [x,pressure] of [[108,.93],[130,.51],[400,.93]]){
      presented=0;
      hold=x===400;
      send('pointerdown',x,76,pressure);
      if(version>=26&&x===400){
       clearContact=!!worker.initialOilContact(engine.stroke);
       const pixel=canvas.getContext('2d')!.getImageData(400,76,1,1).data;
       clearContact=clearContact&&pixel[0]>pixel[2]+35;
      }
      if(version>=26&&x===130)overlapContact=!!worker.initialOilContact(engine.stroke);
      for(let i=1;i<=8;i++){send('pointermove',x+i,76+i*13,pressure);await frame();}
      const deadline=performance.now()+4500;
      while(presented<9&&performance.now()<deadline)await frame();
      if(presented<9)throw Error('The full preview was never delivered');
      const previewSurface=worker.surface;
      const readyPixels=heldReply?undefined:read(previewSurface);
      send('pointerup',x+8,180,0);
      if(heldReply){
       reusedPending=worker.job?.settleOilOnReply===true;
       receive(heldReply);
       heldReply=undefined;
      }
      const preview=readyPixels??read(previewSurface);
      await engine.renderer.whenSettled();
      const current=store.getSnapshot(),layer=activeLayer(current);
      const committed=read(engine.renderer.get(layer,current));
      const reopened=read(new LayerRenderer(false).get(layer,current));
      for(let i=0;i<preview.length;i++)if(preview[i]!==committed[i]||committed[i]!==reopened[i])differences++;
     }
     const current=store.getSnapshot(),layer=activeLayer(current),pixels=read(engine.renderer.get(layer,current));
     let gap=0;
     for(let y=0;y<320;y++)for(let x=210;x<317;x++)gap+=pixels[(y*500+x)*4+3];
     return {differences,tapDifferences,gap,reusedPending,clearContact,overlapContact,versions:layer.operations.map((stroke:any)=>stroke.impastoVersion)};
    }finally{engine.dispose();canvas.remove();}
   },version);
   expect(result.versions).toEqual([version,version,version]);
   expect(result.gap).toBe(0);
   expect(result.differences).toBe(0);
   expect(result.tapDifferences).toBe(0);
   expect(result.reusedPending).toBe(true);
   if(version>=26){
    expect(result.clearContact).toBe(true);
    expect(result.overlapContact).toBe(false);
   }
  }finally{await browser.close();}
 });

 if(version===24)continue;
 test(`oil v${version} latency budgets on ${backend}`,async({baseURL,channel})=>{
  test.setTimeout(120000);
  // Force the Canvas 2D fallback too. SwiftShader selects software WebGL,
  // but Chromium can still use the GPU process for Canvas 2D readbacks.
  const canvasArgs=backend==='software-webgl'?[...args,'--disable-accelerated-2d-canvas']:args;
  const browser=await chromium.launch({channel,args:canvasArgs});
  try{
   const page=await browser.newPage({baseURL,viewport:{width:1440,height:960}});
   await page.route(new URL('/',baseURL).href, route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
   await page.goto('/');
   await checkHardware(page);
   const rows=await page.evaluate(async(version)=>{
    const load=(path:string)=>import(path);
    const {stockPresets}=await load('/src/core/brushes.ts');
    const {newProject}=await load('/src/core/model.ts');
    const {DocumentStore}=await load('/src/core/history.ts');
    const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
    const frame=()=>new Promise(requestAnimationFrame);
    const rows=[];
    const canvas=document.createElement('canvas');
    canvas.style.cssText='position:fixed;left:0;top:0;width:1120px;height:700px';
    document.body.append(canvas);
    canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
    const engine=new StudioEngine(canvas,new DocumentStore(newProject('Oil benchmark',1120,700)),()=>{});
    try{
     engine.setView({x:0,y:0,zoom:1,rotation:0});
     const render=engine.render.bind(engine);
     // The editor, including its worker, stays open between strokes.
     for(const preset of stockPresets.filter((p:any)=>p.settings.impastoVersion>=24))for(const size of [50,150,300,500]){
      engine.setInput('brush',{...preset.settings,impastoVersion:version,color:'#bb761c',size});
      await frame();await frame();
      const costs:number[]=[];
      let begin=0,first=Infinity,firstRender=0,firstReadback=0;
      engine.render=()=>{
       const start=performance.now();
       render();
       if(!engine.drawing)return;
       costs.push(performance.now()-start);
       if(!Number.isFinite(first)){
        const ctx=canvas.getContext('2d')!;
        const painted=performance.now();
        const d=ctx.getImageData(350*devicePixelRatio,330*devicePixelRatio,1,1).data;
        if(d[0]>d[2]+35){
         const verified=performance.now();
         first=verified-begin;
         firstRender=painted-begin;
         firstReadback=verified-painted;
        }
       }
      };
      const send=(type:string,i:number)=>{
       const x=350+i*12,y=330+Math.sin(i*.28)*15;
       canvas.dispatchEvent(new PointerEvent(type,{pointerId:18,isPrimary:true,pointerType:'pen',clientX:x,clientY:y,
        button:0,buttons:type==='pointerup'?0:1,pressure:type==='pointerup'?0:.86}));
      };
      // Start on a frame boundary, then send a normal stream of pen samples.
      await frame();
      begin=performance.now();send('pointerdown',0);
      for(let i=1;i<=20;i++){send('pointermove',i);await frame();}
      const released=performance.now();
      send('pointerup',20);engine.render();
      const penUp=performance.now()-released;
      await engine.renderer.whenSettled();
      const undoStart=performance.now(),exactSettle=undoStart-released;
      engine.historyNavigation('undo');engine.render();
      costs.sort((a,b)=>a-b);
      engine.render=render;
      rows.push({preset:preset.id,size,p95:costs[Math.ceil(costs.length*.95)-1],first:Number.isFinite(first)?first:null,firstRender,firstReadback,penUp,exactSettle,undo:performance.now()-undoStart});
     }
    }finally{engine.dispose();canvas.remove();}
    return rows;
   },version);
   console.log(`Oil ${backend} timings (ms) ${JSON.stringify(rows)}`);
   expect(rows).toHaveLength(20);
   for(const {preset,size,p95,first,penUp,undo} of rows){
    const label=`${backend} ${preset} at ${size} px`;
    expect.soft(p95,`${label} frame p95`).toBeLessThanOrEqual(16);
    if(first===null)expect.soft(first,`${label} first visible pigment`).not.toBeNull();
    else expect.soft(first,`${label} first visible pigment`).toBeLessThanOrEqual(1000/60);
    expect.soft(penUp,`${label} pen-up`).toBeLessThanOrEqual(50);
    expect.soft(undo,`${label} undo`).toBeLessThanOrEqual(50);
   }
  }finally{await browser.close();}
 });
}

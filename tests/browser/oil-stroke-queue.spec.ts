import {expect,test} from '@playwright/test';

test.use({deviceScaleFactor:2,launchOptions:{args:['--disable-gpu','--disable-webgl']}});

test('Sketch Painting shows each finished stroke while the next exact result is pending',async({page})=>{
 await page.setViewportSize({width:1600,height:1000});
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const brush=stockPresets.find((preset:{id:string})=>preset.id==='oil-sketch').settings;
  const canvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;left:0;top:0;width:1440px;height:850px';
  canvas.setPointerCapture=()=>{};
  canvas.hasPointerCapture=()=>false;
  document.body.append(canvas);
  const store=new DocumentStore(newProject('Rapid oil contacts',1920,1080));
  const engine=new StudioEngine(canvas,store,()=>{});
  const frame=()=>new Promise(requestAnimationFrame);
  const wait=async(condition:()=>boolean)=>{
   const deadline=performance.now()+4200;
   while(!condition()&&performance.now()<deadline)await frame();
   if(!condition())throw Error('Oil worker did not return its stroke pixels');
  };
  const coordinates=[[100,200],[210,200],[320,200]];
  const send=(type:string,x:number,y:number,pressure:number)=>canvas.dispatchEvent(new PointerEvent(type,{
   pointerId:2,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,
   pressure,clientX:x*.73,clientY:y*.73,
  }));
  const reads=(surface:HTMLCanvasElement)=>coordinates.map(([x,y])=>{
   const d=surface.getContext('2d')!.getImageData(x+76,y-7,34,14).data;
   return d.some((value,i)=>i%4===3&&value>100);
  });
  const screenReads=()=>{
   engine.render();
   const scale=.73*devicePixelRatio;
   return coordinates.map(([x,y])=>{
    const d=canvas.getContext('2d')!.getImageData(Math.floor((x+76)*scale),Math.floor((y-7)*scale),Math.ceil(34*scale),Math.ceil(14*scale)).data;
    return d.some((value,i)=>i%4===1&&value-d[i-1]>25);
   });
  };
  const display=()=>{const p=store.getSnapshot();return engine.renderer.getDisplay(activeLayer(p),p);};
  try{
   engine.setView({x:0,y:0,zoom:.73,rotation:0});
   engine.setInput('brush',{...brush,color:'#259b79'});
   await frame();await frame();
   const material=engine.oilMaterialFor.bind(engine);
   let mainMaterialPasses=0;
   engine.oilMaterialFor=(s:any,l:any,p:any)=>{if(l.operations.length)mainMaterialPasses++;return material(s,l,p);};
   const worker=engine.blendWorker,receive=worker.receive.bind(worker);
   let packet:Parameters<typeof receive>[0]|undefined,heldPointCount=0;
   const holdIds=new Set<string>();
   let holdFirst=true;
   worker.receive=(reply:Parameters<typeof receive>[0])=>{
    const job=worker.job;
    if((reply.bitmap||reply.oilPixels)&&job&&(holdFirst&&job.pointCount>=7||holdIds.has(job.id))){
     heldPointCount=job.pointCount;packet=reply;return;
    }
    receive(reply);
   };
   const draw=async(index:number)=>{
    const [x,y]=coordinates[index];
    send('pointerdown',x,y,.85);
    for(let i=1;i<=6;i++){send('pointermove',x+i*26,y,.85);await frame();}
    if(index===0)await wait(()=>heldPointCount===7);
    await wait(()=>screenReads()[index]);
    send('pointerup',x+156,y,0);
   };
   await draw(0);
   await draw(1);
   await draw(2);
   const p=store.getSnapshot(),layer=activeLayer(p);
   for(const op of layer.operations.slice(1))holdIds.add(op.id);
   const seen=[reads(display())],screen=[screenReads()];
   holdFirst=false;
   const deliver=()=>{
    if(!packet)throw Error('Expected a held oil result');
    const reply=packet;packet=undefined;
    receive(reply);
   };
   deliver();
   await wait(()=>!!packet);
   seen.push(reads(display()));
   screen.push(screenReads());
   deliver();
   await wait(()=>!!packet);
   seen.push(reads(display()));
   screen.push(screenReads());
   deliver();
   await engine.renderer.whenSettled();
   const done=display(),size=[p.width,p.height] as const;
   const rendered=done.getContext('2d')!.getImageData(0,0,...size).data;
   const replay=new LayerRenderer(false).get(layer,p).getContext('2d')!.getImageData(0,0,...size).data;
   const diff=coordinates.map(([x,y])=>({x,count:0,max:0,samples:[] as number[][]}));
   for(let i=0;i<rendered.length;i++)if(rendered[i]!==replay[i]){
    const col=(i/4|0)%p.width;
    const group=diff[col<210?0:col<320?1:2];
    if(group.samples.length<10&&i%4===3)group.samples.push([col,(i/4/p.width)|0,rendered[i],replay[i]]);
    group.count++;group.max=Math.max(group.max,Math.abs(rendered[i]-replay[i]));
   }
   const final=reads(done);
   // Keep the next gesture down and require its pigment to reach the screen.
   // A test that only waits for release misses the stall from the recording.
   holdIds.clear();
   send('pointerdown',500,260,.85);
   for(let i=1;i<=5;i++){send('pointermove',500+i*24,260,.85);await frame();}
   const liveStarted=performance.now();
   const liveVisible=()=>{
    if(!engine.drawing)return false;
    const scale=.73*devicePixelRatio;
    const data=canvas.getContext('2d')!.getImageData(Math.floor(578*scale),Math.floor(252*scale),32,24).data;
    return data.some((value,i)=>i%4===1&&value-data[i-1]>25);
   };
   await wait(liveVisible);
   const liveWaitMs=performance.now()-liveStarted;
   send('pointerup',620,260,0);
   await engine.renderer.whenSettled();
   return {diff,seen,screen,final,liveWaitMs,exact:!rendered.some((v,i)=>v!==replay[i]),mainMaterialPasses};
  }finally{engine.dispose();canvas.remove();}
 });
 // The worker can already have shown part of stroke one before its last
 // packet is held. Strokes two and three still need their predecessors.
 expect(result.seen[0].slice(1)).toEqual([false,false]);
 expect(result.screen[0]).toEqual([true,true,true]);
 expect(result.seen.slice(1)).toEqual([[true,false,false],[true,true,false]]);
 expect(result.screen.slice(1)).toEqual([[true,true,true],[true,true,true]]);
 expect(result.final).toEqual([true,true,true]);
 expect(result.exact,JSON.stringify(result.diff)).toBe(true);
 expect(result.mainMaterialPasses).toBe(0);
 console.log('Sketch Painting wait for live pigment (ms)',result.liveWaitMs);
});

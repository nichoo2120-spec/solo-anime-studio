import {expect,test} from '@playwright/test';

test.use({launchOptions:{args:['--disable-gpu','--disable-webgl']}});

// 0.5.292: pen oil strokes build their pickup layer in a helper worker while
// the live worker renders the stroke. Each live preview must match the inline
// path byte for byte (the worker compares both when it is named for checks).
test('parallel pen oil pickup matches the inline path for every live update',async({page})=>{
 test.setTimeout(180000);
 const checks:{diff:number;bytes:number}[]=[];
 page.on('console',m=>{const t=m.text();if(t.startsWith('WT OILPICKUP '))checks.push(JSON.parse(t.slice(13)));});
 await page.goto('/');
 await page.evaluate(async()=>{
  const Base=Worker;
  (window as any).Worker=class extends Base{constructor(url:string|URL,options?:WorkerOptions){super(url,/liveBlend/.test(String(url))?{...options,name:'oil-pickup-verify'}:options);}};
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const frame=()=>new Promise(requestAnimationFrame);
  const W=900,H=420;
  for(const id of ['oil-filbert','oil-flat','oil-bristle','oil-sketch','oil-highlight']){
   const preset=stockPresets.find((p:any)=>p.id===id);
   const canvas=Object.assign(document.createElement('canvas'),{width:W,height:H});
   canvas.style.cssText=`position:fixed;left:0;top:0;width:${W}px;height:${H}px`;
   document.body.append(canvas);
   canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
   const store=new DocumentStore(newProject('Pen pickup',W,H)),engine:any=new StudioEngine(canvas,store,()=>{});
   let pointer=10;
   const stroke=async(y0:number,color:string,size:number)=>{
    engine.setInput('brush',{...preset.settings,size,color});
    await frame();await frame();engine.blendWorker.warm();
    const pid=++pointer,y=(x:number)=>y0+Math.sin(x*.012)*40;
    const send=(type:string,x:number,p:number)=>canvas.dispatchEvent(new PointerEvent(type,{pointerId:pid,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,pressure:p,clientX:x,clientY:y(x)}));
    send('pointerdown',80,.7);
    for(let x=84;x<=820;x+=6){send('pointermove',x,.45+.4*Math.abs(Math.sin(x*.02)));if(x%24===0)await frame();}
    send('pointerup',820,0);engine.render();
    await engine.renderer.whenSettled();
   };
   try{
    engine.setView({x:0,y:0,zoom:1,rotation:0});
    await stroke(150,'#2a6fbf',70);
    await stroke(250,'#c23b22',70);
    await stroke(200,'#bb761c',120);
   }finally{engine.dispose();canvas.remove();}
  }
 });
 expect(checks.length).toBeGreaterThan(20);
 expect(checks.filter(c=>c.diff!==0)).toEqual([]);
});

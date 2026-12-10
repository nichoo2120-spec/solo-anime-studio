import {expect,test} from '@playwright/test';

test.use({launchOptions:{args:['--disable-gpu','--disable-webgl']}});

// 0.5.293: the worker replays a layer's oil material while the pen is up. After
// strokes, undo, redo, mouse strokes, erasing, layer switches and reopening, the
// material it holds at pen-down must equal a fresh replay, and every parallel
// pickup must match the inline path.
test('oil material warmed while the pen is up equals a fresh replay',async({page})=>{
 test.setTimeout(240000);
 const warm:{name:string;diff?:number;missing?:boolean}[]=[],pickup:{diff:number}[]=[];
 page.on('console',m=>{const t=m.text();if(t.startsWith('WT OILWARM '))warm.push(JSON.parse(t.slice(11)));if(t.startsWith('WT OILPICKUP '))pickup.push(JSON.parse(t.slice(13)));});
 await page.goto('/');
 const timings=await page.evaluate(async()=>{
  const Base=Worker;
  (window as any).Worker=class extends Base{constructor(url:string|URL,options?:WorkerOptions){super(url,/liveBlend/.test(String(url))?{...options,name:'oil-pickup-verify'}:options);}};
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,newLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const frame=()=>new Promise(requestAnimationFrame),wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
  const W=800,H=420,out:number[]=[];
  for(const id of ['oil-flat','oil-bristle','oil-highlight']){
   const preset=stockPresets.find((p:any)=>p.id===id);
   const canvas=Object.assign(document.createElement('canvas'),{width:W,height:H});
   canvas.style.cssText=`position:fixed;left:0;top:0;width:${W}px;height:${H}px`;
   document.body.append(canvas);
   canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
   const store=new DocumentStore(newProject('Pen warm',W,H)),engine:any=new StudioEngine(canvas,store,()=>{});
   let pointer=10;
   const stroke=async(y0:number,color:string,type='pen',tool='brush')=>{
    engine.setInput(tool,{...preset.settings,size:60,color});
    await frame();engine.blendWorker.warm();await wait(250);
    const pid=++pointer,y=(x:number)=>y0+Math.sin(x*.015)*30,t0=performance.now();
    const send=(kind:string,x:number,p:number)=>canvas.dispatchEvent(new PointerEvent(kind,{pointerId:pid,pointerType:type,isPrimary:true,button:0,buttons:kind==='pointerup'?0:1,pressure:p,clientX:x,clientY:y(x)}));
    send('pointerdown',80,.7);
    // The checking worker replays the layer twice at pen-down; let it start.
    await wait(300);
    for(let x=86;x<=700;x+=6){send('pointermove',x,.45+.4*Math.abs(Math.sin(x*.02)));if(x%24===0){await frame();await frame();}}
    send('pointerup',700,0);engine.render();
    await engine.renderer.whenSettled();out.push(performance.now()-t0);
   };
   try{
    engine.setView({x:0,y:0,zoom:1,rotation:0});
    await stroke(120,'#2a6fbf');
    await stroke(220,'#c23b22');
    engine.historyNavigation('undo');await stroke(260,'#bb761c');
    engine.historyNavigation('undo');engine.historyNavigation('redo');await stroke(180,'#3b9a52');
    await stroke(300,'#e0c040','mouse');
    await stroke(200,'#000000','pen','eraser');
    await stroke(150,'#7a3fb0');
    const p=store.getSnapshot(),extra=newLayer('Second');
    store.commit({...p,layers:[...p.layers,extra],activeLayerId:extra.id});
    await stroke(210,'#2a6fbf');
    store.select(p.activeLayerId);await stroke(240,'#c23b22');
    store.replace(store.getSnapshot());await stroke(330,'#bb761c');
   }finally{engine.dispose();canvas.remove();}
  }
  return out;
 });
 expect(timings.length).toBeGreaterThan(0);
 expect(warm.length).toBeGreaterThan(10);
 expect(warm.filter(w=>w.missing||w.diff!==0)).toEqual([]);
 expect(pickup.length).toBeGreaterThan(10);
 expect(pickup.filter(c=>c.diff!==0)).toEqual([]);
});

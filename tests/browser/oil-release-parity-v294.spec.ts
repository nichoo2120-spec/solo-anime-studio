import {createHash} from 'node:crypto';
import {test,expect} from '@playwright/test';
test.use({launchOptions:{args:['--disable-gpu','--disable-webgl']}});
test('five oil brushes keep the 0.5.293 committed, history and reopened pixels',async({page})=>{
 await page.route(url=>url.pathname==='/',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
 await page.goto('/');
 const rows=await page.evaluate(async()=>{
  const load=(p:string)=>import(p);
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {newProject,newLayer,activeLayer}=await load('/src/core/model.ts');
  const {importProject}=await load('/src/core/persistence.ts');
  const {encodeProjectBrushMasks}=await load('/src/core/brushImport/portableMasks.ts');
  let id=0;
  Object.defineProperty(crypto,'randomUUID',{value:()=>'00000000-0000-4000-8000-'+String(++id).padStart(12,'0')});
  const c=document.createElement('canvas');c.style.cssText='position:fixed;inset:0;width:440px;height:300px';document.body.append(c);
  c.setPointerCapture=()=>{};c.hasPointerCapture=()=>false;
  const store=new DocumentStore(newProject('Oil',440,300)),e=new StudioEngine(c,store,()=>{});
  const frame=()=>new Promise(requestAnimationFrame);
  await frame();await frame();e.setView({x:0,y:0,zoom:1,rotation:0});
  const hash=async(canvas:HTMLCanvasElement)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',canvas.getContext('2d')!.getImageData(0,0,440,300).data))).join(',');
  const rows:string[]=[];
  const check=async()=>{
   await e.renderer.whenSettled();
   const p=store.getSnapshot(),layer=activeLayer(p),r=new LayerRenderer(false);
   const committed=await hash(e.renderer.get(layer,p)),replayed=await hash(r.get(layer,p));r.clear();
   rows.push(committed,replayed);
  };
  try{
   const brushes=stockPresets.filter((p:any)=>p.settings.impastoVersion>=24);
   if(brushes.length!==5)throw Error('Expected five oil brushes');
   for(let i=0;i<=brushes.length;i++){
    e.setInput(i===5?'eraser':'brush',{...((i===5?stockPresets.find((p:any)=>p.id==='eraser-hard'):brushes[i]).settings),size:48,color:i%2?'#dca44e':'#be4920'});
    const send=(type:string,x:number,y:number)=>c.dispatchEvent(new PointerEvent(type,{pointerId:2,isPrimary:true,pointerType:'pen',button:0,buttons:type==='pointerup'?0:1,pressure:type==='pointerup'?0:.7,clientX:x,clientY:y}));
    send('pointerdown',70,80+i*12);
    for(let n=1;n<=10;n++){send('pointermove',70+n*17,80+i*12+n*3);await frame();}
    send('pointerup',240,110+i*12);await check();
   }
   e.historyNavigation('undo');await check();e.historyNavigation('redo');await check();
   const p=store.getSnapshot(),second=newLayer('Second');
   store.commit({...p,layers:[...p.layers,second],activeLayerId:second.id});await check();
   store.select(p.activeLayerId);await check();
   store.replace(await importProject(new File([encodeProjectBrushMasks(store.getSnapshot())],'Oil.solo.json')));await check();
   return rows;
  }finally{e.dispose();}
 });
 expect(createHash('sha256').update(rows.join('|')).digest('hex')).toBe('e99af0d2b6ab6832647289e90f33b7b121f9c2b79f8a37f936ed1338f32316f9');
});

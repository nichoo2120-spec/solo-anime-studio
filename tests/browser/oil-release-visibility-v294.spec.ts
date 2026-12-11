import {expect,test} from '@playwright/test';
test.use({viewport:{width:1000,height:650},launchOptions:{args:['--disable-gpu','--disable-webgl']}});
test('three trusted pen releases retain visible pigment while exact replies are delayed',async({page})=>{
 await page.route((url)=>url.pathname==='/',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
 await page.goto('/');
 await page.evaluate(async()=>{
  let nibWorkers=0;
  const NativeWorker=window.Worker;
  window.Worker=class extends NativeWorker{
   constructor(url:string|URL,options?:WorkerOptions){
    super(url,options);
    if(String(url).includes('oilNib.worker'))nibWorkers++;
   }
  };
  const load=(p:string)=>import(p);
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {newProject}=await load('/src/core/model.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const c=document.createElement('canvas');c.style.cssText='position:fixed;inset:0;width:1000px;height:650px;z-index:2147483647;touch-action:none';document.body.append(c);
  const e=new StudioEngine(c,new DocumentStore(newProject('Highlight pen',1920,1080)),()=>{});
  c.style.zIndex='2147483647';
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));e.setView({x:0,y:0,zoom:1,rotation:0});e.setInput('brush',{...stockPresets.find((p:any)=>p.id==='oil-highlight').settings,size:67,color:'#d82220'});
  const w=e.blendWorker,receive=w.receive.bind(w),queue:any[]=[];let hold=false,trusted=0,required=0,missing=0;
  c.addEventListener('pointerdown',ev=>{if(ev.isTrusted&&ev.pointerType==='pen')trusted++;});
  w.receive=(r:any)=>hold?queue.push(r):receive(r);
  const visible=(row:number,x=725)=>{const d=c.getContext('2d')!.getImageData(x,146+row*130,10,8).data;return d.some((v,i)=>i%4===0&&v>d[i+1]+40);};
  const burst=(y:number)=>{
   // Match the sample count of a long, coalesced tablet stroke without
   // waiting for a thousand browser automation round trips.
   const move=(x:number)=>new PointerEvent('pointermove',{pointerId:e.pointerId,
    pointerType:'pen',isPrimary:true,buttons:1,pressure:.85,clientX:x,clientY:y});
   const last=move(760);
   Object.defineProperty(last,'getCoalescedEvents',{value:()=>Array.from({length:1100},(_,i)=>move(101+i*.598))});
   c.dispatchEvent(last);
  };
  let active=true;
  const sample=()=>{if(!active)return;for(let i=0;i<required;i++)if(!visible(i)||i===1&&!visible(i,150))missing++;requestAnimationFrame(sample);};requestAnimationFrame(sample);
  (window as any).probe={burst,hold:()=>hold=true,visible,require:(n:number)=>{required=n;hold=true;},drain:async()=>{hold=false;queue.splice(0).forEach(receive);await e.renderer.whenSettled();await new Promise(requestAnimationFrame);active=false;return {missing,trusted,nibWorkers};}};
 });
 const cdp=await page.context().newCDPSession(page);
 const send=(type:'mousePressed'|'mouseMoved'|'mouseReleased',x:number,y:number)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:type==='mouseMoved'?'none':'left',buttons:type==='mouseReleased'?0:1,clickCount:1,force:type==='mouseReleased'?0:.85});
 for(let i=0;i<3;i++){
  const y=150+i*130;await send('mousePressed',100,y);
  if(i)await page.waitForFunction(row=>(window as any).probe.visible(row,96),i,{timeout:3500});
  if(i===1)await page.evaluate(y=>(window as any).probe.burst(y),y);
  else for(let x=115;x<=760;x+=15){await send('mouseMoved',x,y);if(!i&&x===250){await page.waitForTimeout(180);await page.evaluate(()=>(window as any).probe.hold());}}
  await page.waitForFunction(i=>(window as any).probe.visible(i),i,{timeout:3500});
  if(i===1)expect(await page.evaluate(()=>(window as any).probe.visible(1,150))).toBe(true);
  await page.evaluate(n=>(window as any).probe.require(n),i+1);
  await send('mouseReleased',760,y);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 }
 expect(await page.evaluate(()=>(window as any).probe.drain())).toEqual({missing:0,trusted:3,nibWorkers:2});
});

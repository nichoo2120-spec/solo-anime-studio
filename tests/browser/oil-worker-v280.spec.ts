import {expect,test} from '@playwright/test';

test.use({launchOptions:{args:['--disable-gpu','--disable-webgl']}});

test('oil follows the pen while the worker is delayed and commits exact pixels',async({page})=>{
 await page.goto('/');
 const results=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {savedOilPresets:stockPresets}=await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
  const {newProject,activeLayer}=await load('/src/core/model.ts');
  const {DocumentStore}=await load('/src/core/history.ts');
  const {StudioEngine}=await load('/src/engine/StudioEngine.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const preset=stockPresets.find((p:any)=>p.id==='oil-flat');
  const info=brushStrokeMetadata(preset.settings,true);
  const read=(canvas:HTMLCanvasElement)=>canvas.getContext('2d')!.getImageData(0,0,640,360).data;
  const frame=()=>new Promise(requestAnimationFrame);
  const cases=[];
  for(const pickup of [false,true]){
   const canvas=Object.assign(document.createElement('canvas'),{width:640,height:360});
   canvas.style.cssText='position:fixed;left:0;top:0;width:640px;height:360px';
   document.body.append(canvas);
   canvas.setPointerCapture=()=>{};canvas.hasPointerCapture=()=>false;
   const project=newProject('Oil worker',640,360);
   if(pickup)activeLayer(project).operations.push({...info,id:'base-oil',kind:'stroke',tool:'brush',
    pressure:true,response:1,opacity:1,size:170,color:'#bf842b',points:[{x:166,y:75,p:1},{x:166,y:295,p:1}]});
   const store=new DocumentStore(project),engine=new StudioEngine(canvas,store,()=>{});
   const send=(type:string,x:number,p:number)=>canvas.dispatchEvent(new PointerEvent(type,{
    pointerId:6,pointerType:'pen',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,pressure:p,
    clientX:x,clientY:186+Math.sin(x*.016)*22,
   }));
   try{
    engine.setView({x:0,y:0,zoom:1,rotation:0});
    engine.setInput('brush',{...preset.settings,size:150,color:'#a64350'});
    await frame();await frame();
    const before=read(canvas);
    const receive=engine.blendWorker.receive.bind(engine.blendWorker);
    let previews=0,finalReplies=0,hold=true,held:any;
    const replies:string[]=[];
    engine.blendWorker.receive=(reply:any)=>{
     if(hold&&!reply.final&&reply.bitmap){held=reply;return;}
     if(reply.error)replies.push(reply.error);
     if(reply.final)finalReplies++;
     else if(reply.bitmap)previews++;
     receive(reply);
    };
    send('pointerdown',166,pickup?.30:.88);
    const first=read(canvas).some((v,i)=>v!==before[i]);
    for(let i=1;i<=15;i++){send('pointermove',166+i*20,pickup?.30:.88);await frame();}
    const tip=canvas.getContext('2d')!.getImageData(425,180,45,90).data;
    let paintAtTip=false;
    for(let i=0;i<tip.length;i+=4)if(tip[i+2]+15<tip[i]){paintAtTip=true;break;}
    hold=false;
    if(held){engine.blendWorker.receive(held);held=undefined;}
    const deadline=performance.now()+1500;
    while(!previews&&replies.length===0&&performance.now()<deadline)await frame();
    const moving=previews>0;
    send('pointerup',466,0);
    await engine.renderer.whenSettled();
    const current=store.getSnapshot(),layer=activeLayer(current);
    const rendered=read(engine.renderer.get(layer,current));
    const replay=read(new LayerRenderer(false).get(layer,current));
    const different=rendered.reduce((n,v,i)=>n+Number(v!==replay[i]),0);
    engine.historyNavigation('undo');
    const undone=store.getSnapshot();
    const expected=read(new LayerRenderer(false).get(activeLayer(project),project));
    const actual=read(engine.renderer.get(activeLayer(undone),undone));
    cases.push({pickup,first,moving,paintAtTip,replies,finalReplies,different,undo:actual.some((v,i)=>v!==expected[i])});
   }finally{engine.dispose();canvas.remove();}
  }
  return cases;
 });
 for(const row of results){
  expect(row.replies).toEqual([]);
  expect(row.first).toBe(true);
  expect(row.moving).toBe(true);
  if(!row.pickup)expect(row.paintAtTip).toBe(true);
  expect(row.finalReplies).toBe(1);
  expect(row.different).toBe(0);
  expect(row.undo).toBe(false);
 }
});

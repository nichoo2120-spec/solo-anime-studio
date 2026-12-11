import {expect,test} from '@playwright/test';

test('the oil preview fades the join without erasing a turn farther down the path',async({page})=>{
 await page.route(url=>url.pathname==='/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('/');
 const pigment=await page.evaluate(async()=>{
  const load=(path:string)=>import(path);
  const {stockPresets}=await load('/src/core/brushes.ts');
  const preset=stockPresets.find((entry:{id:string})=>entry.id==='oil-flat').settings;
  const points=[[110,100],[130,100],[150,100],[200,100],[225,120],[225,165],[200,195],[145,195],[90,195],[55,195],[32,195]].map(([x,y])=>({x,y,p:.9}));
  const worker=new Worker('/src/engine/oilNib.worker.ts',{type:'module'});
  try{
   const {pixels,region,error}=await new Promise<any>((resolve,reject)=>{
    worker.onmessage=e=>resolve(e.data);
    worker.onerror=()=>reject(Error('The oil preview worker did not start'));
    worker.postMessage({kind:'paint',serial:1,stroke:{...preset,kind:'stroke',tool:'brush',id:'turn',color:'#334d66',size:24,points:[]},
     pointDelta:points,reset:true,from:1,join:2,width:260,height:230,cpuDisplay:true});
   });
   if(error||!pixels||!region)throw Error(error??'No preview pixels');
   const scale=pixels.width/region.width;
   let ink=0;
   for(let y=184;y<=205;y++)for(let x=53;x<=64;x++){
    const px=Math.floor((x-region.x)*scale),py=Math.floor((y-region.y)*pixels.height/region.height);
    if(px>=0&&py>=0&&px<pixels.width&&py<pixels.height&&pixels.data[(py*pixels.width+px)*4+3]>40)ink++;
   }
   return ink;
  }finally{worker.terminate();}
 });
 expect(pigment).toBeGreaterThan(30);
});

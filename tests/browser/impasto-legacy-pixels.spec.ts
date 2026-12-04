import {createHash} from 'node:crypto';
import {chromium,expect,test} from '@playwright/test';

test('historical oil replays byte for byte',async ({baseURL})=>{
 const browser=await chromium.launch({args:['--disable-gpu']});
 try{
 const page=await browser.newPage({baseURL});
 await page.goto('/');
 const bytes=await page.evaluate(async ()=>{
  const load=(p:string)=>import(p);
  const {activeLayer,newProject}=await load('/src/core/model.ts');
  const {savedOilPresets}=await load('/tests/fixtures/saved-oil-presets.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const historical=[],previous=[];
  const project=newProject('Saved gold',322,240),layer=activeLayer(project);
  const presets=savedOilPresets.filter((p:any)=>p.category==='Oil / Impasto');
  for(const p of [...presets,...stockPresets.filter((p:any)=>p.settings.impastoVersion>=24)]){
   const fields={...brushStrokeMetadata(p.settings,true),kind:'stroke',tool:'brush',pressure:true,pressureWidth:true,response:1,opacity:1,size:76};
   const patch={...fields,id:'001',color:'#bd8227',points:[{x:80,y:70,p:1},{x:85,y:171,p:1}]};
   const drag={...fields,id:'002',color:'#2554c8',points:[{x:82,y:105,p:.35},{x:137,y:112,p:.34},{x:187,y:144,p:.4}]};
   for(const version of presets.includes(p)?[5,6]:[25]){
    const saved=JSON.parse(JSON.stringify([patch,drag].map(s=>({...s,impastoVersion:version}))));
    const render=new LayerRenderer(false);
    const canvas=render.get({...layer,operations:saved},project);
    const pixels=canvas.getContext('2d')!.getImageData(0,0,322,240).data;
    (version===25?previous:historical).push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))));
   }
  }
  return {historical,previous};
 });
 const digest=(rows:number[][])=>{
  const hash=createHash('sha256');
  for(const row of rows)hash.update(Buffer.from(row));
  return hash.digest('hex');
 };
 // Captured on published 0.5.282 with Chromium software rasterization.
 expect(digest(bytes.historical)).toBe('d9c74af2159e0f3f2b9b5f7ab445dfa0108a82daced618d2f2928203a99c7bd3');
 expect(digest(bytes.previous)).toBe('b1075c6f6b65b06bd71b30b3a37d46ea103f3d7cb433193ad47523b68b830e5a');
 }finally{await browser.close();}

});

import {createHash} from 'node:crypto';
import {chromium,expect,test} from '@playwright/test';

test('historical oil replays byte for byte',async ({baseURL})=>{
 test.setTimeout(120000);
 const browser=await chromium.launch({args:['--disable-gpu','--disable-webgl']});
 try{
 const page=await browser.newPage({baseURL});
 await page.route(new URL('/',baseURL).href,route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('/');
 const bytes=await page.evaluate(async ()=>{
  const load=(p:string)=>import(p);
  const {activeLayer,newProject}=await load('/src/core/model.ts');
  const {savedOilPresets:stockPresets}=await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const result=[];
  const project=newProject('Saved gold',322,240),layer=activeLayer(project);
  for(const p of stockPresets.filter((p:any)=>p.category==='Oil / Impasto')){
   const fields={...brushStrokeMetadata(p.settings,true),kind:'stroke',tool:'brush',pressure:true,pressureWidth:true,response:1,opacity:1,size:76};
   const patch={...fields,id:'001',color:'#bd8227',points:[{x:80,y:70,p:1},{x:85,y:171,p:1}]};
   const drag={...fields,id:'002',color:'#2554c8',points:[{x:82,y:105,p:.35},{x:137,y:112,p:.34},{x:187,y:144,p:.4}]};
   for(const version of [5,6]){
    const saved=JSON.parse(JSON.stringify([patch,drag].map(s=>({...s,impastoVersion:version}))));
    const render=new LayerRenderer(false);
    const canvas=render.get({...layer,operations:saved},project);
    const pixels=canvas.getContext('2d')!.getImageData(0,0,322,240).data;
    result.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))));
   }
  }
  return result;
 });
 const digest=createHash('sha256');
 for(const row of bytes)digest.update(Buffer.from(row));
 // Reference from 0.5.293 with Chromium CPU lighting (WebGL disabled).
 expect(digest.digest('hex')).toBe('240f9c7c993892c2de3e528af655b684ccd79e3e9022685a74cba07e61f25a4e');
 }finally{await browser.close();}

});

test('saved oil v25 replays byte for byte',async ({baseURL})=>{
 const browser=await chromium.launch({args:['--disable-gpu','--disable-webgl']});
 try{
 const page=await browser.newPage({baseURL});
 await page.route(new URL('/',baseURL).href,route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('/');
 const bytes=await page.evaluate(async ()=>{
  const load=(p:string)=>import(p);
  const {activeLayer,newProject}=await load('/src/core/model.ts');
  const {stockPresets}=await load('/src/core/brushes.ts');
  const {brushStrokeMetadata}=await load('/src/core/paintTips.ts');
  const {LayerRenderer}=await load('/src/engine/renderer.ts');
  const result=[];
  const project=newProject('Saved gold',322,240),layer=activeLayer(project);
  for(const p of stockPresets.filter((p:any)=>p.settings.impastoVersion>=24)){
   const fields={...brushStrokeMetadata(p.settings,true),kind:'stroke',tool:'brush',pressure:true,pressureWidth:true,response:1,opacity:1,size:76};
   const patch={...fields,id:'001',color:'#bd8227',points:[{x:80,y:70,p:1},{x:85,y:171,p:1}]};
   const drag={...fields,id:'002',color:'#2554c8',points:[{x:82,y:105,p:.35},{x:137,y:112,p:.34},{x:187,y:144,p:.4}]};
   const saved=JSON.parse(JSON.stringify([patch,drag].map(s=>({...s,impastoVersion:25}))));
   const canvas=new LayerRenderer(false).get({...layer,operations:saved},project);
   const pixels=canvas.getContext('2d')!.getImageData(0,0,322,240).data;
   result.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))));
  }
  return result;
 });
 const digest=createHash('sha256');
 for(const row of bytes)digest.update(Buffer.from(row));
 // Captured on 0.5.285 with Chromium CPU rasterization.
 expect(digest.digest('hex')).toBe('b1075c6f6b65b06bd71b30b3a37d46ea103f3d7cb433193ad47523b68b830e5a');
 }finally{await browser.close();}

});

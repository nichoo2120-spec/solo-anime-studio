import {expect, test} from '@playwright/test';

test.use({launchOptions:{args:['--disable-gpu']}});

test('new flat oil carries gold relief with fewer sharp changes along the stroke', async ({page}) => {
 await page.goto('/');
 const reports = await page.evaluate(async () => {
  const load = (path:string) => import(path);
  const {activeLayer,newProject} = await load('/src/core/model.ts');
  const {savedOilPresets:stockPresets} = await load('/tests/fixtures/saved-oil-presets.ts');
  const {brushStrokeMetadata} = await load('/src/core/paintTips.ts');
  const {LayerRenderer} = await load('/src/engine/renderer.ts');
  const width=440,height=280,project=newProject('Oil finish',width,height),layer=activeLayer(project);
  const read=(canvas:HTMLCanvasElement)=>canvas.getContext('2d')!.getImageData(0,0,width,height).data;
  const reports=[];
  for(const preset of stockPresets.filter((p:any)=>['oil-flat','oil-bristle'].includes(p.id))){
   const brush={...brushStrokeMetadata(preset.settings,true),kind:'stroke',tool:'brush',
    opacity:1,size:108,pressure:true,pressureWidth:true,response:1};
   const patch={...brush,impastoVersion:16,id:'gold',color:'#bc8126',
    points:[{x:113,y:60,p:1},{x:117,y:220,p:1}]};
   const gesture={...brush,id:'pull',size:172,color:'#2554c8',points:[
    {x:112,y:140,p:.36},{x:154,y:142,p:.36},{x:195,y:149,p:.36},{x:239,y:160,p:.36},
   ]};
   const renderer=new LayerRenderer(false);
   const before={...layer,operations:[patch]};
   const original=read(renderer.getImpastoHeight(before,project));
   const beforeColor=read(renderer.get(before,project));
   const sample=(drag:any)=>{
    const result={...layer,operations:[patch,drag]};
    const image=read(renderer.get(result,project)),height=read(renderer.getImpastoHeight(result,project));
    const fresh=read(new LayerRenderer(false).get(result,project));
    const edges=new Map<number,number>();
    const rows=new Float32Array(height);
    let gold=0,lowered=0,mass=0,originalMass=0,different=0;
    for(let i=0,k=0;k<image.length;i++,k+=4){
     const before=original[k]*original[k+3]/255,after=height[k]*height[k+3]/255;
     mass+=after;originalMass+=before;
     if(before-after>3)lowered++;
     if(!before&&image[k+3]>100&&image[k]>image[k+2]+55)gold++;
     const x=i%width,y=Math.floor(i/width);
     if(!original[k+3]&&!original[k+7]&&x>155&&x<255&&image[k+3]>180&&image[k+7]>180)
      edges.set(i,Math.abs(image[k+1]-image[k+5]));
     if(x>=112&&x<144&&y>85&&y<195&&original[k+3]>230)
      rows[y]+=image[k+1]-beforeColor[k+1];
     for(let c=0;c<4;c++)different+=Number(image[k+c]!==fresh[k+c]);
    }
    let seam=0;
    for(let y=87;y<194;y++)seam=Math.max(seam,Math.abs(rows[y+1]-rows[y-1])/32);
    return {edges,seam,gold,lowered,massError:Math.abs(mass-originalMass)/originalMass,different};
   };
   const {edges:older,...old}=sample({...gesture,impastoVersion:16});
   const {edges:newer,...current}=sample(gesture);
   let oldRoughness=0,roughness=0,count=0;
   for(const [i,value] of newer){
    const prior=older.get(i);
    if(prior===undefined)continue;
    oldRoughness+=prior;roughness+=value;count++;
   }
   reports.push({id:preset.id,version:gesture.impastoVersion,old,current,oldRoughness,roughness,count});
  }
  return reports;
 });
 expect(reports).toHaveLength(2);
 for(const {id,version,old,current,oldRoughness,roughness,count} of reports){
  expect(version,id).toBe(19);
  expect(count,id).toBeGreaterThan(100);
  expect(roughness,id).toBeLessThan(oldRoughness);
  expect(current.seam,id).toBeLessThan(old.seam);
  expect(current.gold,id).toBeGreaterThan(200);
  expect(current.lowered,id).toBeGreaterThan(60);
  expect(current.massError,id).toBeLessThan(.015);
  expect(current.different,id).toBe(0);
 }
});

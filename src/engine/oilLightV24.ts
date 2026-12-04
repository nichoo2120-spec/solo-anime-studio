import type {ImpastoControls} from '../core/impasto';
import type {RasterRegion} from './liveRaster';
import {oilHeightTiles,OilHeightTiles} from './oilHeightTiles';

const surface=()=>document.createElement('canvas');
const vertex=`#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
uniform sampler2D heights;
uniform vec3 color;
uniform vec2 angle;
uniform vec4 options;
uniform ivec2 origin;
uniform int surfaceHeight;
uniform ivec2 extent;
out vec4 outColor;
float h(ivec2 p){return texelFetch(heights,clamp(p,ivec2(0),extent-1),0).r;}
void main(){
 ivec2 p=ivec2(gl_FragCoord.x,float(surfaceHeight)-gl_FragCoord.y);
 vec2 slope=vec2(h(p+ivec2(1,0))-h(p-ivec2(1,0)),h(p+ivec2(0,1))-h(p-ivec2(0,1)));
 vec3 n=normalize(vec3(-slope*3.6,1.));
 float diffuse=clamp(dot(n,vec3(angle*.60,.80))-.80,-.46,.22);
 float wet=pow(max(0.,dot(n,vec3(angle*.316,.949))),mix(9.,42.,options.x));
 float spec=options.y*min(.60,max(0.,wet-.16)*.69);
 float weave=options.z*max(0.,1.-h(p)*3.)*sin(float(p.x+origin.x)*2.1)*sin(float(p.y+origin.y)*2.1)*.075;
 outColor=vec4(mix(color*(1.+diffuse+weave),vec3(1.),spec),1.);
}`;

type Lighting={nx:number;ny:number;gloss:number;specular:number;weave:number};
type Gpu={software:boolean;canvas:HTMLCanvasElement;gl:WebGL2RenderingContext;texture:WebGLTexture;program:WebGLProgram;width:number;height:number;limit:number;uniforms:Record<string,WebGLUniformLocation|null>};
let gpu:Gpu|undefined,fallbackOnly=false,noHardware=false,cpu:HTMLCanvasElement|undefined;
let cpuPixels:ImageData|undefined;
let reliefFloats:Float32Array|undefined;

const maxCachedSlope=63,slopeRange=2*maxCachedSlope+1,slopeOrigin=maxCachedSlope*(slopeRange+1);
const byteHeight=Float32Array.from({length:256},(_,value)=>value/255);
let slopeLighting:{nx:number;ny:number;gloss:number;specular:number;diffuse:Float64Array;specularAmount:Float64Array}|undefined;

// A bare relief bitmap has integer height steps. Adjacent pixels often
// share the same slope, so reuse their lighting before applying the linen.
function lightingForByteSlopes(light:Lighting){
 if(slopeLighting?.nx===light.nx&&slopeLighting.ny===light.ny&&
    slopeLighting.gloss===light.gloss&&slopeLighting.specular===light.specular)return slopeLighting;
 const diffuse=new Float64Array(slopeRange*slopeRange),specularAmount=new Float64Array(diffuse.length);
 specularAmount.fill(NaN);
 return slopeLighting={...light,diffuse,specularAmount};
}
let lastBackend:'webgl2'|'cpu'|undefined;
let currentOilCpu=false;
export function oilHardwareUnavailable(){return noHardware||fallbackOnly||gpu?.software===true;}
export function setCurrentOilCpu(value:boolean){currentOilCpu=value;}
export function oilLightingBackend(){return lastBackend;}
const blankTiles=new OilHeightTiles();

function initGpu(hardwareOnly:boolean){
 const canvas=surface(),gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true,failIfMajorPerformanceCaveat:hardwareOnly});
 if(!gl){
  if(hardwareOnly){noHardware=true;return;}
  throw Error('WebGL2 unavailable');
 }
 const debug=gl.getExtension('WEBGL_debug_renderer_info');
 const renderer=debug?String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)):'';
 const software=/swiftshader|llvmpipe|software rasterizer|microsoft basic render/i.test(renderer);
 if(hardwareOnly&&software){noHardware=true;gl.getExtension('WEBGL_lose_context')?.loseContext();return;}
 const program=gl.createProgram()!;
 for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
  const shader=gl.createShader(kind)!;
  gl.shaderSource(shader,source);
  gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)??'Oil shader failed');
  gl.attachShader(program,shader);
  gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Oil shader could not link');
 const uniforms=Object.fromEntries(['color','angle','options','origin','surfaceHeight','extent'].map(name=>[name,gl.getUniformLocation(program,name)]));
 const texture=gl.createTexture()!;
 gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
 return {canvas,gl,texture,program,uniforms,software,width:0,height:0,limit:gl.getParameter(gl.MAX_TEXTURE_SIZE) as number};
}

function gpuLight(data:Float32Array,w:number,h:number,rgb:number[],light:Lighting,box:RasterRegion,hardwareOnly=false){
 if(fallbackOnly||hardwareOnly&&(noHardware||gpu?.software))return;
 try{
  const rendering=gpu??=initGpu(hardwareOnly);
  if(!rendering)return;
  const {canvas,gl,texture,program,uniforms,limit}=rendering;
  if(gl.isContextLost()||w>limit||h>limit)return;
  if(canvas.width<w)canvas.width=Math.min(limit,Math.ceil(w/128)*128);
  if(canvas.height<h)canvas.height=Math.min(limit,Math.ceil(h/128)*128);
  gl.viewport(0,canvas.height-h,w,h);
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  if(rendering.width<w||rendering.height<h){
   rendering.width=canvas.width;
   rendering.height=canvas.height;
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,rendering.width,rendering.height,0,gl.RED,gl.FLOAT,null);
   if(gl.getError()!==gl.NO_ERROR)throw Error('Oil lighting texture unavailable');
  }
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RED,gl.FLOAT,data);
  gl.uniform3f(uniforms.color,rgb[0]/255,rgb[1]/255,rgb[2]/255);
  gl.uniform2f(uniforms.angle,light.nx,light.ny);
  gl.uniform4f(uniforms.options,light.gloss,light.specular,light.weave,0);
  gl.uniform2i(uniforms.origin,box.x,box.y);
  gl.uniform1i(uniforms.surfaceHeight,canvas.height);
  gl.uniform2i(uniforms.extent,w,h);
  gl.drawArrays(gl.TRIANGLES,0,3);
  lastBackend='webgl2';
  return canvas;
 }catch{if(hardwareOnly)noHardware=true;else fallbackOnly=true;gpu=undefined;}
}

export function warmOilLighting(version?:number){
 if((version??0)>=26&&currentOilCpu)return;
 gpuLight(new Float32Array(1),1,1,[0,0,0],{nx:0,ny:0,gloss:.55,specular:.48,weave:0},{x:0,y:0,width:1,height:1},(version??0)>=25);
}

function cpuLight(heights:Float32Array|Uint8ClampedArray,w:number,h:number,rgb:number[],light:Lighting,box:RasterRegion,mask?:CanvasRenderingContext2D){
 lastBackend='cpu';
 const canvas=mask?.canvas??(cpu??=surface());
 if(canvas.width!==w)canvas.width=w;
 if(canvas.height!==h)canvas.height=h;
 const ctx=mask??canvas.getContext('2d')!;
 if(!mask&&(cpuPixels?.width!==w||cpuPixels.height!==h))cpuPixels=ctx.createImageData(w,h);
 const image=mask?mask.getImageData(0,0,w,h):cpuPixels!;
 const pixels=image.data,exponent=9+33*light.gloss;
 // Below this cutoff the original specular clamp always returns zero.
 const wetCutoff=.159999999**(1/exponent);
 const flatSpec=light.specular*Math.min(.60,Math.max(0,.949**exponent-.16)*.69);
 const [red,green,blue]=rgb;
 const [flatRed,flatGreen,flatBlue]=new Uint8ClampedArray([
  red*(1-flatSpec)+flatSpec*255,green*(1-flatSpec)+flatSpec*255,blue*(1-flatSpec)+flatSpec*255,
 ]);
 const byteRelief=heights instanceof Uint8ClampedArray;
 const stride=byteRelief?4:1,slopeScale=byteRelief?3.6/255:3.6;
 const slopes=byteRelief?lightingForByteSlopes(light):undefined;
 const xWeave=light.weave?Float32Array.from({length:w},(_,x)=>Math.sin((x+box.x)*2.1)*.075):undefined;
 for(let y=0;y<h;y++){
  const row=y*w,above=Math.max(0,y-1)*w,below=Math.min(h-1,y+1)*w;
  const weave=xWeave?Math.sin((y+box.y)*2.1):0;
  for(let x=0;x<w;x++){
   const i=row+x,p=i*4;
   if(mask&&pixels[p+3]===0)continue;
   const right=x===w-1?i:i+1,left=x===0?i:i-1;
   const xSlope=heights[right*stride]-heights[left*stride];
   const ySlope=heights[(below+x)*stride]-heights[(above+x)*stride];
   const grain=xWeave?Math.max(0,1-(byteRelief?byteHeight[heights[p]]:heights[i])*3)*xWeave[x]*weave:0;
   if(xSlope===0&&ySlope===0){
    if(xWeave){
     const intensity=(1+grain)*(1-flatSpec),reflection=flatSpec*255;
     pixels[p]=red*intensity+reflection;
     pixels[p+1]=green*intensity+reflection;
     pixels[p+2]=blue*intensity+reflection;
    }else{
     pixels[p]=flatRed;
     pixels[p+1]=flatGreen;
     pixels[p+2]=flatBlue;
    }
    if(!mask)pixels[p+3]=255;
    continue;
   }
   const key=slopes&&Math.abs(xSlope)<=maxCachedSlope&&Math.abs(ySlope)<=maxCachedSlope
    ?slopeOrigin+ySlope*slopeRange+xSlope:-1;
   let diffuse=0,spec=NaN;
   if(slopes&&key>=0){diffuse=slopes.diffuse[key];spec=slopes.specularAmount[key];}
   if(Number.isNaN(spec)){
    const dx=xSlope*slopeScale,dy=ySlope*slopeScale;
    const inv=1/Math.sqrt(dx*dx+dy*dy+1),tilt=-(dx*light.nx+dy*light.ny);
    diffuse=Math.max(-.46,Math.min(.22,(tilt*.60+.80)*inv-.80));
    const halfVector=(tilt*.316+.949)*inv;
    const wet=halfVector>wetCutoff?halfVector**exponent:0;
    spec=light.specular*Math.min(.60,Math.max(0,wet-.16)*.69);
    if(slopes&&key>=0){slopes.diffuse[key]=diffuse;slopes.specularAmount[key]=spec;}
   }
   const intensity=(1+diffuse+grain)*(1-spec),reflection=spec*255;
   pixels[p]=red*intensity+reflection;
   pixels[p+1]=green*intensity+reflection;
   pixels[p+2]=blue*intensity+reflection;
   if(!mask)pixels[p+3]=255;
  }
 }
 ctx.putImageData(image,0,0);
 return canvas;
}

export function lightOilV24(relief:HTMLCanvasElement,rgb:number[],s:ImpastoControls,box:RasterRegion,base?:HTMLCanvasElement,mask?:CanvasRenderingContext2D){
 const {width:w,height:h}=relief;
 const baseContext=base?.getContext('2d');
 const bytes=relief.getContext('2d')!.getImageData(0,0,w,h).data;
 const angle=(s.oilLight??-135)*Math.PI/180;
 const light={nx:Math.cos(angle),ny:Math.sin(angle),gloss:s.oilGloss??.55,specular:s.oilSpecular??.48,weave:s.oilCanvas?1:0};
 const current=(s.impastoVersion??0)>=26;
 const cpuOnly=current&&(currentOilCpu||oilHardwareUnavailable());
 if(cpuOnly&&!baseContext)return cpuLight(bytes,w,h,rgb,light,box,mask);
 const length=w*h;
 let floats:Float32Array;
 if(baseContext){
  floats=(oilHeightTiles(base!)??blankTiles).read(baseContext,box);
  for(let i=0;i<length;i++)floats[i]+=bytes[i*4]/255;
 }else{
  if(!reliefFloats||reliefFloats.length<length)reliefFloats=new Float32Array(length);
  floats=reliefFloats.subarray(0,length);
  for(let i=0;i<length;i++)floats[i]=bytes[i*4]/255;
 }
 const lit=cpuOnly?undefined:gpuLight(floats,w,h,rgb,light,box,(s.impastoVersion??0)>=25);
 return lit??cpuLight(current&&!baseContext?bytes:floats,w,h,rgb,light,box,current?mask:undefined);
}

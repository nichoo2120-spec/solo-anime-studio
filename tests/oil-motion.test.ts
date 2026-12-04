import {expect,it} from 'vitest';
import {oilFlatLength,oilFlatSpread} from '../src/core/impasto';
import {oilDragHeading} from '../src/engine/oilMotion';

it('the oil bristles spread sideways and flatten under load',()=>{
 expect(oilFlatSpread(.8)).toBeGreaterThan(oilFlatSpread(.2));
 expect(oilFlatLength(.8)).toBeLessThan(oilFlatLength(.2));
});

it('the bristles ease through a turn and follow an intentional reversal',()=>{
 const points=[{x:0,y:0,p:1},{x:10,y:0,p:1},{x:15,y:0,p:1},{x:15,y:6,p:1}];
 const heading=oilDragHeading(points,points[3],2,90,0);
 expect(heading).toBeGreaterThan(Math.PI/3);
 expect(heading).toBeLessThan(Math.PI/2);
 const reverse=oilDragHeading(points,{x:8,y:6,p:1},3,90,heading);
 expect(Math.abs(reverse)).toBeGreaterThan(2.6);
 const jitter=oilDragHeading([{x:0,y:0,p:1}],{x:.1,y:0,p:1},0,100,.8);
 expect(jitter).toBe(.8);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleShift} from '../src/stayAvailability.ts';

test('each home permits departure at the start of a hold and arrival after it',()=>{
  for(let i=0;i<4;i++){
    const blocked=7+i*5;
    assert.equal(sampleShift(i,blocked-2,2),0);
    assert.equal(sampleShift(i,blocked-2,3),undefined);
    assert.equal(sampleShift(i,blocked,1),undefined);
    assert.equal(sampleShift(i,blocked+1,1),undefined);
    assert.equal(sampleShift(i,blocked+2,1),0);
  }
});
test('flexible dates preserve duration and prefer the nearest earlier match on a tie',()=>{
  assert.equal(sampleShift(1,12,2,1),undefined);
  assert.equal(sampleShift(1,12,2,2),-2);
  assert.equal(sampleShift(1,13,2,2),1);
  assert.equal(sampleShift(1,0,13,30),14);
});
test('incomplete, past, and reversed dates cannot be booked',()=>{
  for(const [start,nights] of [[NaN,2],[0,0],[0,-1],[-1,1],[1,NaN]]) {
    assert.equal(sampleShift(0,start,nights),undefined);
  }
});

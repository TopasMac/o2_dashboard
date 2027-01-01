import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesStay,sampleShift} from '../src/stayAvailability.ts';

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

test('suggestions require the exact stay, capacity and minimum beds',()=>{
  const home={index:1,capacity:6,beds:5};
  const plan={start:10,end:12,guests:6,beds:5};
  assert.equal(matchesStay(home,plan),true);
  assert.equal(matchesStay(home,{...plan,end:13}),false);
  assert.equal(matchesStay(home,{...plan,guests:7}),false);
  assert.equal(matchesStay(home,{...plan,beds:6}),false);
});
test('suggestions honor partial selections without requiring a complete trip',()=>{
  const home={index:2,capacity:2,beds:1};
  const empty={start:-1,end:-1,guests:0,beds:0};
  assert.equal(matchesStay(home,empty),true);
  assert.equal(matchesStay(home,{...empty,beds:2}),false);
  assert.equal(matchesStay(home,{...empty,guests:3}),false);
  assert.equal(matchesStay(home,{...empty,start:17}),false);
  assert.equal(matchesStay(home,{...empty,start:16}),true);
});

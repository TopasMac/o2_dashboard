import test from 'node:test';
import assert from 'node:assert/strict';
import { bindShare, propertyURL, selectionURL, setupShare } from '../src/stayShare.ts';

test('ordinary searches preserve all search fields and omit unrelated parameters',()=>{
  const url='https://example.org/stays/?city=Playa+del+Carmen&arrival=2028-02-10&departure=2028-02-15&flexibility=3&count=2&beds=2';
  assert.equal(selectionURL(url+'&extra=test#top',['a']),url);
});

test('shared selections contain only visible homes and never require local hearts',()=>{
  const url='https://example.org/alojamientos/?city=Tulum';
  for(const filter of ['favorites=1','homes=a,b,c','homes=a,b,c&favorites=1']){
    assert.equal(selectionURL(url+'&'+filter,['a','b']),url+'&homes=a%2Cb');
  }
});

test('desktop copy, mobile share, cancellation and manual fallback',async t=>{
  const button={}, message={}, manual={focus(){},select(){}};
  const elements={'.share-stays':button,'.share-message':message,'.share-url':manual};
  const results={querySelector:key=>elements[key],querySelectorAll:()=>[{dataset:{slug:'villa-palma'}}]};
  let mobile=false, copied, shared;
  const platform={
    location:{origin:'https://example.org',href:'https://example.org/stays/?city=Tulum&favorites=1'},
    matchMedia:()=>({matches:mobile}),window:{clearTimeout(){},setTimeout(){}},
    navigator:{share:async data=>{ shared=data.url; },clipboard:{writeText:async url=>{ copied=url; }}}
  };
  for(const [key,value] of Object.entries(platform)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  const update=setupShare(results,true);
  const expected='https://example.org/stays/?city=Tulum&homes=villa-palma';
  await button.onclick();
  assert.equal(copied,expected);
  copied=undefined;
  mobile=true;
  await button.onclick();
  assert.equal(shared,expected);
  const individual={};
  bindShare(individual,message,manual,false,()=>propertyURL('/alojamientos/villa-palma/'));
  await individual.onclick();
  assert.equal(shared,'https://example.org/alojamientos/villa-palma/');
  mobile=false;
  await individual.onclick();
  assert.equal(copied,shared);
  copied=undefined;
  mobile=true;
  navigator.share=async()=>{throw new DOMException('Cancelled','AbortError')};
  await button.onclick();
  assert.equal(copied,undefined);
  navigator.share=undefined;
  navigator.clipboard=undefined;
  await button.onclick();
  assert.equal(manual.value,expected);
  assert.equal(manual.hidden,false);
  update(0);
  assert.equal(button.disabled,true);
  assert.equal(manual.hidden,true);
});

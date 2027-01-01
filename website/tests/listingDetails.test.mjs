import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDetails,parseLocationNotes} from '../src/listingDetails.ts';

test('keeps access restrictions separate from labeled features',()=>{
  const details=parseDetails('🔑 Guests have access to the following amenities:\r\n\r\n<b>Rooftop pool:</b> Swim.\r\n<b>Gym:</b> Lift.\r\n\r\nCloses at 8.');
  assert.equal(details.intro,'');
  assert.deepEqual(details.items.map(item=>item.icon),['pool','gym']);
  assert.equal(details.notes,'Closes at 8.');
});
test('handles Spanish labels and keeps unrecognized amenities',()=>{
  const details=parseDetails('<b>Balcón:</b> Dos sillas.\n<b>Biblioteca</b>: Libros.');
  assert.deepEqual(details.items.map(item=>item.icon),['terrace','check']);
});
test('retains formatted prose without turning bold phrases into labels',()=>{
  const text='<b>Your home</b> is private.\n\nEnjoy your stay.';
  assert.deepEqual(parseDetails(text),{items:[],intro:text,notes:''});
});

test('separates nearby places from other notes in both languages',()=>{
  for(const title of ['Location and surroundings','Ubicación y alrededores']){
    const result=parseLocationNotes('House note.\n📍 <b>'+title+'</b>\n\nTulum.\n<b>Avenida Cobá:</b> Nearby.\n\n<b>Noise</b>\nConstruction.');
    assert.equal(result.intro,'Tulum.');
    assert.deepEqual(result.places,[{label:'Avenida Cobá',description:'Nearby.',icon:'road'}]);
    assert.equal(result.other,'House note.\n\n<b>Noise</b>\nConstruction.');
  }
  assert.equal(parseLocationNotes('No smoking.').other,'No smoking.');
});

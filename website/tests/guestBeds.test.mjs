import test from 'node:test';
import assert from 'node:assert/strict';
import {sleepingLayout} from '../src/guestBeds.ts';

test('counts standard beds and shows the living room sofa separately',()=>{
  const layout={bedroom:2,bathroom:2,half_bath:1};
  const rooms=[{type:'bedroom',beds:{king:1}},{type:'bedroom',beds:{single:2}},{type:'living',beds:{sofa_bed:1}}];
  const result=sleepingLayout(layout,rooms,true);
  assert.equal(result.beds,3);
  assert.equal(result.baths,2.5);
  assert.equal(result.roomLabel,'2 bedrooms');
  assert.deepEqual(result.sleepingAreas,[
    {name:'Bedroom 1',icons:['bed'],description:'1 king bed'},
    {name:'Bedroom 2',icons:['bed','bed'],description:'2 twin beds'},
    {name:'Living room',icons:['sofa'],description:'1 sofa bed'}
  ]);
  assert.deepEqual(sleepingLayout(layout,rooms).sleepingAreas.map(area=>area.description),
    ['1 cama king','2 camas individuales','1 sofá cama']);
});
test('studio groups its beds in one sleeping area and skips empty rooms',()=>{
  const layout={bedroom:0,bathroom:1};
  const rooms=[{type:'studio',beds:{queen:1,sofa_bed:1}},{type:'living',beds:{}}];
  const result=sleepingLayout(layout,rooms,true);
  assert.equal(result.roomLabel,'Studio');
  assert.equal(result.beds,1);
  assert.deepEqual(result.sleepingAreas,[{name:'Sleeping area',icons:['bed','sofa'],description:'1 queen bed, 1 sofa bed'}]);
  assert.equal(sleepingLayout(layout,rooms).roomLabel,'Estudio');
  assert.equal(sleepingLayout(layout,rooms).sleepingAreas[0].name,'Área de descanso');
});

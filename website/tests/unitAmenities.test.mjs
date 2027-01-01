import test from 'node:test';
import assert from 'node:assert/strict';
import {unitAmenities} from '../src/unitAmenities.ts';

for(const en of [true,false]){
  test('eight unit-only highlights match grouped amenities in '+(en?'English':'Spanish'),()=>{
    for(const slug of ['marena-loft','casa-azul','villa-palma','casa-ceiba']){
      const {groups,count,highlights}=unitAmenities(slug,en);
      const items=groups.flatMap(group=>group.items);
      assert.equal(count,new Set(items).size);
      assert.equal(count,items.length);
      assert.equal(highlights.length,8);
      assert.equal(new Set(highlights.map(([,label])=>label)).size,8);
      for(const [icon,label] of highlights) assert.ok(icon && label && items.includes(label));
      assert.doesNotMatch(items.join(' '),/pool|gym|front desk|alberca|gimnasio|recepción/i);
    }
  });
}

import { adjust } from './enhance';

function image(r, g = r, b = r) {
  return { width: 4, height: 3, data: new Uint8ClampedArray(Array(12).fill([r,g,b,255]).flat()) };
}

test('neutral settings are byte-identical and every adjustment starts from source pixels', () => {
  const source = image(40,70,110);
  source.data[3] = 100;
  const original = source.data.slice();
  expect(adjust(source)).toEqual(original);
  const result = adjust(source, { exposure: 60, shadows: 25 });
  expect(result[0]).toBeGreaterThan(original[0]);
  expect(result[3]).toEqual(100);
  expect(adjust(source, { exposure: 60, shadows: 25 })).toEqual(result);
  expect(source.data).toEqual(original);
});

test('legacy settings smooth small differences and sharpen edges', () => {
  const source = image(100);
  source.data[20] = 106;
  expect(adjust(source, { noise: 40 })[20]).toBeLessThan(106);
  source.data[20] = 140;
  expect(adjust(source, { sharpness: 40 })[20]).toBeGreaterThan(140);
  expect(adjust(image(40), { lens: 8, angle: -50 })).toEqual(image(40).data);
});

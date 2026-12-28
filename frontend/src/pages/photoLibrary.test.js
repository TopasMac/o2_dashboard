import { downloadPhoto, uploadPhoto } from './photoLibrary';
import { renderCopy } from './unitOverview/enhance';

jest.mock('./unitOverview/enhance', () => ({ renderCopy: jest.fn() }));

const originalFetch = global.fetch;
const originalURL = URL.createObjectURL;
afterEach(() => {
  global.fetch = originalFetch;
  URL.createObjectURL = originalURL;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('uploads preserve the original filename separately from the raw bytes', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  const file = new File(['test'], 'Cámara 01 #5.JPG', { type: 'image/jpeg' });
  await uploadPhoto('/album?roomId=1', file);
  expect(fetch).toHaveBeenCalledWith('/album?roomId=1', expect.objectContaining({
    method: 'POST', body: file,
    headers: expect.objectContaining({ 'X-Upload-Filename': 'C%C3%A1mara%2001%20%235.JPG' }),
  }));
});

test('original and enhanced downloads use the server’s current room and sequence', async () => {
  jest.useFakeTimers();
  const original = new Blob(['original']);
  const enhanced = new Blob(['enhanced']);
  renderCopy.mockResolvedValue(enhanced);
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, headers: new Headers({ 'Content-Disposition': 'attachment; filename="5aLia_13_Bedroom_1_02.jpg"' }),
    blob: async () => original,
  });
  URL.createObjectURL = jest.fn(() => 'blob:download');
  const names = [];
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { names.push(this.download); });
  await downloadPhoto('/album/photo');
  expect(renderCopy).not.toHaveBeenCalled();
  await downloadPhoto('/album/photo', { exposure: 10 });
  expect(names).toEqual(['5aLia_13_Bedroom_1_02.jpg', '5aLia_13_Bedroom_1_02_enhanced.png']);
  expect(URL.createObjectURL.mock.calls[0][0]).toBe(original);
  expect(URL.createObjectURL.mock.calls[1][0]).toBe(enhanced);
});

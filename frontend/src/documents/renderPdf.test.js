import pdfMake from 'pdfmake/build/pdfmake';
import { renderPdf } from './renderPdf';

jest.mock('pdfmake/build/pdfmake', () => ({ createPdf: jest.fn() }));
const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

test('loads only bundled assets and passes fonts to this PDF without changing pdfmake defaults', async () => {
  const output = new Blob(['%PDF-example'], { type: 'application/pdf' });
  global.fetch = jest.fn(async () => ({ ok: true, blob: async () => new Blob(['asset'], { type: 'image/png' }) }));
  pdfMake.createPdf.mockReturnValue({ getBlob: done => done(output) });
  const definition = { content: ['Example'] };
  await expect(renderPdf(definition)).resolves.toBe(output);
  expect(global.fetch).toHaveBeenCalledTimes(3);
  const [doc, , fonts, files] = pdfMake.createPdf.mock.calls[0];
  expect(doc.images.hausin).toMatch(/^data:image\/png;base64,/);
  expect(files[fonts.Inter.normal]).toBe(btoa('asset'));
  expect(files[fonts.Inter.bold]).toBe(btoa('asset'));
  expect(definition.images).toBeUndefined();
  expect(pdfMake.vfs).toBeUndefined();
  expect(pdfMake.fonts).toBeUndefined();
});

test('a missing local asset stops generation before producing a replacement', async () => {
  global.fetch = jest.fn(async () => ({ ok: false }));
  await expect(renderPdf({})).rejects.toThrow('PDF asset unavailable');
  expect(pdfMake.createPdf).not.toHaveBeenCalled();
});

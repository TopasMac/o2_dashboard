import pdfMake from 'pdfmake/build/pdfmake';
import regular from '@fontsource/inter/files/inter-latin-400-normal.woff';
import semibold from '@fontsource/inter/files/inter-latin-600-normal.woff';
import logo from './hausin.png';

async function dataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('PDF asset unavailable');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

export function renderPdf(definition) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('PDF generation timed out')), 30000);
    Promise.all([regular, semibold, logo].map(dataUrl)).then(([normal, bold, image]) => {
      const fonts = { Inter: { normal: 'Regular.woff', bold: 'Semibold.woff' } };
      const files = { 'Regular.woff': normal.split(',')[1], 'Semibold.woff': bold.split(',')[1] };
      pdfMake.createPdf({ ...definition, images: { hausin: image } }, undefined, fonts, files)
        .getBlob(blob => { clearTimeout(timer); resolve(blob); });
    }).catch(error => { clearTimeout(timer); reject(error); });
  });
}

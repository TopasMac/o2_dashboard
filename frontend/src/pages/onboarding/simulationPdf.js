import { colors, documentFrame, equalColumns, right } from '../../documents/hausinPdf';
import { renderPdf } from '../../documents/renderPdf';
import { simulationRooms } from './simulation';
import { equipmentGuide } from './equipmentGuidePdf';
import { costEstimate } from './costEstimatePdf';

export function simulationDocument(draft, catalog, language, quote, date = new Date()) {
  const es = language === 'es';
  const reference = draft.name.trim();
  const title = quote
    ? (es ? 'Presupuesto inicial' : 'Onboarding cost estimate')
    : (es ? 'Guía de equipamiento' : 'Property equipment guide');
  const client = draft.client_name?.trim();
  const prepared = client ? (es ? 'Preparado para ' : 'Prepared for ') + client : '';
  const property = { text: reference, fontSize: 18, bold: true, color: colors.teal };
  const footer = quote ? (es ? 'HausIn  ·  Administración de propiedades' : 'HausIn  ·  Property Management')
    : es ? 'Estimación preliminar para el propietario. Se excluyen los artículos que proporciona HausIn.'
      : 'Preliminary estimate for the owner. Items supplied by HausIn are excluded.';
  const content = quote ? costEstimate(draft.layout, quote, es, property, prepared) : [
    equalColumns([property, { ...right(prepared), fontSize: 9, color: colors.muted, margin: [0, 8, 0, 0] }], 12),
    ...equipmentGuide(draft, simulationRooms(draft, catalog, language), es),
  ];
  return documentFrame({ title, reference, language, date, footer, content });
}

export function renderSimulation(draft, catalog, language, quote) {
  return renderPdf(simulationDocument(draft, catalog, language, quote));
}

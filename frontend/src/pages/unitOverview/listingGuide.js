const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function copyButton(label, value) {
  return `<button type="button" aria-label="Copy ${escape(label)}" ${value ? '' : 'disabled'} style="vertical-align:middle">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="8" y="8" width="13" height="14" rx="2"/><path d="M16 5V2H3v14h2"/>
          </svg>
        </button>`;
}

// IDs 0–8 are persisted by released guides. Never derive an ID from display order.
const fieldIds = {
  Title: 0, 'Listing description': 1, 'Your property': 2, 'Guest access': 3,
  'Other details to note': 4, 'Custom link': 5, 'House Rules': 6, 'Arrival guide': 7,
  'Common area code': 8, 'Interaction with guests': 9,
};

export function guideFieldKeys(hasCommonAreaCode) {
  return Object.entries(fieldIds).filter(([label]) => hasCommonAreaCode || label !== 'Common area code')
    .map(([, id]) => 'field:' + id);
}

function check(label) {
  if (!Number.isInteger(fieldIds[label])) throw new Error('Unknown guide field ' + label);
  return `<input type="checkbox" data-guide-check="${fieldIds[label]}" aria-label="Mark ${escape(label)} complete">`;
}

function copyField(label, value, hidden = false, track = false) {
  const display = label === 'Custom link' && value
    ? 'https://airbnb.com/h/<span data-copy>' + escape(value.split('/').pop()) + '</span>'
    : escape(value || 'Missing');
  return `<div>${track ? check(label) : ''}<strong>${escape(label)}</strong>${copyButton(label, value)}<p${hidden ? ' hidden' : ''}>${display}</p></div>`;
}

export function addGuideTabs(html, guide, progressScope = '') {
  const labels = { listing: 'Listing info', rules: 'House Rules', arrival: 'Arrival guide', photos: 'Photos' };
  const tabs = Object.entries(labels).map(([key, label]) =>
    `<button type="button" data-panel="${key}">${label}</button>`).join('');
  const panels = ['listing', 'rules', 'arrival'].map(key => {
    const summary = key === 'rules' ? `<section style="display:flex;justify-content:space-between;gap:16px;overflow-x:auto;white-space:nowrap">
      ${guide.standard.map(([label, value]) => `<div><strong>${escape(label)}</strong><br>${escape(value)}</div>`).join('')}
    </section>` : '';
    if (key === 'rules') {
      const actions = guide.rules.map(([label, value]) => copyField(label, value, true)).join('');
      return `<div id="rules" hidden><h1>${check('House Rules')} House Rules</h1>${summary}
        <section style="display:grid;grid-template-columns:repeat(3,minmax(max-content,1fr));gap:16px;overflow-x:auto">${actions}</section></div>`;
    }
    const arrival = key === 'arrival' ? Object.fromEntries(guide.arrival) : null;
    const fields = guide[key].map(([label, value]) => {
      if (arrival && label === 'Check-in window') {
        return `<div style="display:flex;gap:32px;margin-bottom:16px;overflow-x:auto;white-space:nowrap">
          <div><strong>Check-in window</strong> ${escape(value)}</div>
          <div><strong>Checkout</strong> ${escape(arrival.Checkout)}</div></div>`;
      }
      if (arrival && label === 'Checkout') return '';
      if (arrival && label === 'Directions') return `<div style="margin-bottom:16px">${copyField(label, value, true)}</div>`;
      if (arrival && label === 'Check-in method') {
        const text = arrival['Check-in instructions'];
        return `<div><strong>Check-in method</strong> · ${escape(value || 'Missing')}${copyButton('check-in instructions', text)}<p>${escape(text || 'Missing check-in instructions')}</p></div>`;
      }
      if (arrival && label === 'Check-in instructions') return '';
      if (arrival && label === 'Wi-Fi network name') {
        return `<div style="display:grid;grid-template-columns:fit-content(45%) minmax(0,1fr);gap:12px">
          ${copyField(label, value)}${copyField('Wi-Fi password', arrival['Wi-Fi password'])}</div>`;
      }
      if (arrival && label === 'Wi-Fi password') return '';
      if (arrival && label === 'House manual') return copyField(label, value, true);
      return copyField(label, value, false, true);
    }).join('');
    return `<div id="${key}" hidden><h1>${arrival ? check(labels[key]) + ' ' : ''}${labels[key]}</h1>${summary}<section>${fields}</section></div>`;
  }).join('');
  const marker = '<!--listing-tabs-->';
  if (!html.includes(marker)) throw new Error('Refresh the dashboard to export the current guide.');
  return html.replace('Progress is saved in this browser for this guide.', '')
    .replace(marker, () => `<small>Private · Admin use only. Contains access codes and Wi-Fi details.</small>
    <nav aria-label="Guide sections" data-progress-scope="${progressScope}">${tabs}</nav>${panels}`);
}

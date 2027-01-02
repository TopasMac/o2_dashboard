import React, { useState } from 'react';
import { Alert, Autocomplete, TextField } from '@mui/material';
import api from '../../api';
import { blankSimulation } from './assessment';
import { simulationBeds } from './simulation';

export default function CostSource({ units, records, busy, setBusy, copy }) {
  const [notice, setNotice] = useState('');
  const options = [
    ...records.map(row => ({
      row, label: [row.client_name, row.name, row.cost_simulation ? 'Onboarding Cost' : row.simulation_language ? 'Equipment guide' : 'Onboarding'].filter(Boolean).join(' · '),
    })),
    ...units.map(unit => ({ unit, label: 'Unit · ' + unit.name })),
  ];

  async function select(source) {
    if (!source) return;
    setNotice('');
    setBusy('copy');
    try {
      const row = source.row || (await api.get('/api/admin/unit-amenities/layout/' + source.unit.id)).data;
      if (!row.layout) return setNotice('No layout available. Enter the details manually.');
      if (row.state === 'suggested') setNotice('Review the suggested configuration before generating a PDF.');
      const layout = Object.fromEntries(Object.keys(blankSimulation.layout).map(key => [key, row.layout[key] ?? null]));
      copy({
        cost_source_id: source.row && !row.cost_simulation && !row.cost_source_id && !records.some(r => r.cost_source_id === row.id)
          ? row.id : undefined,
        name: source.unit?.name ?? row.name, layout, beds: simulationBeds(row.beds || {}),
        ...(row.simulation_language && { client_name: row.client_name, email: row.email, phone: row.phone }),
      }, row.simulation_language);
    } catch {
      setNotice('Could not copy the configuration. Try again or enter it manually.');
    } finally {
      setBusy(null);
    }
  }

  return <>
    <Autocomplete size="small" disabled={busy} options={options} value={null}
      getOptionKey={option => option.unit ? 'unit-' + option.unit.id : 'record-' + option.row.id}
      onChange={(_, source) => select(source)}
      renderInput={params => <TextField {...params} label="Copy configuration from" placeholder="Search client, property or unit"
        helperText="Optional. Copies the layout and any simulation contact details into this new estimate." />} />
    {notice && <Alert severity="warning">{notice}</Alert>}
  </>;
}

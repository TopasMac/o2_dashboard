import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import HomeWorkOutlinedIcon from '@mui/icons-material/HomeWorkOutlined';
import api from '../api';
import PageScaffoldTable from '../components/layout/PageScaffoldTable';
import TableLite from '../components/layout/TableLite';
import TableLiteTwoLineCell from '../components/layout/TableLiteTwoLineCell';
import { formatDateCancun } from '../utils/dateTimeCancun';
import TableViewTitle from '../components/layout/TableViewTitle';
import TableToolbar from '../components/layout/TableToolbar';
import { unitType } from './unitOverview/layoutFields';
import { blankAssessment, blankSimulation, missingDetails } from './onboarding/assessment';
import { simulationBeds } from './onboarding/simulation';
import CostBreakdown from './onboarding/CostBreakdown';
import CostSource from './onboarding/CostSource';
import { estimate, EstimateError, photographyCents } from './onboarding/estimate';
import LayoutForm from './onboarding/LayoutForm';
import Essentials from './onboarding/Essentials';

const path = '/api/admin/onboarding';
const primary = theme => ({ bgcolor: theme.hausin.colors.primaryTeal, height: theme.hausin.controls.height });
const columns = [
  { accessor: 'name', header: 'Property reference', width: 260 },
  { accessor: row => unitType(row.layout.bedroom), header: 'Unit type', width: 110 },
  { accessor: row => row.layout.pax ?? '—', header: 'Guests', width: 85 },
  { accessor: row => row.layout.bathroom ?? '—', header: 'Full baths', width: 105 },
  { accessor: row => row.layout.half_bath ?? '—', header: 'Half baths', width: 105 },
  { accessor: row => missingDetails(row).length ? 'Draft' : 'Ready for essentials',
    header: 'Layout status', width: 170 },
];

function SimulationDetails({ main, sub }) {
  return <Box title={[main, sub].filter(Boolean).join(' · ')}
    sx={{ '& .o2-cell-primary, & .o2-cell-meta': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }}>
    <TableLiteTwoLineCell className="o2-cell-two-line--hausin" main={main} sub={sub} />
  </Box>;
}

function baths({ bathroom, half_bath: half }) {
  if (bathroom == null && half == null) return '—';
  return [bathroom != null && bathroom + ' Full', half > 0 && half + ' Half'].filter(Boolean).join(' · ') || '—';
}

function simulationRows(records, matches) {
  // Records arrive newest first. Keep the pair in the position of its latest edit.
  const simulations = new Map(records.filter(r => r.simulation_language).map(r => [r.id, r]));
  const partners = new Map();
  for (const report of simulations.values()) {
    const source = simulations.get(report.cost_source_id);
    if (source) {
      partners.set(source.id, report);
      partners.set(report.id, source);
    }
  }
  const rows = new Map();
  for (const record of simulations.values()) {
    const guide = record.cost_simulation ? partners.get(record.id) : record;
    const cost = record.cost_simulation ? record : partners.get(record.id);
    const primary = guide || cost;
    if (rows.has(primary.id) || ![guide, cost].some(r => r && matches(r))) continue;
    rows.set(primary.id, { ...primary, updated_at: record.updated_at, guide, cost });
  }
  return [...rows.values()];
}

function newReport(source, cost) {
  return {
    ...blankSimulation, cost_simulation: cost, cost_source_id: source.id, name: source.name,
    layout: source.layout, beds: simulationBeds(source.beds),
    ...(source.simulation_language && { client_name: source.client_name, email: source.email, phone: source.phone,
      simulation_language: source.simulation_language }),
  };
}

function pdfColumn(header, accessor, openGuide, select) {
  return { header, accessor, width: 148, align: 'center', render: (report, row) => {
    const hasPdf = !!report?.pdf_revision;
    const previous = hasPdf && report.pdf_revision !== report.revision;
    const action = !hasPdf ? 'Create ' : previous ? 'Preview previous ' : 'Preview ';
    const label = action + header + ' PDF for ' + (report?.name || row.name);
    return <Tooltip title={label}>
      <IconButton size="small" aria-label={label}
        sx={theme => ({ color: previous ? theme.hausin.colors.warningAccent : theme.hausin.colors.primaryTeal })}
        onClick={event => {
          event.stopPropagation();
          if (hasPdf) openGuide(report);
          else select(report || newReport(row.guide || row.cost, accessor === 'cost'));
        }}>
        {hasPdf ? <PictureAsPdfOutlinedIcon fontSize="small" /> : <AddIcon fontSize="small" />}
      </IconButton>
    </Tooltip>;
  } };
}

const simulationColumns = (openGuide, select) => [
  { accessor: 'updated_at', header: 'Last updated', width: 120, render: value => formatDateCancun(value) },
  { accessor: 'name', header: 'Client / Property', width: 245, render: (name, row) => (
    <SimulationDetails main={(row.client_name || '—') + ' · ' + (row.simulation_language === 'es' ? 'Esp' : 'Eng')} sub={name} />
  ) },
  { accessor: 'email', header: 'Contacts', width: 245, render: (email, row) => (
    <SimulationDetails main={email || row.phone || '—'} sub={email && row.phone ? row.phone : ''} />
  ) },
  { header: 'Unit type / Guests', width: 170, accessor: ({ layout }) => {
    const guests = layout.pax == null ? '—' : layout.pax + (layout.pax === 1 ? ' guest' : ' guests');
    return unitType(layout.bedroom) + ' · ' + guests;
  } },
  { header: 'Baths', width: 145, accessor: row => baths(row.layout) },
  pdfColumn('Equipment Guide', 'guide', openGuide, select),
  pdfColumn('Onboarding Cost', 'cost', openGuide, select),
];

function encodeGuide(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function GuidePreview({ title, url }) {
  // Let the native viewer keep its toolbar while starting with thumbnails collapsed.
  return <Box component="iframe" title={title} src={url + '#navpanes=0&view=FitH'}
    sx={{ width: '100%', height: '100%', border: 0, display: 'block' }} />;
}

function SavedGuide({ row, close }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let objectUrl;
    api.get(path + '/' + row.id + '/pdf', { responseType: 'blob', headers: { Accept: 'application/pdf' } })
      .then(({ data }) => {
        if (!live) return;
        if (data.type !== 'application/pdf') throw new Error('Unexpected response');
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [row.id]);
  return <Dialog open fullWidth maxWidth="lg" onClose={close} aria-labelledby="guide-title"
    PaperProps={{ sx: { height: '92vh' } }}>
    <DialogTitle id="guide-title">{row.name}{row.cost_simulation && ' · Onboarding Cost'}</DialogTitle>
    {row.pdf_revision !== row.revision && <Alert severity="warning">This PDF predates the latest edits.</Alert>}
    <DialogContent dividers sx={{ p: url ? 0 : 2 }}>
      {failed ? <Alert severity="error">Could not load the saved PDF. Close and try again.</Alert>
        : url ? <GuidePreview title={row.cost_simulation ? 'Saved onboarding cost' : 'Saved owner guide'} url={url} />
          : 'Loading PDF…'}
    </DialogContent>
    <DialogActions>
      <Button onClick={close}>Close</Button>
      {url && <Button component="a" href={url} download={(row.cost_simulation ? 'HausIn-cost-' : 'HausIn-guide-') + row.id + '.pdf'}
        variant="contained" sx={primary}>Download PDF</Button>}
    </DialogActions>
  </Dialog>;
}

function downloadGuide(blob, language, cost) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = cost ? (language === 'es' ? 'HausIn-costos.pdf' : 'HausIn-costs.pdf')
    : language === 'es' ? 'HausIn-equipamiento.pdf' : 'HausIn-equipment.pdf';
  // Leave the download URL alive after the preview dialog unmounts.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  link.click();
}

function Assessment({ initial, close, saved, deleted, simulation, records, openCost }) {
  const initialFee = initial.photography_cents == null ? '' : String(initial.photography_cents / 100);
  // Only an initial load or an explicit Retry leaves the result pending.
  const [costLoad, setCostLoad] = useState(null);
  const costData = costLoad?.data;
  const costFailed = costLoad?.failed;
  const loadingCosts = initial.cost_simulation && !costLoad;
  useEffect(() => {
    if (!loadingCosts) return;
    let live = true;
    Promise.all([api.get('/api/admin/unit-amenities'), api.get('/api/admin/unit-amenities/costs')])
      .then(([catalog, prices]) => { if (live) setCostLoad({ data: [catalog.data, prices.data] }); })
      .catch(() => { if (live) setCostLoad({ failed: true }); });
    return () => { live = false; };
  }, [loadingCosts]);
  const [photography, setPhotography] = useState(initialFee);
  const [language, setLanguage] = useState(initial.simulation_language ?? null);
  const [pdf, setPdf] = useState(null);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  const [draft, setDraft] = useState(initial);
  const [catalog, setCatalog] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [discard, setDiscard] = useState(false);
  const update = value => { setDraft(value); setError(''); };
  const unchanged = draft === initial && photography === initialFee && language === (initial.simulation_language ?? null);
  const cancel = () => unchanged ? close() : setDiscard(true);
  const linkedCost = initial.id && records.find(row => row.cost_simulation &&
    (row.cost_source_id === initial.id || initial.cost_source_id === row.id));

  async function deleteSimulation() {
    setBusy('delete');
    setError('');
    try {
      await api.delete(path + '/' + initial.id, { params: { revision: initial.revision } });
      deleted(initial.id);
    } catch (e) {
      setBusy(null);
      setConfirmDelete(false);
      setError(e.response?.data?.error || 'Could not delete the simulation. Please try again.');
    }
  }

  async function run(action) {
    if (action === 'save' && !draft.name.trim()) {
      setPdf(null);
      return setError('Enter a property reference to save.');
    }
    const missing = missingDetails(simulation ? { ...draft, simulation_language: language } : draft);
    if (action !== 'save' && missing.length) {
      const prompt = simulation ? 'Complete these fields for the PDF' : 'Complete these fields to calculate essentials';
      return setError(prompt + ' — ' + missing.join(', ') + '.');
    }
    const fee = photographyCents(photography);
    if (Number.isNaN(fee)) return setError('Enter a non-negative photography amount with up to two decimal places, or leave it blank.');
    const record = { ...draft, name: draft.name.trim(), ...(simulation && { simulation_language: language }),
      ...(draft.cost_simulation && { photography_cents: fee }) };
    if (draft.standard_adjustments?.some(a => !Number.isInteger(a.qty) || a.qty < 0 || a.qty > 9999)) {
      return setError('Enter a whole quantity from 0 to 9,999 for each Standard item.');
    }
    if (draft.cost_simulation && draft.requested_items) {
      record.requested_items = [];
      for (const line of draft.requested_items) {
        const { item_id, qty } = line;
        const price = line.priceText == null ? line.quote_cents : photographyCents(line.priceText);
        if (!Number.isInteger(qty) || qty < 1 || qty > 9999) return setError('Enter a whole quantity from 1 to 9,999 for each On request item.');
        if (price != null && (!Number.isInteger(price) || price > 2147483647)) return setError('Check On request unit prices. Use up to two decimal places.');
        record.requested_items.push({ item_id, qty, ...(price != null && { quote_cents: price }) });
      }
    }
    setBusy(action);
    setError('');
    let blob = pdf?.blob;
    const replaceGuide = action === 'save' && simulation && initial.pdf_revision && !missing.length;
    if ((action !== 'save' || replaceGuide) && (!blob || draft.cost_simulation)) {
      try {
        const response = await api.get('/api/admin/unit-amenities');
        if (!simulation) {
          setCatalog(response.data);
        } else {
          const { renderSimulation } = await import('./onboarding/simulationPdf');
          const { layout, beds } = draft;
          if (draft.cost_simulation) {
            const prices = await api.get('/api/admin/unit-amenities/costs');
            // Check fresh references against the displayed estimate before issuing a quote.
            setCostLoad({ data: [response.data, prices.data] });
            const quote = estimate(record, response.data, prices.data, language);
            let displayed;
            try {
              if (costData) displayed = estimate(record, ...costData, language);
            } catch (err) {
              // A previously blocked estimate now has valid prices. Show it for review first.
              if (!(err instanceof EstimateError)) throw err;
            }
            if (!displayed || JSON.stringify(displayed) !== JSON.stringify(quote)) {
              throw new EstimateError('Costs changed. Review the updated estimate before generating the PDF.');
            }
            if (!blob) blob = await renderSimulation(record, response.data, language, quote);
          } else {
            blob = await renderSimulation({ name: draft.name.trim(), client_name: draft.client_name.trim(), layout, beds }, response.data, language);
          }
          if (action === 'preview') setPdf({ blob, url: URL.createObjectURL(blob) });
        }
      } catch (err) {
        setBusy(null);
        if (err instanceof EstimateError) {
          setPdf(null);
          return setError(err.message);
        }
        return setError(simulation ? 'Could not generate the PDF. Check the catalog and try again.' : 'Could not load the amenities catalog. Please try again.');
      }
    }
    if (action !== 'save' && action !== 'generate') return setBusy(null);

    let result;
    try {
      const payload = action === 'generate' || replaceGuide
        ? { ...record, pdf_base64: await encodeGuide(blob) } : record;
      result = draft.id ? await api.put(path + '/' + draft.id, payload) : await api.post(path, payload);
    } catch (e) {
      setBusy(null);
      return setError(e.response?.data?.error || 'Could not save. Please try again.');
    }
    saved({ ...record, ...result.data });
    if (action === 'generate') downloadGuide(blob, language, draft.cost_simulation);
  }

  return <Dialog open maxWidth={pdf ? "lg" : "md"} fullWidth onClose={busy ? undefined : cancel}
    aria-labelledby="assessment-title" PaperProps={{ sx: { height: pdf ? '92vh' : catalog ? '85vh' : 'auto', maxHeight: '92vh' } }}>
    <DialogTitle id="assessment-title">
      {draft.cost_simulation ? 'Onboarding Cost' : simulation ? 'Onboarding simulation' : catalog ? 'Essentials' : initial.id ? 'Edit onboarding' : 'New onboarding'}
      <Typography component="div" variant="body2" color="text.secondary">
        {simulation && initial.pdf_revision
          ? 'Saving a complete simulation replaces the saved PDF. Incomplete drafts keep the previous PDF.'
          : draft.cost_simulation ? 'Enter the client, layout and beds for Standard items. Add On request items below the sleeping arrangements.'
          : simulation ? 'Complete all fields and add beds to each sleeping area to preview or generate a PDF. Generate PDF also saves the simulation.'
          : catalog ? [draft.name.trim(), unitType(draft.layout.bedroom), draft.layout.pax + (draft.layout.pax === 1 ? ' guest' : ' guests')].filter(Boolean).join(' · ')
          : 'Save a draft with a property reference or generate a list without saving. No unit record is required.'}
      </Typography>
    </DialogTitle>
    <DialogContent dividers sx={pdf ? { p: 0 } : undefined} key={catalog ? 'essentials' : 'layout'}>
      {pdf ? <GuidePreview title="Owner guide PDF" url={pdf.url} />
        : catalog ? <Essentials draft={draft} catalog={catalog} update={update} busy={!!busy} /> :
        <Box component="fieldset" disabled={!!busy} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
          {draft.cost_simulation && !initial.id && !initial.cost_source_id && <Box sx={{ pt: 1, mb: 1 }}>
            <CostSource units={costData?.[0].units || []} records={records} busy={!!busy} setBusy={setBusy} copy={(fields, lang) => {
              update({ ...draft, ...fields, standard_adjustments: undefined });
              if (lang) setLanguage(lang);
            }} />
          </Box>}
          <LayoutForm busy={!!busy} draft={draft} update={update} language={language} setLanguage={value => { setLanguage(value); setError(''); }} />
          {draft.cost_simulation && costFailed &&
            <Alert severity="error" action={<Button disabled={!!busy} onClick={() => { setError(''); setCostLoad(null); }}>Retry</Button>}>
              Could not load units and prices. You can still copy a saved simulation.
            </Alert>}
          {draft.cost_simulation && <CostBreakdown draft={draft} data={costData} failed={costFailed} language={language} photography={photography}
            onPhotographyChange={value => { setPhotography(value); setError(''); }}
            update={update} busy={!!busy} />}
        </Box>}
    </DialogContent>
    {error && <Alert severity="error">{error}</Alert>}
    <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
      <Button disabled={!!busy} onClick={cancel}>Close</Button>
      {simulation && initial.id && !pdf && <Button color="error" disabled={!!busy}
        onClick={() => setConfirmDelete(true)}>Delete</Button>}
      {catalog && !initial.id && <TextField size="small" label="Property reference" value={draft.name}
        disabled={!!busy} sx={{ width: 220 }} inputProps={{ maxLength: 120 }}
        onChange={e => update({ ...draft, name: e.target.value })} />}
      {initial.id && !initial.cost_simulation && !pdf && !catalog &&
        <Tooltip title={unchanged ? '' : 'Save your changes before opening the cost report.'}>
          <span><Button disabled={!!busy || !unchanged} variant="outlined" onClick={() => openCost(linkedCost || newReport(initial, true))}>{linkedCost ? 'Edit Onboarding Cost' : 'Create Onboarding Cost'}</Button></span>
        </Tooltip>}
      <Box flex={1} />
      {catalog && <Button disabled={!!busy} onClick={() => { setCatalog(null); setError(''); }}>Edit layout</Button>}
      {simulation && pdf && <Button disabled={!!busy} onClick={() => { setPdf(null); setError(''); }}>
        Edit simulation
      </Button>}
      <Button disabled={!!busy || !!(loadingCosts && initial.pdf_revision)} variant={catalog ? 'contained' : 'outlined'} onClick={() => run('save')} sx={catalog ? primary : undefined}>
        {busy === 'save' ? 'Saving…' : simulation ? (initial.id ? 'Save changes' : 'Save simulation')
          : missingDetails(draft).length ? 'Save draft' : 'Save assessment'}
      </Button>
      {simulation && !pdf && <Button disabled={!!busy || loadingCosts} variant="outlined" onClick={() => run('preview')}>
        {busy === 'preview' ? 'Preparing preview…' : 'Preview PDF'}
      </Button>}
      {!catalog && <Button disabled={!!busy || loadingCosts} variant="contained" sx={primary} onClick={() => run(simulation ? 'generate' : 'essentials')}>
        {simulation ? (busy === 'generate' ? 'Generating PDF…' : 'Generate PDF') : 'Generate essentials'}
      </Button>}
    </DialogActions>
    <Dialog open={confirmDelete} onClose={busy ? undefined : () => setConfirmDelete(false)}
      PaperProps={{ role: 'alertdialog' }} aria-labelledby="delete-title" aria-describedby="delete-description">
      <DialogTitle id="delete-title">Delete simulation?</DialogTitle>
      <DialogContent id="delete-description" sx={{ overflowWrap: 'anywhere' }}>
        This will permanently delete the simulation for <strong>{initial.name}</strong>
        {initial.pdf_revision ? ' and its saved PDF' : ''}. This cannot be undone.
        {linkedCost && ' The separate cost report will be kept.'}
      </DialogContent>
      <DialogActions>
        <Button autoFocus disabled={!!busy} onClick={() => setConfirmDelete(false)}>Cancel</Button>
        <Button color="error" variant="contained" disabled={!!busy} onClick={deleteSimulation}>
          {busy === 'delete' ? 'Deleting…' : 'Delete permanently'}
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog open={discard} onClose={() => setDiscard(false)} aria-labelledby="discard-title">
      <DialogTitle id="discard-title">Discard unsaved changes?</DialogTitle>
      <DialogActions>
        <Button onClick={() => setDiscard(false)}>Keep editing</Button>
        <Button color="error" onClick={close}>Discard changes</Button>
      </DialogActions>
    </Dialog>
  </Dialog>;
}

export default function Onboarding() {
  const [simulation, setSimulation] = useState(false);
  const [records, setRecords] = useState(null);
  const [selected, select] = useState(null);
  const [guide, openGuide] = useState(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setError(false);
    api.get(path).then(response => { if (live) setRecords(response.data.map(row =>
      row.simulation_language ? { ...row, beds: simulationBeds(row.beds) } : row)); })
      .catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [retry]);

  function deleted(id) {
    setRecords(current => current.filter(row => row.id !== id).map(row =>
      row.cost_source_id === id ? { ...row, cost_source_id: null } : row));
    select(null);
  }

  function saved(record) {
    setRecords(current => [record, ...current.filter(row => row.id !== record.id)]);
    if (record.cost_simulation) setSimulation(true);
    setSearch('');
    select(null);
  }

  const query = search.trim().toLowerCase();
  const matches = row => [row.name, row.client_name, row.email, row.phone].some(value => value?.toLowerCase().includes(query));
  const rows = simulation ? simulationRows(records || [], matches)
    : (records || []).filter(row => !row.simulation_language && matches(row));
  const header = <Stack spacing={1}>
    <TableToolbar title={<TableViewTitle icon={HomeWorkOutlinedIcon} title="Property setup"
      views={[[false, 'Onboarding'], [true, 'Simulations']]} value={simulation}
      onChange={next => { setSearch(''); setSimulation(next); }} />} layout="stacked"
      actions={<Stack direction="row" spacing={1}>
        {simulation && <Button variant="outlined" disabled={!records}
          onClick={() => select({ ...blankSimulation, cost_simulation: true })}>+ Onboarding Cost</Button>}
        <Button variant="contained" sx={primary} disabled={!records}
        onClick={() => select(simulation ? blankSimulation : blankAssessment)}>
        {simulation ? '+ New Simulation' : '+ New Onboarding'}
        </Button>
      </Stack>}
      filters={<>
        <TextField size="small" label={simulation ? 'Search property, client or contact' : 'Search property'} sx={{ width: simulation ? 300 : 260 }} value={search} onChange={e => setSearch(e.target.value)} />
        <Button disabled={!search} sx={{ whiteSpace: 'nowrap' }} onClick={() => setSearch('')}>Clear Filters</Button>
      </>} />
    {error && <Alert severity="error" action={<Button onClick={() => setRetry(n => n + 1)}>Retry</Button>}>
      Could not load onboarding assessments.
    </Alert>}
  </Stack>;
  return <PageScaffoldTable title="Onboarding" sectionKey="management" currentPath="/onboarding" tableToolbar stickyHeader={header}>
    <Box display="flex" height="100%" minHeight={0}>
      <TableLite columns={simulation ? simulationColumns(openGuide, select) : columns} rows={rows} height="100%" visualVariant="hausin" clientPagination
        paginationResetKey={String(simulation) + search} loading={!records && !error} onActivateRow={row => select(row.guide || row.cost || row)}
        emptyText={search ? 'No matching properties' : simulation ? 'Start a new simulation to prepare an owner guide.'
          : 'Start a new onboarding to calculate essentials before registering a unit.'} />
    </Box>
    {guide && <SavedGuide row={guide} close={() => openGuide(null)} />}
    {selected && <Assessment key={selected.id ?? 'new'} records={records} openCost={select}
      simulation={!!selected.simulation_language} initial={selected}
      close={() => select(null)} saved={saved} deleted={deleted} />}
  </PageScaffoldTable>;
}

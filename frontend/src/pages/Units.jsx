import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import PropertyWarnings, { usePropertyWarnings } from './PropertyWarnings';
import AppDrawer from '../components/common/AppDrawer';
import UnitNewFormRHF from '../components/forms/UnitNewFormRHF';
import UnitEditFormRHF from '../components/forms/UnitEditFormRHF';
import { toast } from 'react-toastify';
import { ListBulletIcon } from '@heroicons/react/24/solid';
import UnitAccessDrawer from './UnitAccessDrawer';
import TableLite from '../components/layout/TableLite';
import PageScaffold from '../components/layout/PageScaffold';
import { Autocomplete, Box, Button, LinearProgress, MenuItem, Stack, TextField, Tooltip, useTheme } from '@mui/material';
import { CheckCircleOutline } from '@mui/icons-material';
import TableToolbar from '../components/layout/TableToolbar';
import PropertyThumbnail from './PropertyThumbnail';
import { api as media } from './photoLibrary';
import { remote } from './ListingDraftStore';
import { coverLayer } from './unitOverview/airbnbCover';
import { checklistState, guideTotals } from './unitOverview/listingChecklist';

const initial = { query: '', client: '', status: 'Active', type: '', connection: '', setup: '', service: '', alert: '' };
const services = ['CFE', 'HOA', 'Water', 'Internet'];
const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const button = { background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0, textAlign: 'left' };
const overview = id => '/units/' + id + '/overview';

function progress(unit, summary) {
  if (!summary) return null;
  try {
    const saved = remote ? summary.saved : JSON.parse(localStorage.getItem('hausin:listing:v1:checklist:' + unit.id) || '{}');
    const keys = summary.photoIds.map(id => 'photo:' + id);
    if (summary.main && (remote ? summary.branded : coverLayer(unit.id))) keys.push('cover:' + summary.main);
    const guide = guideTotals(keys, summary.checks, summary.hasCommonAreaCode);
    return checklistState(saved, summary.setup, unit.cleaning_fee, guide);
  } catch {
    return null;
  }
}

function Setup({ unit }) {
  if (!unit.progress) return <span title="Setup unavailable">—</span>;
  const { done, total, guide } = unit.progress;
  return <Tooltip title={'Listing Guide · ' + guide.done + '/' + guide.total + ' tasks'} arrow>
    <Stack component={Link} to={overview(unit.id) + '?tab=airbnb'} gap={0.5}
      aria-label={'Airbnb setup ' + done + ' of ' + total} sx={{ color: 'inherit', textDecoration: 'none', fontSize: 12 }}>
      <Stack direction="row" alignItems="center" gap={0.5}>
      <LinearProgress variant="determinate" value={100 * done / total} aria-label="Setup progress"
        sx={{ height: 7, borderRadius: 3, flex: 1, bgcolor: '#e4edec',
          '& .MuiLinearProgress-bar': { bgcolor: theme => theme.hausin.colors.primaryTeal } }} />
      {done === total && <CheckCircleOutline color="success" sx={{ fontSize: 16 }} />}
      </Stack>
      {done}/{total}
    </Stack>
  </Tooltip>;
}

function matches(u, f) {
  const p = u.progress;
  if (f.query && ![u.unit_name, u.city, u.condo_name, u.listing_name].join(' ').toLowerCase().includes(f.query.trim().toLowerCase())) return false;
  if (f.client && !u.client_name?.toLowerCase().includes(f.client.toLowerCase())) return false;
  if (f.type && f.type !== u.type) return false;
  if (f.connection && f.connection !== u.connection && f.connection !== u.host_type) return false;
  if (f.service && !u.services.includes(f.service)) return false;
  if (f.setup && (!p || !({
    'Not started': !p.done, 'In progress': p.done > 0 && p.done < p.total,
    Complete: p.done === p.total, 'Guide not started': !p.guide.done,
  })[f.setup])) return false;
  if (f.alert && (!u.warning || !(f.alert === 'Missing photos' ? u.warning.areas : u.warning.sections.length))) return false;
  return true;
}

const Units = ({ canManage = false }) => {
  const navigate = useNavigate();
  const { colors, controls } = useTheme().hausin;
  const [isAddOpen, setIsAddOpen] = React.useState(false);
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = React.useState(false);
  const [selectedUnitId, setSelectedUnitId] = React.useState(null);
  const [rows, setRows] = React.useState([]);
  const warnings = usePropertyWarnings('unit', rows, canManage);
  const [summaries, setSummaries] = React.useState({});
  const [filters, setFilters] = React.useState(initial);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [revision, refresh] = React.useReducer(n => n + 1, 0);
  const set = (key, value) => setFilters(prev => ({ ...prev, [key]: value }));

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api.get('/api/unit-list', { params: { lifecycle: filters.status.toLowerCase() } }).then(({ data }) => {
      if (!live) return;
      const list = Array.isArray(data) ? data : data.rows || data.items || [];
      setRows([...list].sort((a, b) => (a.unit_name || '').localeCompare(b.unit_name || '', undefined, { sensitivity: 'base' })));
    }).catch(() => {
      if (live) { setRows([]); setError('Failed to load units'); }
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [filters.status, revision]);

  React.useEffect(() => {
    if (!canManage || !rows.length) return;
    let live = true;
    api.get(media + '/unit/table-summary').then(({ data }) => {
      if (live) setSummaries(data);
    }).catch(() => { if (live) setSummaries(null); });
    return () => { live = false; };
  }, [rows, canManage]);

  const handleNewUnitSuccess = () => { toast.success('New Unit Created!'); setIsAddOpen(false); refresh(); };
  const handleEditUnitSuccess = () => { toast.success('Unit updated!'); setIsEditOpen(false); refresh(); };
  const options = key => [...new Set(rows.map(row => row[key]).filter(Boolean))].sort();
  const data = React.useMemo(() => rows.map(u => {
    const summary = canManage && summaries?.[u.id];
    const connection = summary ? (summary.setup.private_ical_enabled && summary.setup.airbnb_ical ? 'Connected' : 'Disconnected') : '';
    return { ...u, connection, thumbnail: summary?.thumbnail, thumbnailCondoId: summary?.thumbnailCondoId,
      thumbnailAdjustments: summary?.thumbnailAdjustments, progress: progress(u, summary),
      services: services.filter(name => u[name.toLowerCase()]), warning: warnings?.[u.id] };
  }), [rows, summaries, canManage, warnings]);
  const visible = data.filter(u => matches(u, filters));

  const columns = [
    { header: 'Unit', accessor: 'unit_name', width: 320, render: (_, u) => (
      <Stack direction="row" alignItems="center" gap={1} sx={{ color: colors.primaryTeal }}>
        <button type="button" style={{ ...button, width: 18, flexShrink: 0 }} aria-label={'Open details drawer for ' + u.unit_name}
          onClick={e => { e.stopPropagation(); setSelectedUnitId(u.id); setIsDetailsOpen(true); }}>
          <ListBulletIcon />
        </button>
        {canManage && <PropertyThumbnail owner={u.thumbnailCondoId ? '/condo/' + u.thumbnailCondoId : '/unit/' + u.id}
          thumbnail={u.thumbnail} adjustments={u.thumbnailAdjustments} name={u.unit_name} to={overview(u.id) + '?tab=pictures'} />}
        <Stack sx={{ minWidth: 0, lineHeight: 1.35 }}>
          <button style={{ ...button, ...ellipsis, fontWeight: 600 }} title={u.unit_name} type="button" data-row-action=""
            onClick={() => { setSelectedUnitId(u.id); setIsEditOpen(true); }}>{u.unit_name}</button>
          <Box sx={{ ...ellipsis, color: colors.textSecondary, fontSize: 12 }} title={[u.city, u.condo_name].filter(Boolean).join(' · ')}>
            <button type="button" style={button} data-row-action="" onClick={() => set('query', u.city || '')}>
              {u.city || '—'}
            </button>
            {u.condo_name && <> · <Link style={{ color: 'inherit' }} to={'/condos?focus=' + encodeURIComponent(u.condo_name)}>{u.condo_name}</Link></>}
          </Box>
        </Stack>
      </Stack>
    ) },
    { header: 'Client', accessor: 'client_name', width: 178, render: name => <div style={ellipsis} title={name}>{name || '—'}</div> },
    { header: 'Status', accessor: 'status', width: 122, render: status => {
      const [color, background] = status === 'Active' ? ['#17643c','#def5e7'] : status === 'Onboarding'
        ? ['#885500','#fff1d5'] : [colors.textSecondary,colors.subtle];
      return <span style={{ color, background, borderRadius: 14, padding: '3px 8px', fontSize: 12, fontWeight: 600 }}>{status || '—'}</span>;
    } },
    { header: 'Type', accessor: 'type', width: 100 },
    { header: 'Airbnb listing', accessor: 'listing_name', width: 244, render: (name, u) => <Stack>
      <span style={ellipsis} title={name}>{name || '—'}</span>
      <Box sx={{ fontSize: 12, color: colors.textSecondary }}>
        {u.connection && <><span style={{ color: u.connection === 'Connected' ? colors.primaryTeal : colors.textSecondary, fontWeight: 600 }}>● {u.connection}</span></>}
        {u.host_type && <>{u.connection && ' · '}<button type="button" style={{ ...button, color: colors.primaryTeal }}
          data-row-action="" onClick={() => set('connection', u.host_type)}>{u.host_type}</button></>}
      </Box>
    </Stack> },
    { header: 'Setup', accessor: 'progress', width: 145, render: (_, u) => <Setup unit={u} /> },
    { header: 'Services', accessor: 'services', width: 145, render: items => <Stack sx={{ fontSize: 12 }}>
      <span>{items.slice(0, 2).join(' · ') || '—'}</span>{items.length > 2 && <span>{items.slice(2).join(' · ')}</span>}
    </Stack> },
    { header: 'Alerts', accessor: 'warning', width: 114, render: (_, u) => <PropertyWarnings warnings={warnings} id={u.id} type="unit" /> },
  ];

  function field(key, label, width, choices, placeholder) {
    const props = { size: 'small', value: filters[key], onChange: e => set(key, e.target.value),
      inputProps: { 'aria-label': label }, placeholder, fullWidth: true };
    const all = { type: 'All types', connection: 'All connections', setup: 'All progress', service: 'All services', alert: 'All alerts' };
    return <Box sx={{ width, flexShrink: 0, display: 'grid', gap: 0.5, '& .MuiInputBase-root': { height: controls.height, fontSize: controls.fontSize } }}>
      <Box component="span" sx={{ color: colors.textSecondary, fontWeight: 600, fontSize: 12 }}>{label}</Box>
      {(key === 'client' || key === 'query') ? <Autocomplete freeSolo clearOnBlur={false} size="small" options={choices} inputValue={filters[key]}
        onInputChange={(_, value) => set(key, value)} renderInput={params => <TextField {...params}
          placeholder={placeholder || 'All clients'} inputProps={{ ...params.inputProps, 'aria-label': label }} />} />
        : choices ? <TextField {...props} select SelectProps={{ displayEmpty: true, SelectDisplayProps: { 'aria-label': label } }}>
          {key !== 'status' && <MenuItem value="">{all[key]}</MenuItem>}
          {choices.map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}
        </TextField> : <TextField {...props} />}
    </Box>;
  }
  const toolbar = <TableToolbar title="Units" layout="stacked"
    actions={<Button variant="contained" sx={{ bgcolor: colors.primaryTeal, color: 'white', height: controls.height }}
      onClick={() => setIsAddOpen(true)}>+ Add Unit</Button>}
    filters={<>
      {field('query', 'Unit', 230, options('unit_name'), 'Unit, city, condo or listing')}
      {field('client', 'Client', 180, options('client_name'))}
      {field('status', 'Status', 136, ['Active','Onboarding','Inactive','All'])}
      {field('type', 'Type', 118, options('type'))}
      {field('connection', 'Airbnb', 145, [...(canManage ? ['Connected','Disconnected'] : []), ...options('host_type')])}
      {canManage && field('setup', 'Setup', 165, ['Not started','In progress','Complete','Guide not started'])}
      {field('service', 'Services', 130, services)}
      {canManage && field('alert', 'Alerts', 154, ['Missing info','Missing photos'])}
      <Button variant="outlined" disabled={JSON.stringify(filters) === JSON.stringify(initial)}
        sx={{ height: controls.height, alignSelf: 'flex-end', flexShrink: 0, color: colors.primaryTeal, borderColor: colors.border }} onClick={() => setFilters(initial)}>Clear Filters</Button>
      {canManage && (!summaries || !warnings) && <Button color="warning" onClick={refresh}>Retry unavailable details</Button>}
    </>} />;
  return (
    <PageScaffold title="Units" sectionKey="management" currentPath="/units" layout="table" stickyHeader={toolbar} tableToolbar>
      <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <TableLite columns={columns} rows={visible} loading={loading} error={error} height="100%"
          showHeaderFilters={false} visualVariant="hausin" clientPagination paginationResetKey={JSON.stringify(filters)}
          defaultStringTransform={null} onActivateRow={unit => navigate(overview(unit.id))} />
      </div>
      <AppDrawer
        open={isAddOpen}
        title="Create New Unit"
        formId="unit-new-form"
        onClose={() => setIsAddOpen(false)}
        showActions
      >
        <UnitNewFormRHF onSuccess={handleNewUnitSuccess} />
      </AppDrawer>

      <AppDrawer
        open={isEditOpen}
        title={`Edit ${rows.find(r => r.id === selectedUnitId)?.unit_name || 'Unit'}`}
        formId="unit-edit-form"
        onClose={() => setIsEditOpen(false)}
        showActions
      >
        {selectedUnitId && (
          <UnitEditFormRHF unitId={selectedUnitId} onSuccess={handleEditUnitSuccess} />
        )}
      </AppDrawer>

      <AppDrawer open={isDetailsOpen} hideHeader onClose={() => setIsDetailsOpen(false)}
        contentSx={{ px: 2.5, pb: 2.5, pt: { xs: 2.5, sm: '72px' } }} aria-label="Unit details">
        {isDetailsOpen && selectedUnitId && (
          <UnitAccessDrawer key={selectedUnitId} unitId={selectedUnitId} onClose={() => setIsDetailsOpen(false)} />
        )}
      </AppDrawer>

    </PageScaffold>
  );
};

export default Units;

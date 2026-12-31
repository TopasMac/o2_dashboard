import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Autocomplete, Box, Button, IconButton, MenuItem, Popover, Stack, TextField, Tooltip, useTheme } from '@mui/material';
import { CheckCircleOutline, Close, ContactPhoneOutlined, ErrorOutline, HideImageOutlined, LocationOnOutlined, Schedule } from '@mui/icons-material';
import api from '../api';
import PageScaffold from '../components/layout/PageScaffold';
import TableLite from '../components/layout/TableLite';
import TableToolbar from '../components/layout/TableToolbar';
import PropertyThumbnail from './PropertyThumbnail';
import { api as media } from './photoLibrary';
import CopyValue from './unitOverview/CopyValue';

const initial = { query: '', city: '', active: '', updates: '', alert: '' };
const overview = row => '/condos/' + row.id + '/overview';
const pictures = row => overview(row) + '?tab=pictures';
const unitLabel = unit => unit.unitName?.trim() || String(unit.unitNumber ?? '').trim() || '—';
const link = { color: 'inherit', textDecoration: 'none', fontWeight: 400 };
const inline = { display: 'inline-flex', alignItems: 'center', gap: 0.5, textDecoration: 'none' };
const textButton = { background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' };

function UnitLink({ unit, compact }) {
  return <Link to={'/units/' + unit.id + '/overview'} title={unitLabel(unit)} style={{ ...link, whiteSpace: compact ? 'nowrap' : 'normal', overflowWrap: 'anywhere', overflow: 'hidden', textOverflow: 'ellipsis' }}>{unitLabel(unit)}</Link>;
}

const moreLabel = count => '+' + count + ' more';
const separator = ' · ';

function ActiveUnits({ units, onMore }) {
  const container = React.useRef(null);
  const measure = React.useRef(null);
  const [layout, setLayout] = useState({ first: 0, visible: 0 });
  React.useLayoutEffect(() => {
    const cell = container.current;
    const ruler = measure.current;
    function fit() {
      const width = cell.getBoundingClientRect().width;
      if (!width) return;
      const [gap, ...sizes] = Array.from(ruler.children, el => el.getBoundingClientRect().width);
      let used = 0;
      let first = 0;
      let visible = 0;
      // Fill the first line, then keep the longest second line that fits the overflow link.
      for (let i = 0; i < units.length; i++) {
        const next = Math.min(width, sizes[i]);
        if (used && used + gap + next > width) {
          if (first) break;
          first = i;
          used = 0;
        }
        used += (used ? gap : 0) + next;
        if (!first || i === units.length - 1 || used + gap + sizes[units.length + i] <= width) visible = i + 1;
      }
      setLayout(prev => prev.first === first && prev.visible === visible ? prev : { first, visible });
    }
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(cell);
    observer.observe(ruler);
    return () => observer.disconnect();
  }, [units]);

  const { first, visible } = layout;
  const lines = first ? [units.slice(0, first), units.slice(first, visible)] : [units.slice(0, visible)];
  return <Box ref={container} sx={{ position: 'relative', overflow: 'hidden', color: theme => theme.hausin.colors.primaryTeal, fontWeight: 400 }}>
    <div aria-hidden="true" ref={measure} style={{ position: 'absolute', visibility: 'hidden', width: 'max-content', whiteSpace: 'pre' }}>
      <span>{separator}</span>
      {units.map(unit => <span key={unit.id}>{unitLabel(unit)}</span>)}
      {units.slice(1).map((unit, i) => <span key={'more-' + unit.id}>{moreLabel(units.length - i - 1)}</span>)}
    </div>
    {lines.map((line, i) => <div key={i} style={{ display: 'flex', alignItems: 'center', whiteSpace: 'pre' }}>
      {line.map((unit, j) => <React.Fragment key={unit.id}>{j > 0 && separator}<UnitLink unit={unit} compact /></React.Fragment>)}
      {i === lines.length - 1 && visible < units.length && <>
        {!!line.length && separator}<button style={textButton} onClick={onMore}>{moreLabel(units.length - visible)}</button>
      </>}
    </div>)}
  </Box>;
}

function Contacts({ contacts, manage }) {
  return <Stack spacing={1}>
    {contacts.map(c => <Box key={c.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, overflowWrap: 'anywhere' }}>
      <strong>{c.name || '—'}</strong>
      <Box sx={{ color: 'text.secondary', fontSize: 12 }}>{c.department}</Box>
      {['phone', 'email'].map(key => c[key] && <Stack key={key} direction="row" alignItems="center" justifyContent="space-between">
        <a style={link} href={(key === 'phone' ? 'tel:' : 'mailto:') + c[key]}>{c[key]}</a>
        <CopyValue value={c[key]} label={c.name + ' ' + key} iconOnly />
      </Stack>)}
      {c.notes && <Box sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'pre-wrap' }}>{c.notes}</Box>}
    </Box>)}
    <Button onClick={manage}>Manage contacts</Button>
  </Stack>;
}

function Alerts({ row, summary }) {
  const { sections, empty, missingRooms: rooms } = summary;
  const info = 'Missing information · ' + sections.join(', ');
  const photos = rooms.length ? rooms.length + (rooms.length === 1 ? ' area' : ' areas') + ' missing photos · ' + rooms.join(', ') : 'No active condo photos';
  if (!sections.length && !rooms.length && !empty) return '—';
  return <Stack alignItems="flex-start" spacing={0.5} sx={{ fontSize: 13, whiteSpace: 'normal' }}>
    {!!sections.length && <Tooltip title={info} arrow><Box component={Link} to={overview(row)} aria-label={info} sx={{ ...inline, color: 'error.dark' }}>
      <ErrorOutline sx={{ fontSize: 16 }} />Missing info
    </Box></Tooltip>}
    {(empty || !!rooms.length) && <Tooltip title={photos} arrow><Box component={Link} to={pictures(row)} aria-label={photos} sx={{ ...inline, color: 'warning.dark' }}>
      <HideImageOutlined sx={{ fontSize: 16 }} />
      {rooms.length ? rooms.slice(0, 3).join(' · ') + (rooms.length > 3 ? ' +' + (rooms.length - 3) : '') : 'No photos'}
    </Box></Tooltip>}
  </Stack>;
}

function Updates({ row, units }) {
  if (!units.length) return '—';
  const pending = units.filter(u => u.updates === 'pending');
  const setup = units.filter(u => u.updates === 'initial');
  const title = [pending.length && 'Pending · ' + pending.map(unitLabel).join(', '), setup.length && 'In setup · ' + setup.map(unitLabel).join(', ')].filter(Boolean).join(' / ');
  return <Tooltip title={title || 'Shared photos up to date'} arrow>
    <Box component={Link} to={overview(row)} sx={{ ...inline, color: pending.length ? 'warning.dark' : setup.length ? 'text.secondary' : 'success.dark' }}>
      {pending.length || setup.length ? <Schedule sx={{ fontSize: 17 }} /> : <CheckCircleOutline sx={{ fontSize: 17 }} />}
      {pending.length ? pending.length + ' pending' : setup.length ? setup.length + ' in setup' : 'Up to date'}
    </Box>
  </Tooltip>;
}

export default function CondoTable({ condos, openDrawer }) {
  const { colors, controls } = useTheme().hausin;
  const navigate = useNavigate();
  const location = useLocation();
  const [filters, setFilters] = useState(() => ({ ...initial, query: new URLSearchParams(location.search).get('focus') || '' }));
  const [summary, setSummary] = useState({});
  const [retry, setRetry] = useState(0);
  const [popup, setPopup] = useState(null);
  const close = () => setPopup(null);
  useEffect(() => {
    if (!condos.length) return;
    let live = true;
    setSummary({});
    api.get(media + '/condo/table-summary').then(({ data }) => {
      if (live) setSummary(data);
    }).catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [condos, retry]);

  const visible = condos.filter(row => {
    const s = summary?.[row.id];
    const query = filters.query.trim().toLowerCase();
    if (filters.city && filters.city !== row.city) return false;
    if (query && !row.condoName.toLowerCase().includes(query) && !s?.units.some(u => unitLabel(u).toLowerCase().includes(query) || String(u.unitNumber ?? '').toLowerCase().includes(query))) return false;
    if (filters.active && (!s || (filters.active === '1 unit' ? s.units.length !== 1 : s.units.length < 2))) return false;
    if (filters.updates && !s?.units.some(u => u.updates === filters.updates)) return false;
    if (filters.updates === 'current' && s.units.some(u => u.updates !== 'current')) return false;
    return !filters.alert || (filters.alert === 'Missing info' ? s?.sections.length : s?.empty || s?.areas);
  });
  const show = render => (_, row) => summary?.[row.id] ? render(row, summary[row.id]) : summary ? '…' : '—';
  const columns = [
    { header: 'Condo', accessor: 'condoName', width: 265, render: (_, row) => <Stack direction="row" alignItems="center" gap={1.5}>
      <PropertyThumbnail owner={'/condo/' + row.id} name={row.condoName} to={pictures(row)}
        thumbnail={summary?.[row.id]?.thumbnail} adjustments={summary?.[row.id]?.adjustments} />
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" alignItems="center" gap={0.5} sx={{ color: colors.primaryTeal }}>
          <button style={{ ...textButton, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={row.condoName} onClick={() => openDrawer('edit', row)}>{row.condoName}</button>
          {/^https?:\/\//i.test(row.googleMaps) && <a href={row.googleMaps} target="_blank" rel="noreferrer" aria-label={'Map for ' + row.condoName} style={{ ...link, display: 'flex' }}><LocationOnOutlined sx={{ fontSize: 17 }} /></a>}
        </Stack>
        <Box sx={{ color: colors.textSecondary, fontSize: 12 }}>{row.city}</Box>
      </Box>
    </Stack> },
    { header: 'Active units', accessor: 'units', width: 285, render: show((row, s) => {
      const units = [...s.units].sort((a, b) => unitLabel(a).localeCompare(unitLabel(b), 'en', { numeric: true }));
      return units.length ? <ActiveUnits units={units} onMore={e => setPopup({ anchor: e.currentTarget, row, units })} /> : '—';
    }) },
    { header: 'Main contact', accessor: 'contact', width: 220, render: show((row, s) => <Stack direction="row" alignItems="center" gap={0.5}>
      <IconButton size="small" sx={{ color: colors.primaryTeal }} aria-label={'Contacts for ' + row.condoName}
        onClick={e => setPopup({ anchor: e.currentTarget, row, contacts: s.contacts })}><ContactPhoneOutlined fontSize="small" /></IconButton>
      <Box sx={{ minWidth: 0 }}><Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.contacts[0]?.name || '—'}</Box>
        <Box sx={{ color: colors.textSecondary, fontSize: 12 }}>{s.contacts[0]?.department}</Box></Box>
    </Stack>) },
    { header: 'Shared photos', accessor: 'photoCount', width: 135, render: show((row, s) =>
      <Link style={{ ...link, color: colors.primaryTeal }} to={pictures(row)}>{s.photoCount} {s.photoCount === 1 ? 'photo' : 'photos'}</Link>) },
    { header: 'Airbnb updates', accessor: 'updates', width: 155, render: show((row, s) => <Updates row={row} units={s.units} />) },
    { header: 'Alerts', accessor: 'alerts', width: 235, render: show((row, s) => <Alerts row={row} summary={s} />) },
  ];

  function field(key, label, width, all, options) {
    const change = value => setFilters(prev => ({ ...prev, [key]: value }));
    return <Box sx={{ display: 'grid', width, gap: 0.5, flexShrink: 0, '& .MuiInputBase-root': { height: controls.height, fontSize: controls.fontSize } }}>
      <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: colors.textSecondary }}>{label}</Box>
      {key === 'query' ? <Autocomplete freeSolo size="small" clearOnBlur={false} inputValue={filters.query} options={condos.map(c => c.condoName)}
        onInputChange={(_, value) => change(value)} renderInput={params => <TextField {...params} placeholder={all} inputProps={{ ...params.inputProps, 'aria-label': label }} />} />
        : <TextField select size="small" value={filters[key]} onChange={e => change(e.target.value)}
          SelectProps={{ displayEmpty: true, SelectDisplayProps: { 'aria-label': label } }}>
          <MenuItem value="">{all}</MenuItem>
          {options.map(([value, text]) => <MenuItem key={value} value={value}>{text || value}</MenuItem>)}
        </TextField>}
    </Box>;
  }
  const toolbar = <TableToolbar title="Condos" layout="stacked"
    actions={<Button variant="contained" sx={{ bgcolor: colors.primaryTeal, color: 'white', height: controls.height }} onClick={() => openDrawer('new')}>+ Add Condo</Button>}
    filters={<>
      {field('query', 'Condo', 245, 'Condo, unit name or number')}
      {field('city', 'City', 190, 'All cities', [...new Set(condos.map(c => c.city).filter(Boolean))].sort().map(city => [city]))}
      {field('active', 'Active units', 145, 'All counts', [['1 unit'], ['2+ units']])}
      {field('updates', 'Airbnb updates', 160, 'All updates', [['pending', 'Pending'], ['initial', 'In setup'], ['current', 'Up to date']])}
      {field('alert', 'Alerts', 171, 'All alerts', [['Missing info'], ['Missing photos']])}
      <Button variant="outlined" disabled={!Object.values(filters).some(Boolean)} onClick={() => setFilters(initial)}
        sx={{ height: controls.height, alignSelf: 'flex-end', flexShrink: 0, color: colors.primaryTeal, borderColor: colors.border }}>Clear Filters</Button>
      {!summary && <Button color="warning" onClick={() => setRetry(n => n + 1)}>Retry unavailable details</Button>}
    </>} />;
  return <PageScaffold title="Condos" sectionKey="management" currentPath="/condos" layout="table" stickyHeader={toolbar} tableToolbar>
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      <TableLite columns={columns} rows={visible} height="100%" showHeaderFilters={false} visualVariant="hausin"
        clientPagination paginationResetKey={JSON.stringify(filters)} defaultStringTransform={null} onActivateRow={row => navigate(overview(row))} />
    </div>
    <Popover open={!!popup} anchorEl={popup?.anchor} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
      {popup && <Box sx={{ width: 320, maxWidth: '80vw', p: 2, fontSize: 14 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1}>
          <strong>{popup.row.condoName} · {popup.units ? 'Active units' : 'Contacts'}</strong>
          <IconButton size="small" aria-label="Close" onClick={close}><Close fontSize="small" /></IconButton>
        </Stack>
        {popup.units ? <Stack direction="row" flexWrap="wrap" gap={2} sx={{ color: colors.primaryTeal }}>
          {popup.units.map(unit => <UnitLink key={unit.id} unit={unit} />)}
        </Stack> : <Contacts contacts={popup.contacts} manage={() => { close(); openDrawer('contacts', popup.row); }} />}
      </Box>}
    </Popover>
  </PageScaffold>;
}

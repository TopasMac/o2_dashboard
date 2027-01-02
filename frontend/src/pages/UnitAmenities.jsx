import React, { useEffect, useState } from 'react';
import { Alert, Autocomplete, Box, Button, IconButton, MenuItem, Stack, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import api from '../api';
import O2Tooltip from '../components/common/O2Tooltip';
import PageScaffold from '../components/layout/PageScaffold';
import TableLite from '../components/layout/TableLite';
import TableToolbar from '../components/layout/TableToolbar';
import { catalogRows } from './unitAmenities/alternatives';
import Editor from './unitAmenities/Editor';
import { describe, quantity, roomLabels, roomRequirements } from './unitAmenities/minimum';

const path = '/api/admin/unit-amenities';
const initial = { byRoom: false, classification: '', search: '', room: '', category: '', status: 'Active' };
const column = (id, header, width) => ({ id, accessor: id, header, width, minWidth: width });
const names = [column('en', 'English', '160px'), column('es', 'Spanish', '160px')];
const stackedColumn = (id, header, width, secondary) => ({
  ...column(id, header, width), truncate: false,
  render: (value, row) => <O2Tooltip placement="top" title={<>{value}<br />{row[secondary]}</>}>
    <Stack sx={{ minWidth: 0 }}>
      <Typography component="span" variant="inherit" noWrap>{value}</Typography>
      <Typography component="span" variant="caption" color="text.secondary" noWrap>{row[secondary]}</Typography>
    </Stack>
  </O2Tooltip>,
});
function StatusIcon({ row, onEdit }) {
  const Icon = row.active ? CheckCircleOutline : ArchiveOutlined;
  const color = theme => row.active ? theme.hausin.colors.success : theme.hausin.colors.textSecondary;
  const icon = <Icon sx={{ fontSize: 16 }} />;
  if (onEdit) return <Tooltip title={row.status + ' · Edit category'}>
    <IconButton size="small" aria-label={`Edit ${row.en} category, ${row.status}`} onClick={() => onEdit(row)}
      sx={{ p: 0.5, mt: '-3px', color }}>
      {icon}
    </IconButton>
  </Tooltip>;
  return <Tooltip title={row.status}>
    <Box component="span" role="img" aria-label={row.status}
      sx={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', height: '1lh', color }}>
      {icon}
    </Box>
  </Tooltip>;
}

const withStatus = (nameColumn, onEdit) => ({
  ...nameColumn,
  render: (value, row) => <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
    {nameColumn.render(value, row)}
    <StatusIcon row={row} onEdit={onEdit} />
  </Stack>,
});
const itemName = withStatus(stackedColumn('en', 'Item name', '192px', 'es'));
const categoryName = {
  ...stackedColumn('en', 'Category name', '220px', 'es'),
  accessor: row => `${row.en} (${row.count})`,
};
const itemCategory = stackedColumn('category', 'Category', '150px', 'formula');
const itemClassification = {
  ...column('classification', 'Classification', '84px'),
  headerStyle: { px: 1 }, cellStyle: { px: 1 },
};
const itemRooms = {
  ...column('locations', 'Rooms', '144px'),
  render: value => <O2Tooltip placement="top" title={value}>
    <Typography variant="inherit" noWrap>{value}</Typography>
  </O2Tooltip>,
};
const status = column('status', 'Status', '110px');
const classificationColumn = column('classification', 'Classification', '135px');
const roomsColumn = column('locations', 'Rooms', '160px');
const details = [classificationColumn, column('category', 'Category', '140px'), roomsColumn, column('formula', 'Quantity rule', '180px')];

const categoryDefaults = { search: '', status: 'Active' };

// Share the toolbar, scroll area and pagination tracks across the two desktop tables.
const catalogLayout = {
  display: 'grid', height: '100%', gap: 1.5,
  gridTemplateColumns: 'minmax(0, 2fr) 1px minmax(355px, 1fr)',
  gridTemplateRows: 'minmax(0, 1fr)',
  '@container (width > 1080px)': {
    '@supports (grid-template-rows: subgrid) and selector(:has(> nav))': {
      gridTemplateRows: 'auto minmax(0, 1fr) auto',
      rowGap: 0,
      '& > *': { gridRow: '1 / -1' },
      '& > section': { display: 'grid', gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)' },
      '& > section > div:has(> nav)': {
        display: 'grid', gridRow: '2 / -1', gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)',
      },
    },
  },
  '@container (max-width: 1080px)': {
    gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'max(420px, 75%) 1px max(420px, 75%)',
  },
};

function AddButton({ disabled, onClick, label, children = '+ Add' }) {
  return <Button variant="contained" disabled={disabled} onClick={onClick} aria-label={label}
    sx={theme => ({ bgcolor: theme.hausin.colors.primaryTeal, height: theme.hausin.controls.height })}>
    {children}
  </Button>;
}

function Categories({ data, error, groups, filters, setFilters, edit, selectedId, onSelect }) {
  const categoryColumns = [
    withStatus(categoryName, row => edit(groups.find(g => g.id === row.id))),
  ];
  const query = filters.search.trim().toLowerCase();
  const rows = groups.map(group => ({
    ...group, status: group.active ? 'Active' : 'Archived',
    count: data.rows.filter(r => r.kind === 'item' && r.active && r.category_id === group.id).length,
  })).filter(row => (!filters.status || filters.status === row.status)
    && [row.en, row.es].some(name => name.toLowerCase().includes(query)));
  return <Stack component="section" aria-label="Categories" sx={{ minWidth: 0, minHeight: 0 }}>
    <TableToolbar title="Categories" layout="stacked" aria-label="Category controls"
      actions={<AddButton label="+ Add Category" disabled={!data} onClick={() => edit({ kind: 'category', active: true })} />}
      filters={<>
        <TextField size="small" label="Search categories" value={filters.search} sx={{ flex: '1 1 130px' }}
          onChange={e => setFilters({ ...filters, search: e.target.value })} />
        <TextField select size="small" label="Status" value={filters.status} sx={{ width: 110 }}
          onChange={e => setFilters({ ...filters, status: e.target.value })}>
          <MenuItem value="">All</MenuItem><MenuItem value="Active">Active</MenuItem><MenuItem value="Archived">Archived</MenuItem>
        </TextField>
        <Button onClick={() => setFilters(categoryDefaults)}>Reset</Button>
      </>} />
    <TableLite columns={categoryColumns} rows={rows} visualVariant="hausin" clientPagination height="100%"
      loading={!data && !error} emptyText={groups.length ? 'No matching categories' : 'Add your first category.'}
      paginationResetKey={JSON.stringify(filters)} selectedRowId={selectedId} onActivateRow={row => onSelect(row.id)} />
  </Stack>;
}

export default function UnitAmenities() {
  const [tab, setTab] = useState('item');
  const [data, setData] = useState(null);
  const [draft, edit] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(initial);
  const [unit, select] = useState(null);
  const [view, setView] = useState(null);
  const [revision, refresh] = useState(0);
  const preview = tab === 'preview';
  const catalog = tab === 'item';
  const [categoryFilters, setCategoryFilters] = useState(categoryDefaults);
  const alternatives = tab === 'group';
  const byRoom = preview && filters.byRoom;
  const locations = byRoom ? roomLabels(view, data?.rooms || {}) : data?.rooms || {};

  useEffect(() => {
    let live = true;
    setError('');
    api.get(path).then(result => { if (live) setData(result.data); })
      .catch(() => { if (live) setError('Could not load unit amenities.'); });
    return () => { live = false; };
  }, [revision]);

  useEffect(() => {
    if (!unit || !preview) return;
    let live = true;
    api.get(path + '/layout/' + unit.id).then(result => { if (live) setView(result.data); })
      .catch(() => { if (live) setView({ state: 'error' }); });
    return () => { live = false; };
  }, [unit, preview, revision]);

  async function save(record) {
    const endpoint = record.kind === 'group' ? path + '/groups' : path;
    if (record.id) await api.put(endpoint + '/' + record.id, record);
    else await api.post(endpoint, record);
    edit(null);
    setData(null);
    const status = record.active ? 'Active' : 'Archived';
    if (record.kind === 'category') setCategoryFilters({ ...categoryDefaults, status });
    else setFilters({ ...initial, status });
    refresh(n => n + 1);
  }

  const groups = data?.rows.filter(r => r.kind === 'category') || [];
  const records = catalogRows(data?.rows || [], tab);
  const needsCategory = !groups.some(r => r.active);
  const kind = preview ? 'item' : tab;
  const previewNames = names.map(col => ({ ...col, truncate: false }));
  const groupDetails = details.filter(c => c.id !== 'category');
  const columns = alternatives ? [...names, { ...column('options','Active alternatives','210px'), truncate: false }, ...groupDetails, status]
    : byRoom ? [column('location', 'Room', '155px'), ...previewNames, column('minimum','Required','115px'),
      ...details.filter(c => c.id !== 'locations')]
    : preview ? [...previewNames, column('minimum','Required','115px'), ...details]
    : [itemName, itemClassification, itemCategory, itemRooms];
  const rows = [];
  for (const row of records) {
    const state = row.active ? 'Active' : 'Archived';
    if (preview ? !row.active || !view?.rooms : filters.status && state !== filters.status) continue;
    const query = filters.search.trim().toLowerCase();
    const choices = row.members || [];
    const searchable = [row, ...choices, ...(row.group ? [row.group] : [])];
    if (!searchable.some(entry => [entry.en, entry.es].some(s => s.toLowerCase().includes(query)))) continue;
    const rule = row.settings;
    if (!byRoom && filters.room && !rule.rooms.includes(filters.room)) continue;
    const categoryIds = row.members ? new Set(choices.map(item => item.category_id)) : new Set([row.category_id]);
    if (filters.category && !categoryIds.has(filters.category)) continue;
    const classification = rule.classification === 'optional' ? 'Optional' : 'Essential';
    if (filters.classification && classification !== filters.classification) continue;
    const optional = classification === 'Optional';
    const entries = byRoom ? roomRequirements(rule, view) : [['', preview ? quantity(rule, view) : undefined]];
    for (const [key, count] of entries) {
      if (count === null || (byRoom && filters.room && filters.room !== key)) continue;
      const id = row.kind + '-' + row.id;
      const formula = preview && optional ? describe(rule) + ' · Reference: ' + count : describe(rule);
      rows.push({ ...row, recordId: row.id, id: byRoom ? id + '-' + key : id, status: state, classification,
        en: preview && row.members ? row.en + ' — ' + choices.map(item => item.en).join(' or ') : row.en,
        es: preview && row.members ? row.es + ' — ' + choices.map(item => item.es).join(' o ') : row.es,
        options: choices.map(item => item.en).join(', ') || 'No active items',
        location: locations[key], minimum: optional ? 0 : count,
        formula: row.group ? row.group.en + ' · Shared ' + formula : formula,
        category: groups.filter(g => categoryIds.has(g.id)).map(g => g.en).join(', '),
        locations: rule.rooms.map(code => data.rooms[code]).join(', ') || 'Whole unit' });
    }
  }
  if (byRoom) rows.sort((a,b) => a.location.localeCompare(b.location, 'en', { numeric: true }));

  const field = key => ({ size: 'small', value: filters[key], onChange: e => setFilters({ ...filters, [key]: e.target.value }) });
  const toolbar = <TableToolbar title={catalog ? 'Items' : 'Unit Amenities'} layout="stacked" actions={preview ?
      <Tabs aria-label="Preview layout" value={byRoom ? 'rooms' : 'totals'}
        onChange={(_, mode) => setFilters({ ...filters, byRoom: mode === 'rooms', room: '' })}>
        <Tab value="totals" label="Unit totals" /><Tab value="rooms" label="By room" />
      </Tabs> :
      <AddButton label={alternatives ? '+ Add Group' : '+ Add Item'} disabled={!data || (kind === 'item' && needsCategory)}
        onClick={() => edit({ kind, active: true })}>{alternatives ? '+ Add Group' : '+ Add'}</AddButton>}
      filters={<>
        {preview && <Autocomplete size="small" sx={{ width: 230 }} options={data?.units || []} value={unit}
          isOptionEqualToValue={(a,b) => a.id === b.id} getOptionLabel={u => u.name}
          onChange={(_, value) => { select(value); setView(null); setFilters({ ...filters, room: '' }); }}
          renderInput={params => <TextField {...params} label="Select unit" />} />}
        <TextField {...field('search')} label="Search English or Spanish" sx={{ width: 220 }} />
          {preview && <TextField select {...field('category')} label="Category" sx={{ width: 165 }}>
            <MenuItem value="">All categories</MenuItem>
            {groups.map(g => <MenuItem key={g.id} value={g.id}>{g.en}</MenuItem>)}
          </TextField>}
          <TextField select {...field('classification')} label="Classification" sx={{ width: 150 }}>
            <MenuItem value="">All</MenuItem><MenuItem value="Essential">Essential</MenuItem><MenuItem value="Optional">Optional</MenuItem>
          </TextField>
          <TextField select {...field('room')} label="Room" sx={{ width: 155 }}>
            <MenuItem value="">All rooms</MenuItem>
            {Object.entries(locations).map(([key,name]) => <MenuItem key={key} value={key}>{name}</MenuItem>)}
          </TextField>
        {!preview && <TextField select {...field('status')} label="Status" sx={{ width: 125 }}>
          <MenuItem value="">All</MenuItem><MenuItem value="Active">Active</MenuItem><MenuItem value="Archived">Archived</MenuItem>
        </TextField>}
        <Button onClick={() => setFilters({ ...initial, byRoom })}>Reset</Button>
      </>} />;
  const header = <Stack spacing={1.5}>
    <Tabs value={tab} onChange={(_, value) => { setTab(value); setFilters(initial); setView(null); }} aria-label="Unit amenities">
      <Tab value="item" label="Items & Categories" /><Tab value="group" label="Alternative groups" /><Tab value="preview" label="Preview" />
    </Tabs>
    {!catalog && toolbar}
    {alternatives && <Typography variant="body2">Set a shared minimum, then assign alternatives in the Items table.
      Only groups with active items appear in Preview.</Typography>}
    {error && <Alert severity="error" action={<Button onClick={() => refresh(n => n+1)}>Retry</Button>}>{error}</Alert>}
    {preview && view?.rooms && <Typography variant="body2">
      {view.state === 'suggested' ? 'Suggested layout · Verify room and bed assignments' : 'Configured layout'}
      {' · '}{view.type || 'Unknown type'} · {view.pax ?? 'Unknown'} guests
    </Typography>}
  </Stack>;
  let empty = 'No matching entries';
  if (preview && !unit) empty = 'Select a unit to see its minimum quantities.';
  else if (preview && view?.state === 'missing') empty = 'This unit has no saved layout.';
  else if (preview && view?.state === 'error') empty = 'Could not load the layout. Select the unit again.';
  else if (alternatives && !records.length) empty = 'Add a group to let different items meet the same minimum.';
  else if (needsCategory && catalog) empty = 'Add or reactivate a category to start adding items.';
  else if (!alternatives && !records.length) empty = 'No items yet. Add an item in the Items table.';
  const table = <TableLite key={byRoom ? 'rooms' : tab} columns={columns} rows={rows} visualVariant="hausin" clientPagination height="100%"
        loading={(!data && !error) || (preview && !!unit && !view)} emptyText={empty}
        paginationResetKey={JSON.stringify([filters,unit?.id])}
        onActivateRow={preview ? undefined : row => edit(data.rows.find(r => r.kind === row.kind && r.id === (row.recordId ?? row.id)))} />;
  return <PageScaffold title="Unit Amenities" sectionKey="settings" currentPath="/settings/unit-amenities"
    layout="table" tableToolbar stickyHeader={header}>
    {catalog ? <Box sx={{ containerType: 'inline-size', height: '100%', width: '100%', minWidth: 0, overflowY: 'auto' }}>
      <Box sx={catalogLayout}>
        <Stack component="section" aria-label="Items" sx={{ minWidth: 0, minHeight: 0 }}>
          {toolbar}
          {table}
        </Stack>
        <Box aria-hidden="true" sx={theme => ({ bgcolor: theme.hausin.colors.border })} />
        <Categories data={data} error={error} groups={groups} filters={categoryFilters} setFilters={setCategoryFilters} edit={edit}
          selectedId={filters.category} onSelect={id => setFilters(prev => ({ ...prev, category: prev.category === id ? '' : id }))} />
      </Box>
    </Box> : <Box display="flex" height="100%" minHeight={0}>{table}</Box>}
    {draft && <Editor row={draft} catalog={data} close={() => edit(null)} save={save} />}
  </PageScaffold>;
}

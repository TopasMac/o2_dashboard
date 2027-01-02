import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import api from '../api';
import O2Tooltip from '../components/common/O2Tooltip';
import PageScaffold from '../components/layout/PageScaffold';
import TableLite from '../components/layout/TableLite';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import TableViewTitle from '../components/layout/TableViewTitle';
import TableToolbar from '../components/layout/TableToolbar';
import { catalogRows } from './unitAmenities/alternatives';
import Costs from './unitAmenities/Costs';
import Editor from './unitAmenities/Editor';
import { describe } from './unitAmenities/minimum';

const path = '/api/admin/unit-amenities';
const initial = { classification: '', search: '', room: '', category: '', status: 'Active' };
const column = (id, header, width) => ({ id, accessor: id, header, width, minWidth: width });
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
  const [revision, refresh] = useState(0);
  const [categoryFilters, setCategoryFilters] = useState(categoryDefaults);
  useEffect(() => {
    let live = true;
    setError('');
    api.get(path).then(result => { if (live) setData(result.data); })
      .catch(() => { if (live) setError('Could not load unit amenities.'); });
    return () => { live = false; };
  }, [revision]);

  async function save(record) {
    if (record.id) await api.put(path + '/' + record.id, record);
    else await api.post(path, record);
    edit(null);
    setData(null);
    const status = record.active ? 'Active' : 'Archived';
    if (record.kind === 'category') setCategoryFilters({ ...categoryDefaults, status });
    else setFilters({ ...initial, status });
    refresh(n => n + 1);
  }

  const groups = data?.rows.filter(r => r.kind === 'category') || [];
  const viewTitle = <TableViewTitle icon={AssignmentOutlinedIcon} title="Unit Amenities"
    views={[['item', 'Items & Categories'], ['costs', 'Costs']]}
    value={tab} onChange={value => { setTab(value); setFilters(initial); }} />;
  if (tab === 'costs') return <Costs title={viewTitle} catalog={data} error={error} itemColumn={itemName}
    retry={() => refresh(n => n + 1)} />;
  const records = catalogRows(data?.rows || [], tab);
  const needsCategory = !groups.some(r => r.active);
  const columns = [itemName, itemClassification, itemCategory, itemRooms];
  const rows = [];
  for (const row of records) {
    const state = row.active ? 'Active' : 'Archived';
    if (filters.status && state !== filters.status) continue;
    const query = filters.search.trim().toLowerCase();
    const searchable = [row, ...(row.group ? [row.group] : [])];
    if (!searchable.some(entry => [entry.en, entry.es].some(s => s.toLowerCase().includes(query)))) continue;
    const rule = row.settings;
    if (filters.room && !rule.rooms.includes(filters.room)) continue;
    if (filters.category && row.category_id !== filters.category) continue;
    const classification = rule.classification === 'optional' ? 'Optional' : 'Essential';
    if (filters.classification && classification !== filters.classification) continue;
    const formula = describe(rule);
    rows.push({ ...row, recordId: row.id, id: row.kind + '-' + row.id, status: state, classification,
      formula: row.group ? row.group.en + ' · Shared ' + formula : formula,
      category: groups.find(g => g.id === row.category_id)?.en || '',
      locations: rule.rooms.map(code => data.rooms[code]).join(', ') || 'Whole unit' });
  }

  const field = key => ({ size: 'small', value: filters[key], onChange: e => setFilters({ ...filters, [key]: e.target.value }) });
  const toolbar = <TableToolbar title="Items" layout="stacked" actions={
      <AddButton label="+ Add Item" disabled={!data || needsCategory}
        onClick={() => edit({ kind: 'item', active: true })} />}
      filters={<>
        <TextField {...field('search')} label="Search English or Spanish" sx={{ width: 220 }} />
        <TextField select {...field('classification')} label="Classification" sx={{ width: 150 }}>
          <MenuItem value="">All</MenuItem><MenuItem value="Essential">Essential</MenuItem><MenuItem value="Optional">Optional</MenuItem>
        </TextField>
        <TextField select {...field('room')} label="Room" sx={{ width: 155 }}>
          <MenuItem value="">All rooms</MenuItem>
          {Object.entries(data?.rooms || {}).map(([key,name]) => <MenuItem key={key} value={key}>{name}</MenuItem>)}
        </TextField>
        <TextField select {...field('status')} label="Status" sx={{ width: 125 }}>
          <MenuItem value="">All</MenuItem><MenuItem value="Active">Active</MenuItem><MenuItem value="Archived">Archived</MenuItem>
        </TextField>
        <Button onClick={() => setFilters(initial)}>Reset</Button>
      </>} />;
  const header = <Stack spacing={1.5}>
    <TableToolbar title={viewTitle} />
    {error && <Alert severity="error" action={<Button onClick={() => refresh(n => n+1)}>Retry</Button>}>{error}</Alert>}
  </Stack>;
  const empty = needsCategory ? 'Add or reactivate a category to start adding items.'
    : records.length ? 'No matching entries' : 'No items yet. Add an item in the Items table.';
  const table = <TableLite key={tab} columns={columns} rows={rows} visualVariant="hausin" clientPagination height="100%"
        loading={!data && !error} emptyText={empty}
        paginationResetKey={JSON.stringify(filters)}
        onActivateRow={row => edit(data.rows.find(r => r.kind === row.kind && r.id === (row.recordId ?? row.id)))} />;
  return <PageScaffold title="Unit Amenities" sectionKey="settings" currentPath="/settings/unit-amenities"
    layout="table" tableToolbar stickyHeader={header}>
    <Box sx={{ containerType: 'inline-size', height: '100%', width: '100%', minWidth: 0, overflowY: 'auto' }}>
      <Box sx={catalogLayout}>
        <Stack component="section" aria-label="Items" sx={{ minWidth: 0, minHeight: 0 }}>
          {toolbar}
          {table}
        </Stack>
        <Box aria-hidden="true" sx={theme => ({ bgcolor: theme.hausin.colors.border })} />
        <Categories data={data} error={error} groups={groups} filters={categoryFilters} setFilters={setCategoryFilters} edit={edit}
          selectedId={filters.category} onSelect={id => setFilters(prev => ({ ...prev, category: prev.category === id ? '' : id }))} />
      </Box>
    </Box>
    {draft && <Editor row={draft} catalog={data} close={() => edit(null)} save={save} />}
  </PageScaffold>;
}

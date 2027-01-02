import React, { useEffect, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Divider, Drawer, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SetContents, { cents, decimal, money, emptyPart, noMatchingItem, priceKeys, setLines } from './SetContents';
import api from '../../api';
import PageScaffoldTable from '../../components/layout/PageScaffoldTable';
import TableLite from '../../components/layout/TableLite';
import TableToolbar from '../../components/layout/TableToolbar';

const path = '/api/admin/unit-amenities/costs';
const initial = { search: '', procurement: 'standard', category: '', status: 'Current' };
const options = ['Current', 'Second option', 'Inactive'];
const optionOf = row => row.active ? 'Current' : row.second_option ? 'Second option' : 'Inactive';

function secondOption(row) {
  return {
    item_id: row.item_id, format: row.format, unit: row.unit, package_qty: row.package_qty,
    set_name: row.set_name, parts: row.parts?.map(({ item_id, qty }) => ({ item_id, qty })),
    second_option: true, active: false,
  };
}

const types = { standard: 'Standard', on_request: 'On request' };
const spanish = { King: 'King', Queen: 'Queen', Double: 'Matrimonial', Single: 'Individual' };
const formats = { individual: 'Individual', multipack: 'Multipack', set: 'Set' };
const towelSet = {
  item_id: 136, format: 'set', unit: 'set', set_name: 'Towels', package_qty: 2,
  parts: [{ item_id: 136, qty: 1 }, { item_id: 138, qty: 1 }],
};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Cancun' }).format(new Date());

function products(catalog, sets) {
  // The fitted sheet ID anchors the set. The other components stay individually countable in inventory.
  const included = new Set([85, ...Object.values(sets).map(set => set.flat)]);
  return catalog.rows.filter(r => r.kind === 'item' && !included.has(r.id)).map(item => {
    const set = sets[item.id];
    return set ? { ...item, en: 'Sheets - ' + set.size, es: 'Sábanas - ' + spanish[set.size],
      set, complete: [85, set.flat].every(id => catalog.rows.some(r => r.kind === 'item' && r.active && r.id === id)) } : item;
  }).sort((a,b) => a.en.localeCompare(b.en));
}

// Keep full catalog names in search and the editor. Append localized sizes only for display.
function itemCells(item, ref) {
  if (ref.item_id === towelSet.item_id && ref.set_name === towelSet.set_name) {
    return { en: 'Towels', es: 'Toallas' };
  }
  if (ref.set_name) return { en: ref.set_name, es: '' };
  if (item.set) return { en: 'Sheets · ' + item.set.size, es: 'Sábanas · ' + spanish[item.set.size] };
  const size = Object.keys(spanish).find(key => item.en.startsWith(key + ' ')
    && item.es.toLowerCase().endsWith(' ' + spanish[key].toLowerCase()));
  if (!size) return { en: item.en, es: item.es };
  const name = item.en.slice(size.length + 1);
  return {
    en: name.charAt(0).toUpperCase() + name.slice(1) + ' · ' + size,
    es: item.es.slice(0, -spanish[size].length - 1) + ' · ' + spanish[size],
  };
}

function CostEditor({ items, row, prices, close, saved, addSecond }) {
  const lockedSet = !!(row.id || row.second_option) && row.format === 'set';
  const packageSale = row.package_selling_cents ?? (row.selling_cents == null ? null : row.selling_cents * row.package_qty);
  const [draft, setDraft] = useState(() => ({
    format: row.format || (row.package_qty > 1 ? 'multipack' : 'individual'),
    unit: row.unit || 'each', set_name: row.set_name || '',
    parts: row.parts?.length ? [...row.parts].sort((a,b) => Number(b.item_id === row.item_id) - Number(a.item_id === row.item_id))
      .map(p => ({ ...p, allocation: decimal(p.allocated_cents), selling: decimal(p.selling_cents) })) : [],
    item_id: row.item_id, brand: row.brand || '', provider: row.provider || '', website: row.website || '', notes: row.notes || '',
    purchase: decimal(row.purchase_cents), selling: row.parts?.length && row.unit === 'each' ? '' : decimal(packageSale), quantity: row.package_qty ?? 1,
    reviewed_on: row.reviewed_on || today(), option: row.active == null ? 'Current' : optionOf(row),
  }));
  const [busy, setBusy] = useState(false);
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState('');
  const set = draft.format === 'set';
  const product = items.find(item => item.id === draft.item_id);
  const sheet = product?.set;
  const mixed = set && !!draft.parts.length;
  const split = mixed && draft.unit === 'each';
  const singles = items.filter(i => !i.set);
  const choices = items.filter(i => i.active && i.set && i.complete).sort((a,b) => a.id - b.id).map(i => ({
    item_id: i.id, label: itemCells(i, {}).en, package_qty: 1, parts: [],
  }));
  if (towelSet.parts.every(part => singles.some(i => i.active && i.id === part.item_id))) {
    choices.unshift({ ...towelSet, label: towelSet.set_name });
  }
  if (lockedSet) {
    // Existing references retain their saved labels and component quantities.
    choices.splice(0, choices.length, { item_id: row.item_id, label: itemCells(product, row).en });
  }
  const parts = mixed ? setLines(draft.parts, split, draft.quantity) : [];
  const remaining = split ? cents(draft.purchase) - parts.reduce((sum, p) => sum + p.allocated_cents, 0) : 0;
  const patch = values => {
    setEdited(true);
    setDraft(prev => ({ ...prev, ...values }));
  };
  const bind = field => ({ value: draft[field], onChange: e => patch({ [field]: e.target.value }) });
  const unit = draft.purchase > 0 && draft.quantity > 0 ? cents(draft.purchase) / draft.quantity : null;
  const packaged = set || draft.format === 'multipack';
  const selling = draft.selling === '' ? draft.purchase : draft.selling;
  const sellingPerUnit = selling !== '' && draft.quantity > 0 ? Math.round(cents(selling) / draft.quantity) : null;
  const markup = unit ? ((cents(selling) / cents(draft.purchase) - 1) * 100).toFixed(1) + '%' : '—';
  const keys = priceKeys({ item_id: product?.id, unit: draft.unit, parts });
  const overlapping = prices.filter(p => p.id !== row.id && priceKeys(p).some(id => keys.includes(id)));
  const conflicts = overlapping.filter(p => draft.option !== 'Inactive' && optionOf(p) === draft.option);
  const canAddSecond = row.active && !prices.some(p => p.second_option && priceKeys(p).some(id => priceKeys(row).includes(id)));
  function changeFormat(format) {
    patch({ format, item_id: set || format === 'set' ? null : draft.item_id, quantity: format === 'multipack' ? 2 : 1,
      unit: format === 'set' ? 'set' : 'each', selling: '', parts: [], set_name: '' });
  }
  function chooseSet(id) {
    const choice = choices.find(c => c.item_id === id);
    patch({ item_id: id, set_name: choice.set_name || '', quantity: choice.package_qty, unit: 'set',
      parts: choice.parts.map(p => ({ ...emptyPart(), ...p })) });
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || !product || !unit || remaining || parts.some(p => !p.item_id)) return;
    setBusy(true);
    const payload = { format: draft.format, unit: draft.unit, parts, set_name: draft.set_name,
      item_id: product.id, brand: draft.brand, provider: draft.provider, website: draft.website, notes: draft.notes,
      reviewed_on: draft.reviewed_on, active: draft.option === 'Current', second_option: draft.option === 'Second option', package_qty: Number(draft.quantity),
      purchase_cents: cents(draft.purchase), revision: row.revision,
      ...(!split && (packaged ? { package_selling_cents: cents(selling) } : { selling_cents: cents(selling) })) };
    try {
      if (row.id) await api.put(path + '/' + row.id, payload);
      else await api.post(path, payload);
      saved(draft.option, product.procurement);
    } catch (err) {
      setBusy(false);
      setError(err.response?.data?.error || 'Could not save the cost. Please try again.');
    }
  }
  return <Drawer open anchor="right" onClose={busy ? undefined : close} PaperProps={{ sx: { width: mixed ? 520 : 460, maxWidth: '100%' } }}>
    <Stack component="form" height="100%" onSubmit={submit}>
      <Typography variant="h6" p={3}>{row.id ? 'Edit cost' : 'Add cost'}</Typography>
      <Divider />
      <Stack spacing={2.5} p={3} flex={1} overflow="auto">
        <TextField select label="Purchasing option" {...bind('option')}
          helperText={draft.option === 'Second option' ? 'Purchasing reference only. Excluded from calculations.'
            : draft.option === 'Current' ? 'This price is used for calculations.' : 'Kept in price history.'}>
          {options.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
        </TextField>
        {row.active && draft.option !== 'Current' && <Alert severity="warning">
          Saving removes this supplier as the current option. No replacement will be selected automatically.
        </Alert>}
        <TextField select label="Purchase format" value={draft.format} disabled={lockedSet}
          onChange={e => changeFormat(e.target.value)}>
          {Object.entries(formats).filter(([key]) => key !== 'set' || lockedSet || (!row.id && !row.second_option)).map(([key, name]) => <MenuItem key={key} value={key}>{name}</MenuItem>)}
        </TextField>
        {set ? <>
          <TextField select required label="Set" value={draft.item_id ?? ''} disabled={lockedSet}
            onChange={e => chooseSet(e.target.value)}
            helperText={!choices.length ? 'No complete sets available. Check active items in Items & Categories.' : undefined}>
            {choices.map(choice => <MenuItem key={choice.item_id} value={choice.item_id}>{choice.label}</MenuItem>)}
          </TextField>
          {sheet && <Typography variant="body2">Each set includes a fitted sheet, a flat sheet and {sheet.size === 'Single' ? 'one pillowcase' : 'two pillowcases'}. Sell by complete set.</Typography>}
          {mixed && <>
            <Typography variant="body2">{draft.parts.map(p => p.qty + ' × ' + singles.find(i => i.id === p.item_id)?.en).join(' · ')}</Typography>
            <TextField select label="Sell" {...bind('unit')}>
              <MenuItem value="set">As a set</MenuItem>
              <MenuItem value="each">Individually</MenuItem>
            </TextField>
          </>}
        </> : <Autocomplete noOptionsText={noMatchingItem} options={singles.filter(i => i.active || i.id === row.item_id)}
          value={product || null} disabled={!!row.id || !!row.second_option} getOptionLabel={i => i.en}
          onChange={(_, item) => patch({ item_id: item?.id })}
          renderInput={params => <TextField {...params} required label="Item" />} />}
        <TextField label="Brand" {...bind('brand')} inputProps={{ maxLength: 150 }} />
        <TextField required label="Provider" {...bind('provider')} inputProps={{ maxLength: 150 }} />
        <TextField label="Website" type="url" {...bind('website')} inputProps={{ maxLength: 2048 }} />
        <TextField label="Last review" type="date" required {...bind('reviewed_on')} InputLabelProps={{ shrink: true }} />
        <Divider />
        <TextField label="Purchase price (MXN)" type="number" required inputProps={{ min: 0.01, step: 0.01 }} {...bind('purchase')} />
        {packaged && <TextField label={set ? 'Sets per package' : 'Items per package'} type="number" required
          inputProps={{ min: set ? 1 : 2, step: 1 }} {...bind('quantity')} />}
        {split && <SetContents parts={draft.parts} items={singles} remaining={remaining} setsPerPackage={draft.quantity}
          change={parts => patch({ parts })} />}
        {!split && <>
          <TextField label={set ? 'Cost per set (MXN)' : 'Unit cost (MXN)'} value={money(unit)} InputProps={{ readOnly: true }} />
          <TextField type="number" label={packaged ? 'Package selling price (MXN)' : 'Selling price (MXN)'}
            inputProps={{ min: 0, step: 0.01 }} {...bind('selling')} placeholder={unit ? decimal(cents(draft.purchase)) : ''}
            InputLabelProps={{ shrink: true }} helperText={'Leave blank to use the purchase price. Markup ' + markup} />
          {packaged && <TextField label={set ? 'Selling price per set (MXN)' : 'Selling price per item (MXN)'}
            value={money(sellingPerUnit)} InputProps={{ readOnly: true }} />}
        </>}
        <TextField label="Notes" multiline minRows={2} {...bind('notes')} inputProps={{ maxLength: 2000 }} />
        {conflicts.length > 0 && <Alert severity="warning">
          Saving will move these {draft.option.toLowerCase()} prices to history, including all items sold together —
          {' '}{conflicts.map(p => (p.set_name || items.find(i => i.id === p.item_id)?.en) + ' (' + p.provider + ')').join(', ')}.
        </Alert>}
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      <Divider />
      <Stack direction="row" spacing={2} justifyContent="flex-end" p={2}>
        {canAddSecond && !edited && <Button disabled={busy} sx={{ mr: 'auto' }} onClick={addSecond}>+ Add second option</Button>}
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy || !product || !!remaining || parts.some(p => !p.item_id)} type="submit" variant="contained">Save</Button>
      </Stack>
    </Stack>
  </Drawer>;
}

export default function Costs({ title, catalog, error, retry, itemColumn }) {
  const [data, setData] = useState(null);
  const [revision, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [filters, setFilters] = useState(initial);
  const [draft, edit] = useState(null);
  useEffect(() => {
    let live = true;
    setFailed(false);
    setData(null);
    api.get(path).then(response => { if (live) setData(response.data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [revision]);
  const items = catalog && data ? products(catalog, data.sets) : [];
  const prices = data?.rows || [];
  const rows = [];
  const query = filters.search.trim().toLowerCase();
  for (const item of items) {
    const refs = prices.filter(p => p.item_id === item.id)
      .sort((a,b) => options.indexOf(optionOf(a)) - options.indexOf(optionOf(b)));
    if (item.id === 136 && item.active && items.some(i => i.id === 138 && i.active)
        && !refs.some(p => p.active && p.unit === 'set')) {
      refs.unshift(towelSet);
    }
    if (item.active && item.set && item.complete && !refs.some(p => p.active)) {
      refs.unshift({ format: 'set', unit: 'set', item_id: item.id });
    }
    for (const ref of refs) {
      const status = ref.id ? optionOf(ref) : 'Unpriced';
      if (filters.status === 'Available options' && status === 'Inactive') continue;
      if (filters.status === 'Current' && status !== 'Current') continue;
      const members = ref.parts?.length ? items.filter(i => ref.parts.some(p => p.item_id === i.id)) : [item];
      if (filters.category && !members.some(i => i.category_id === filters.category)) continue;
      if (filters.procurement && !members.some(i => i.procurement === filters.procurement)) continue;
      if (![ref.set_name, ref.brand, itemCells(item, ref).es, ref.provider, ...members.flatMap(i => [i.en,i.es])].some(v => v?.toLowerCase().includes(query))) continue;
      const split = ref.parts?.length && ref.unit === 'each';
      const format = ref.format || (ref.package_qty > 1 ? 'multipack' : 'individual');
      const description = item.set
        ? '1 × fitted, 1 × flat, ' + (item.set.size === 'Single' ? '1 × pillowcase' : '2 × pillowcases')
        : ref.parts?.length ? ref.parts.map(p => {
          const name = items.find(i => i.id === p.item_id)?.en;
          return p.qty + ' × ' + (ref.set_name === 'Towels' ? name.replace(/ towel$/i, '').toLowerCase() : name);
        }).join(', ') : format === 'multipack' ? ref.package_qty + ' × ' + item.en : '—';
      const pricesByItem = split && ref.id ? ref.parts.map(p =>
        items.find(i => i.id === p.item_id)?.en + ' ' + money(p.selling_cents)).join(' · ') : '';
      rows.push({ ...ref, id: ref.id || 'new-' + item.id, ref, status, pricesByItem,
        ...itemCells(item, ref), contents: description, formatLabel: split ? 'Set · Individually' : format === 'set' ? 'Set · Whole' : formats[format],
        procurement: [...new Set(members.map(i => types[i.procurement]))].join(' / '),
        unitCost: ref.id ? ref.purchase_cents / ref.package_qty : null, split });
    }
  }
  const columns = [
    { ...itemColumn, header: 'Item', width: 260, render: (value, row) => row.second_option
      ? <Stack><span>{value}</span><Typography variant="caption" color="text.secondary">{row.es}</Typography></Stack>
      : row.ref.id ? itemColumn.render(value, row) : <Stack><span>{value}</span><Typography variant="caption" color="text.secondary">{row.es ? row.es + ' · ' : ''}Unpriced</Typography></Stack> },
    { accessor: 'formatLabel', header: 'Format', width: 225, truncate: false, render: (format, row) =>
      <Stack>
        <span>{format}</span>
        {row.contents !== '—' && <Typography variant="caption" color="text.secondary" noWrap title={row.contents}>
          {row.contents}
        </Typography>}
      </Stack> },
    { accessor: 'unitCost', header: 'Cost', width: 115, align: 'right',
      render: (value, row) => row.split && row.ref.id ? money(value) + ' / set' : money(value) },
    { accessor: 'selling_cents', header: 'Sale price', width: 135, align: 'right',
      headerStyle: { pl: 1, pr: 5 }, cellStyle: { pl: 1, pr: 5 },
      render: (value, row) => row.pricesByItem ? <span title={row.pricesByItem}>{row.pricesByItem}</span> : money(value) },
    { accessor: 'provider', header: 'Provider', width: 170, truncate: false, render: (name, row) =>
      <Stack>
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.5}>
          <Typography variant="inherit" noWrap title={name}>{name}</Typography>
          <Box component="span" data-row-action sx={{ display: 'inline-flex', flexShrink: 0 }}
            title={row.website ? 'Open provider website' : 'No website available'}>
            <IconButton size="small" disabled={!row.website}
              {...(row.website && { component: 'a', href: row.website, target: '_blank', rel: 'noopener noreferrer' })}
              aria-label={row.website ? 'Open website for ' + name : 'No website for ' + name}
              sx={theme => ({ p: 0.25, color: theme.hausin.colors.primaryTeal })}>
              <OpenInNewIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>
        </Stack>
        {row.ref.id && <Typography variant="caption" noWrap title={row.brand || undefined} color={row.active ? 'success.main' : 'text.secondary'}>{row.brand ? row.brand + ' · ' : ''}{row.status}</Typography>}
      </Stack> },
    { accessor: 'procurement', header: 'Procurement', width: 145 },
    { accessor: 'reviewed_on', header: 'Last review', width: 130, render: value => value ? value.split('-').reverse().join('-') : '—' },
  ];
  const field = key => ({ size: 'small', value: filters[key], onChange: e => setFilters({ ...filters, [key]: e.target.value }) });
  const header = <Stack spacing={1}>
    <TableToolbar title={title} layout="stacked" actions={<Button variant="contained" disabled={!items.length}
      onClick={() => edit({})} sx={theme => ({ bgcolor: theme.hausin.colors.primaryTeal, height: theme.hausin.controls.height })}>+ Add</Button>}
      filters={<>
        <TextField label="Item, brand or provider" {...field('search')} sx={{ width: 185 }} />
        <TextField select label="Procurement type" {...field('procurement')} sx={{ width: 185 }}>
          <MenuItem value="">All</MenuItem>
          {Object.entries(types).map(([key, value]) => <MenuItem key={key} value={key}>{value}</MenuItem>)}
        </TextField>
        <TextField select label="Category" {...field('category')} sx={{ width: 190 }}>
          <MenuItem value="">All</MenuItem>
          {catalog?.rows.filter(r => r.kind === 'category').map(r => <MenuItem key={r.id} value={r.id}>{r.en}</MenuItem>)}
        </TextField>
        <TextField select label="Status" {...field('status')} sx={{ width: 190 }}>
          {['All', 'Current', 'Available options'].map(v => <MenuItem key={v} value={v}>{v}</MenuItem>)}
        </TextField>
        <Button onClick={() => setFilters(initial)}>Reset</Button>
      </>} />
    {(failed || error) && <Alert severity="error" action={<Button onClick={() => { retry(); refresh(n => n+1); }}>Retry</Button>}>
      {error || 'Could not load costs.'}</Alert>}
  </Stack>;
  return <PageScaffoldTable title="Unit Amenities" sectionKey="settings" currentPath="/settings/unit-amenities" tableToolbar stickyHeader={header}>
    <Box display="flex" height="100%" minHeight={0}>
      <TableLite visualVariant="hausin" height="100%" clientPagination columns={columns} rows={rows}
        loading={(!catalog || !data) && !error && !failed} paginationResetKey={JSON.stringify(filters)}
        onActivateRow={row => edit(row.ref)} emptyText={filters.status === 'Current'
          ? 'No matching current prices. Select Available options to see second options and unpriced items.'
          : 'No matching costs'} />
    </Box>
    {draft && <CostEditor key={draft.id ?? 'new'} row={draft} addSecond={() => edit(secondOption(draft))} items={items} prices={prices} close={() => edit(null)}
      saved={(option, procurement) => {
        edit(null);
        setFilters({ ...initial, procurement, status: option === 'Inactive' ? 'All' : option === 'Second option' ? 'Available options' : 'Current' });
        refresh(n => n+1);
      }} />}
  </PageScaffoldTable>;
}

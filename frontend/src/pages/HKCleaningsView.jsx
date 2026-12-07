import React, { useEffect, useMemo, useState } from 'react';
import { Button, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, IconButton, CircularProgress, Link as MuiLink, Box } from '@mui/material';
import { ArrowDropDown, ArrowDropUp, Refresh as RefreshIcon } from '@mui/icons-material';
import TableLite from '../components/layout/TableLite';
import TableLiteTwoLineCell from '../components/layout/TableLiteTwoLineCell';
import api from '../api';
import { capitalizeFirst } from '../utils/formatters';
import AppDrawer from '../components/common/AppDrawer';
import HKCleaningsNewFormRHF from '../components/forms/HKCleaningsNewFormRHF';
import HKCleaningsRateForm from '../components/forms/HKCleaningsTablePage/HKCleaningsRateForm';
import HKCleaningsEditFormRHF from '../components/forms/HKCleaningsEditFormRHF';
import PageScaffold from '../components/layout/PageScaffold';
import { HK_STATUS_COLORS, HK_STATUS_LABELS, resolveHkStatus } from '../utils/hkStatus';
import YearMonthPicker from '../components/layout/components/YearMonthPicker';
import TableToolbar from '../components/layout/TableToolbar';
import TransactionTableFilters from '../components/layout/TransactionTableFilters';

const formatCurrency = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  if (isNaN(number)) return value;
  return number.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};


const fmtDateDMY = (v) => {
  if (!v) return '';
  const s = String(v);
  // Accept YYYY-MM-DD or ISO-ish; take first 10 chars as date part
  const datePart = s.slice(0, 10);
  const m = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return datePart;
  return `${m[3]}-${m[2]}-${m[1]}`;
};

const fields = [
  { key: 'unit_name', label: 'Unit', placeholder: 'Unit or city', width: 220 },
  { key: 'status', label: 'Status', placeholder: 'All statuses', width: 190 },
  { key: 'cleaning_type', label: 'Type', placeholder: 'All types', width: 200 },
];
const currentCancunMonth = () => new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'America/Cancun', year: 'numeric', month: '2-digit',
}).format(new Date());
const emptyFilters = { month: '', unit_name: '', status: '', cleaning_type: '' };

function statusKey(row) {
  if (String(row.status).toLowerCase() === 'cancelled') return 'cancelled';
  if (row.display_status || row.displayStatus) return resolveHkStatus(row);
  if (String(row.report_status ?? row.reportStatus).toLowerCase() === 'reported') return 'reported';
  return String(row.status ?? '').toLowerCase();
}

function cleaningPaid(row) {
  const status = String(row.status || '').toLowerCase();
  if (status === 'cancelled') return null;
  const city = String(row.unit_city ?? row.unitCity ?? row.city ?? '').toLowerCase();
  if (status !== 'done' || !(city.includes('tulum') || city.includes('playa'))) return row.unit_rate_amount;
  if (statusKey(row) === 'reported') return row.real_cleaning_cost ?? row.realCleaningCost ?? row.real_cleaningCost;
  return row.cleaning_cost ?? row.cleaningCost ?? row.unit_rate_amount;
}

const HKCleaningsView = () => {
  const [allRows, setAllRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState(() => ({ ...emptyFilters, month: currentCancunMonth() }));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unitsDrawerOpen, setUnitsDrawerOpen] = useState(false);
  const [unitsRows, setUnitsRows] = useState([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState(null);
  const [editingRowId, setEditingRowId] = useState(null);
  const [editingValue, setEditingValue] = useState('');
  const [rateFormOpen, setRateFormOpen] = useState(false);
  const [rateFormUnit, setRateFormUnit] = useState(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [editingCleaning, setEditingCleaning] = useState(null);
  const [sortDirection, setSortDirection] = useState('desc');
  const monthRows = useMemo(() => filters.month
    ? allRows.filter(row => (row.checkout_date ?? row.checkoutDate ?? '').slice(0, 7) === filters.month)
    : allRows, [allRows, filters.month]);
  // The API returns checkout date and cleaning ID in descending order.
  const sortedRows = useMemo(() => sortDirection === 'asc' ? [...monthRows].reverse() : monthRows,
    [monthRows, sortDirection]);
  const suggestions = useMemo(() => ({
    unit_name: [...new Set(monthRows.flatMap(row => [
      row.unit_name ?? row.unitName, row.unit_city ?? row.unitCity ?? row.city,
    ]).filter(Boolean))].sort(),
    status: Object.values(HK_STATUS_LABELS),
    cleaning_type: [...new Set(monthRows.map(row => row.cleaning_type).filter(Boolean))].sort(),
  }), [monthRows]);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/api/hk-cleanings', {
        params: { pageSize: 0, sort: 'checkout_date', dir: 'desc' },
      });
      if (data?.ok) setAllRows(data.data || []);
      else setError(data?.error || 'Failed to load cleanings');
    } catch {
      setError('Failed to load cleanings');
    } finally {
      setLoading(false);
    }
  };

  const fetchActiveUnits = async () => {
    setUnitsLoading(true);
    setUnitsError(null);
    try {
      const ym = currentCancunMonth();

      const res = await api.get('/api/hk-cleanings/active-units', {
        params: { month: ym },
      });

      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      const normalized = list.map(r => ({
        raw: r,
        id: r.id ?? r.unit_id ?? r.unitId ?? null,
        unitName: r.unit_name ?? r.unitName ?? r.name ?? '',
        city: r.city ?? '',
        // Fee charged to guest / client
        cleaningFee: r.unit_cleaning_fee ?? r.cleaning_fee ?? r.cleaningFee ?? null,
        // Cost we pay to HK (rate)
        unitRateAmount: r.cleaning_cost ?? r.unit_rate_amount ?? r.unitRateAmount ?? null,
        effectiveFrom: r.effective_from ?? null,
        effectiveTo: r.effective_to ?? null,
      })).filter(r => r.id != null);

      setUnitsRows(normalized);
    } catch (e) {
      console.error(e);
      setUnitsError('Failed to load units');
    } finally {
      setUnitsLoading(false);
    }
  };

  const saveUnitRateAmount = async (rowId) => {
    if (editingRowId !== rowId) return;
    try {
      const payload = { unit_rate_amount: editingValue };
      await api.patch(`/api/units/${rowId}`, payload);
      setUnitsRows(prev => prev.map(r => r.id === rowId ? { ...r, unitRateAmount: editingValue } : r));
      setEditingRowId(null);
      setEditingValue('');
    } catch (e) {
      console.error(e);
      alert('Failed to save unit rate amount'); // can be replaced by toast
    }
  };

  useEffect(() => { fetchData(); }, []);

  useEffect(() => {
    if (unitsDrawerOpen) {
      fetchActiveUnits();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitsDrawerOpen]);





  const columns = [
    {
      header: (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
          Reservation
          {['asc', 'desc'].map(direction => {
            const label = direction === 'asc' ? 'Earliest checkout first' : 'Latest checkout first';
            const active = sortDirection === direction;
            return (
              <IconButton key={direction} size="small" title={label} aria-label={label} aria-pressed={active}
                onClick={() => setSortDirection(direction)}
                sx={theme => ({ p: 0, color: active ? theme.hausin.colors.primaryTeal : 'text.secondary' })}>
                {direction === 'asc' ? <ArrowDropUp fontSize="small" /> : <ArrowDropDown fontSize="small" />}
              </IconButton>
            );
          })}
        </Box>
      ),
      headerProps: { 'aria-sort': sortDirection === 'asc' ? 'ascending' : 'descending' },
      accessor: 'reservation_code',
      width: 150,
      cellStyle: { py: 1, px: 1.5 },
      render: (_value, row) => {
        const reservationCode = row?.reservation_code || row?.reservationCode || '';
        const code = reservationCode ? reservationCode : (row?.id != null ? String(row.id) : '');
        const date = row?.checkout_date || row?.checkoutDate || '';
        return (
          <TableLiteTwoLineCell
            main={fmtDateDMY(date)}
            sub={code}
            subAriaLabel={`Open cleaning ${code || ''}`}
            onSubClick={() => {
              setEditingCleaning(row);
              setEditDrawerOpen(true);
            }}
          />
        );
      },
    },
    {
      header: 'Unit',
      accessor: 'unit_name',
      width: 168,
      cellStyle: { py: 1, px: 1.5 },
      filter: {
        type: 'autocomplete',
        valueAccessor: row => `${row.unit_name ?? row.unitName ?? ''} ${row.unit_city ?? row.unitCity ?? row.city ?? ''}`,
      },
      render: (_value, row) => {
        const unitName = row?.unit_name || row?.unitName || '';
        const city = row?.unit_city || row?.unitCity || row?.city || '';
        return {
          primary: unitName,
          meta: city,
        };
      },
    },
    {
      header: 'Status',
      accessor: 'status',
      width: 110,
      cellStyle: { py: 1, px: 1.5, maxWidth: 110 },
      render: (value, row) => {
        const key = statusKey(row);
        if (!HK_STATUS_LABELS[key]) return value || '';
        return <span style={{ color: key === 'pending' ? '#a16207' : HK_STATUS_COLORS[key] }}>{HK_STATUS_LABELS[key]}</span>;
      },
      filter: {
        type: 'autocomplete',
        valueAccessor: row => HK_STATUS_LABELS[statusKey(row)] || row.status,
      },
    },
    {
      header: 'Type',
      accessor: 'cleaning_type',
      width: 88,
      cellStyle: { py: 1, px: 1.5, maxWidth: 88 },
      filterType: 'autocomplete',
      render: (value, row) => {
        const billToRaw = row?.bill_to ?? row?.billTo ?? '';
        const billTo = billToRaw ? String(billToRaw).toUpperCase() : '';
        const billToLabel =
          billTo === 'OWNERS2' ? 'Owners2'
          : billTo === 'CLIENT' ? 'Client'
          : billTo === 'GUEST' ? 'Guest'
          : billTo === 'HOUSEKEEPERS' ? 'Housekeepers'
          : (billToRaw ? String(billToRaw) : '');

        return {
          primary: capitalizeFirst(value),
          meta: billToLabel,
        };
      },
    },
    {
      header: 'Amounts',
      accessor: 'charged_fee',
      align: 'right',
      width: 160,
      render: (_, row) => ({
        primary: `Charged ${formatCurrency(row.charged_fee ?? row.chargedFee) || '—'}`,
        meta: `Paid ${formatCurrency(cleaningPaid(row)) || '—'}`,
      }),
    },
    {
      header: 'Balance',
      accessor: 'balance',
      align: 'right',
      width: 110,
      render: (_, row) => {
        if (statusKey(row) !== 'reported') return '';
        const charged = row.charged_fee ?? row.chargedFee;
        const paid = cleaningPaid(row);
        if (charged == null && paid == null) return '—';
        const balance = Number(charged ?? 0) - Number(paid ?? 0);
        return (
          <Box component="span" sx={theme => ({ color: balance < 0 ? theme.hausin.colors.danger : 'inherit' })}>
            {formatCurrency(balance)}
          </Box>
        );
      },
    },
    // Removed Laundry column
    { header: 'Notes', accessor: 'notes', width: 220, cellStyle: { py: 1, px: 1.5 } },
  ];


  return (
    <PageScaffold
      title="Cleanings Table"
      layout="table"
      tableToolbar
      stickyHeader={(
        <TableToolbar
          title="Cleanings Table"
          layout="stacked"
          actions={(
            <>
              <Button variant="outlined" onClick={() => setUnitsDrawerOpen(true)}>Units &amp; Fees</Button>
              <Button variant="contained" onClick={() => setDrawerOpen(true)}
                sx={theme => ({ height: theme.hausin.controls.height, bgcolor: theme.hausin.colors.primaryTeal })}>
                + New Cleaning
              </Button>
            </>
          )}
          filters={(
            <>
              <YearMonthPicker label="Month" value={filters.month}
                onChange={month => setFilters(previous => ({ ...previous, month }))}
                sx={{ alignSelf: 'flex-end' }} />
              <TransactionTableFilters fields={fields} suggestions={suggestions} filters={filters}
                setFilters={setFilters} onClear={() => setFilters(emptyFilters)} />
            </>
          )}
        />
      )}
    >
        <AppDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Add Cleaning">
          <HKCleaningsNewFormRHF
            onSaved={() => {
              setDrawerOpen(false);
              fetchData();
            }}
            onCancel={() => setDrawerOpen(false)}
          />
        </AppDrawer>

        <AppDrawer open={unitsDrawerOpen} onClose={() => setUnitsDrawerOpen(false)} title="Active Units &amp; Fees">
          <Box sx={{ width: '100%', maxWidth: 320, overflow: 'visible', mx: 'auto' }}>
            {unitsLoading ? (
              <Stack direction="row" alignItems="center" spacing={1} sx={{ p: 2 }}>
                <CircularProgress size={20} />
                <span>Loading units…</span>
              </Stack>
            ) : unitsError ? (
              <Stack direction="row" alignItems="center" spacing={1} sx={{ p: 2 }}>
                <span style={{ color: 'crimson' }}>{unitsError}</span>
                <IconButton size="small" onClick={fetchActiveUnits} aria-label="refresh">
                  <RefreshIcon fontSize="small" />
                </IconButton>
              </Stack>
            ) : (
              <>
                {/* Tulum Box */}
                <Box sx={{ position: 'relative', overflow: 'visible', border: '1px solid', borderColor: 'divider', borderRadius: 1.5, p: 1.5, pt: 2.5, mb: 2 }}>
                  <Box component="span"
                       sx={{
                         position: 'absolute',
                         top: -3,
                         left: 12,
                         px: 0.75,
                         bgcolor: 'background.paper',
                         fontSize: '0.75rem',
                         fontWeight: 600,
                         zIndex: 2,
                         pointerEvents: 'none'
                       }}>
                    Tulum
                  </Box>
                  <Table
                    size="small"
                    sx={{
                      minWidth: 320,
                      width: '100%',
                      tableLayout: 'fixed',
                      borderCollapse: 'collapse',
                      '& th, & td': {
                        fontSize: '0.75rem',
                        borderBottom: 'none',
                        borderRight: '1px solid rgba(224,224,224,1)',
                        paddingTop: 0.1,
                        paddingBottom: 0.1
                      },
                      '& td': { whiteSpace: 'nowrap' },
                      '& thead th': {
                        borderBottom: '1px solid rgba(224, 224, 224, 1)',
                        paddingTop: 0.5,
                        paddingBottom: 0.5
                      },
                      '& th:last-child, & td:last-child': { borderRight: 'none' },
                      '& thead th:nth-of-type(1), & tbody td:nth-of-type(1)': { width: 140, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' },
                      '& thead th:nth-of-type(2), & tbody td:nth-of-type(2)': { width: 80, maxWidth: 80 },
                      '& thead th:nth-of-type(3), & tbody td:nth-of-type(3)': { width: 80, maxWidth: 80 }
                    }}
                  >
                    <TableHead>
                      <TableRow>
                        <TableCell>Unit</TableCell>
                        <TableCell align="center" width={80}>Fee</TableCell>
                        <TableCell align="center" width={80}>Cost</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {unitsRows.filter(r => String(r.city || '').toLowerCase().includes('tulum')).map(row => {
                        const isEditing = editingRowId === row.id;
                        return (
                          <TableRow key={row.id}>
                            <TableCell>
                              <MuiLink
                                component="button"
                                type="button"
                                onClick={() => {
                                  setRateFormUnit(row);
                                  setRateFormOpen(true);
                                }}
                                underline="hover"
                                sx={{ fontWeight: 600 }}
                              >
                                {row.unitName}
                              </MuiLink>
                            </TableCell>
                            <TableCell align="center" sx={{ textAlign: 'center' }}>
                              {formatCurrency(row.cleaningFee)}
                            </TableCell>
                            <TableCell align="center" sx={{ textAlign: 'center' }}>
                              {isEditing ? (
                                <TextField
                                  size="small"
                                  value={editingValue}
                                  onChange={(e) => setEditingValue(e.target.value)}
                                  placeholder="Enter rate"
                                  inputProps={{ inputMode: 'decimal' }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      saveUnitRateAmount(row.id);
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      setEditingRowId(null);
                                      setEditingValue('');
                                    }
                                  }}
                                  onBlur={() => saveUnitRateAmount(row.id)}
                                  sx={{ width: 70, mx: 'auto' }}
                                />
                              ) : (
                                formatCurrency(row.unitRateAmount)
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {unitsRows.filter(r => String(r.city || '').toLowerCase().includes('tulum')).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} align="center" sx={{ py: 2, color: 'text.secondary' }}>
                            No Tulum units.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </Box>
                {/* Playa del Carmen Box */}
                <Box sx={{ position: 'relative', overflow: 'visible', border: '1px solid', borderColor: 'divider', borderRadius: 1.5, p: 1.5, pt: 2.5, mb: 2 }}>
                  <Box component="span"
                       sx={{
                         position: 'absolute',
                         top: -3,
                         left: 12,
                         px: 0.75,
                         bgcolor: 'background.paper',
                         fontSize: '0.75rem',
                         fontWeight: 600,
                         zIndex: 2,
                         pointerEvents: 'none'
                       }}>
                    Playa del Carmen
                  </Box>
                  <Table
                    size="small"
                    sx={{
                      minWidth: 320,
                      width: '100%',
                      tableLayout: 'fixed',
                      borderCollapse: 'collapse',
                      '& th, & td': {
                        fontSize: '0.75rem',
                        borderBottom: 'none',
                        borderRight: '1px solid rgba(224,224,224,1)',
                        paddingTop: 0.1,
                        paddingBottom: 0.1
                      },
                      '& td': { whiteSpace: 'nowrap' },
                      '& thead th': {
                        borderBottom: '1px solid rgba(224, 224, 224, 1)',
                        paddingTop: 0.5,
                        paddingBottom: 0.5
                      },
                      '& th:last-child, & td:last-child': { borderRight: 'none' },
                      '& thead th:nth-of-type(1), & tbody td:nth-of-type(1)': { width: 140, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' },
                      '& thead th:nth-of-type(2), & tbody td:nth-of-type(2)': { width: 80, maxWidth: 80 },
                      '& thead th:nth-of-type(3), & tbody td:nth-of-type(3)': { width: 80, maxWidth: 80 }
                    }}
                  >
                    <TableHead>
                      <TableRow>
                        <TableCell>Unit</TableCell>
                        <TableCell align="center" width={80}>Fee</TableCell>
                        <TableCell align="center" width={80}>Cost</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {unitsRows.filter(r => String(r.city || '').toLowerCase().includes('playa del carmen')).map(row => (
                        <TableRow key={row.id}>
                          <TableCell>
                            <MuiLink
                              component="button"
                              type="button"
                              onClick={() => {
                                setRateFormUnit(row);
                                setRateFormOpen(true);
                              }}
                              underline="hover"
                              sx={{ fontWeight: 600 }}
                            >
                              {row.unitName}
                            </MuiLink>
                          </TableCell>
                          <TableCell align="center" sx={{ textAlign: 'center' }}>
                            {formatCurrency(row.cleaningFee)}
                          </TableCell>
                          <TableCell align="center" sx={{ textAlign: 'center' }}>
                            {/* Keep blank for now; column exists to align with Tulum */}
                            {' '}
                          </TableCell>
                        </TableRow>
                      ))}
                      {unitsRows.filter(r => String(r.city || '').toLowerCase().includes('playa del carmen')).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} align="center" sx={{ py: 2, color: 'text.secondary' }}>
                            No Playa del Carmen units.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </Box>
              </>
            )}
          </Box>
        </AppDrawer>

        <AppDrawer open={editDrawerOpen} onClose={() => setEditDrawerOpen(false)} title="Edit Cleaning">
          {editingCleaning && (
            <HKCleaningsEditFormRHF
              cleaning={editingCleaning}
              onSuccess={() => {
                setEditDrawerOpen(false);
                fetchData();
              }}
              onCancel={() => setEditDrawerOpen(false)}
            />
          )}
        </AppDrawer>

        <HKCleaningsRateForm
          open={rateFormOpen}
          onClose={() => setRateFormOpen(false)}
          unit={rateFormUnit}
          onSaved={() => {
            setRateFormOpen(false);
            fetchActiveUnits();
          }}
        />
        {/* Table area in scaffold's scroll */}
        <Box sx={{ display: 'flex', flex: 1, minHeight: 0, height: '100%' }}>
          <TableLite
            columns={columns}
            rows={sortedRows}
            loading={loading}
            error={error}
            useParentScroll={false}
            height="100%"
            defaultStringTransform={null}
            enableFilters
            filterValues={filters}
            onFilterChange={(key, value) => setFilters(previous => ({ ...previous, [key]: value }))}
            showHeaderFilters={false}
            visualVariant="hausin"
          />
        </Box>
      </PageScaffold>
  );
};

export default HKCleaningsView;

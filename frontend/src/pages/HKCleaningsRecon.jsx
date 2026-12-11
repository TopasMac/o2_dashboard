import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageScaffold from '../components/layout/PageScaffold';
import AppDrawer from '../components/common/AppDrawer';
import HKCleaningsEditFormRHF from '../components/forms/HKCleaningsEditFormRHF';
import TableLiteTwoLineCell from '../components/layout/TableLiteTwoLineCell';
import api from '../api';
import HKCancelDialog from '../components/common/HKCancelDialog';
import HKReconMonthNotesDrawer from '../components/drawers/HKReconMonthNotesDrawer';
import {
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Divider,
  Dialog, DialogTitle, DialogContent, DialogActions,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Popover,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import TextField from '@mui/material/TextField';
import YearMonthPicker from '../components/layout/components/YearMonthPicker';
import IconButton from '@mui/material/IconButton';
import SaveIcon from '@mui/icons-material/Save';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  HK_STATUS_COLORS,
  HK_STATUS_LABELS,
  displayStatusAfterChoice,
  reportStatusFromChoice,
} from '../utils/hkStatus';


function ymNow() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(ym) {
  const raw = (ym ?? '').toString().trim();
  const m = raw.match(/^(\d{4})-(\d{2})$/);
  if (!m) return raw;
  const y = m[1];
  const mm = m[2];
  return `${mm}-${y}`;
}

function formatMoneyEU(n) {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return '0,00';
  return num.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const statusColor = (v) => HK_STATUS_COLORS[v] || HK_STATUS_COLORS.pending;

const FILTER_STATUS_VALUES = ['pending', 'done', 'reported', 'needs_review', 'cancelled'];

// Helper to normalize booking fields
const normalizeBookingField = (b, keys, fallback = '') => {
  for (const k of keys) {
    const v = b?.[k];
    if (v !== null && v !== undefined && String(v).trim() !== '') return v;
  }
  return fallback;
};

const RECON_CITIES = ['Tulum', 'Playa del Carmen'];

const isPlayaCleaning = (row) =>
  String(row?.city ?? row?.unit_city ?? row?.unitCity ?? '')
    .toLowerCase()
    .includes('playa');

const moneyToNum = (v) => {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

const cents = value => Math.round(moneyToNum(value) * 100);
const overCharged = row => cents(row.cleaning_cost) + cents(row.laundry_cost) > cents(row.charged_cost);
const aboveNormal = row => row.expected_cost != null && cents(row.cleaning_cost) > cents(row.expected_cost);

const amountKey = value => String(value ?? '').trim() === '' ? null : Number(String(value).replace(',', '.'));

function savedRow(row) {
  const status = row.status === 'cancelled' ? 'cancelled' : row.display_status || displayStatusAfterChoice(row, row.report_status);
  return { ...row, notes: row.notes ?? row.resolution ?? '', display_status: status,
    saved: { status, cleaning_cost: row.cleaning_cost, laundry_cost: row.laundry_cost, notes: row.notes ?? row.resolution ?? '' } };
}

function changeCount(row) {
  return Number(amountKey(row.cleaning_cost) !== amountKey(row.saved.cleaning_cost))
    + Number(amountKey(row.laundry_cost) !== amountKey(row.saved.laundry_cost))
    + Number(row.notes !== row.saved.notes) + Number(row.display_status !== row.saved.status);
}

export default function HKCleaningsRecon({ useRouteGuard = () => null }) {
  const [month, setMonth] = useState(ymNow());
  const city = RECON_CITIES[0];

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(null);
  const [cancelRow, setCancelRow] = useState(null);
  const saving = useRef(new Set());
  const [clearedZero, setClearedZero] = useState(null);
  const [editingNote, setEditingNote] = useState(null);
  const [pendingFilter, setPendingFilter] = useState(null);
  const unsaved = rows.reduce((count, row) => count + changeCount(row), 0);
  const blocker = useRouteGuard(unsaved > 0);
  useEffect(() => {
    if (!unsaved) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  function changeFilter(action) {
    if (unsaved) setPendingFilter(() => action);
    else action();
  }

  function discardAndProceed() {
    if (blocker?.state === 'blocked') { blocker.proceed(); return; }
    setRows(previous => previous.map(row => ({ ...row, ...row.saved, status: row.status, display_status: row.saved.status })));
    setEditingNote(null);
    pendingFilter?.();
    setPendingFilter(null);
  }

  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [editingCleaning, setEditingCleaning] = useState(null);
  const [cityFilter, setCityFilter] = useState(''); // '' = All
  const [statusFilter, setStatusFilter] = useState(''); // '' = All

  const [unitFilter, setUnitFilter] = useState(null); // string unit_name or null
  const [warningFilter, setWarningFilter] = useState('');

  const [monthNotesOpen, setMonthNotesOpen] = useState(false);
  const [monthNotesLoading, setMonthNotesLoading] = useState(false);
  const [monthNotesHasValue, setMonthNotesHasValue] = useState(false);
  const [monthNotesAllDone, setMonthNotesAllDone] = useState(false);
  const [monthNotesOpenCount, setMonthNotesOpenCount] = useState(0);
  const [monthNotesCity, setMonthNotesCity] = useState(city);


  // Month bookings popover (per unit)
  const [bookingsByKey, setBookingsByKey] = useState({}); // { ["YYYY-MM::unitId"]: [] }
  const [bookingsLoadingByKey, setBookingsLoadingByKey] = useState({});
  const [bookingsErrorByKey, setBookingsErrorByKey] = useState({});
  const [bookingsAnchorEl, setBookingsAnchorEl] = useState(null);
  const [bookingsOpenKey, setBookingsOpenKey] = useState(null);
  const [bookingsOpenUnitName, setBookingsOpenUnitName] = useState('');

  const makeBookingsKey = (m, unitId) => `${m}::${unitId}`;

  const fetchUnitMonthBookings = useCallback(async (m, unitId) => {
    if (!m || !unitId) return;
    const key = makeBookingsKey(m, unitId);

    // Cache hit: do not refetch.
    if (Array.isArray(bookingsByKey[key])) return;
    if (bookingsLoadingByKey[key]) return;

    setBookingsLoadingByKey((p) => ({ ...p, [key]: true }));
    setBookingsErrorByKey((p) => ({ ...p, [key]: '' }));

    try {
      const q = new URLSearchParams({ mode: 'recon', month: m, unitId: String(unitId) }).toString();
      const res = await api.get(`/api/bookings?${q}`);
      const json = res?.data;
      const arr = Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.rows)
          ? json.rows
          : Array.isArray(json)
            ? json
            : [];
      setBookingsByKey((p) => ({ ...p, [key]: arr }));
    } catch (e) {
      const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || String(e);
      setBookingsErrorByKey((p) => ({ ...p, [key]: msg }));
      setBookingsByKey((p) => ({ ...p, [key]: [] }));
    } finally {
      setBookingsLoadingByKey((p) => ({ ...p, [key]: false }));
    }
  }, [bookingsByKey, bookingsLoadingByKey]);

  const closeBookingsPopover = () => {
    setBookingsAnchorEl(null);
    setBookingsOpenKey(null);
    setBookingsOpenUnitName('');
  };

  // Renders the content of the bookings popover
  const renderBookingsPopoverContent = () => {
    if (!bookingsOpenKey) return null;

    const isLoading = !!bookingsLoadingByKey[bookingsOpenKey];
    const errMsg = bookingsErrorByKey[bookingsOpenKey];
    const items = bookingsByKey[bookingsOpenKey] || [];

    const status = (b) => normalizeBookingField(b, ['status', 'booking_status', 'bookingStatus'], '').toString();
    const source = (b) => normalizeBookingField(b, ['source', 'channel'], '').toString();
    const url = (b) => normalizeBookingField(b, ['reservation_url', 'reservationUrl', 'url', 'link'], '').toString();

    const formatShortDate = (d) => {
      const s = (d ?? '').toString().trim();
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return s;
      return `${m[3]}/${m[2]}`;
    };

    const fmtRange = (b) => {
      const ci = normalizeBookingField(b, ['check_in', 'checkIn', 'check_in_date', 'start_date', 'startDate'], '');
      const co = normalizeBookingField(b, ['check_out', 'checkOut', 'check_out_date', 'end_date', 'endDate'], '');
      const ciF = ci ? formatShortDate(ci) : '';
      const coF = co ? formatShortDate(co) : '';
      if (ciF && coF) return `${ciF} - ${coF}`;
      return ciF || coF || '—';
    };

    const formatStatusLabel = (s) => {
      const raw = (s ?? '').toString().trim();
      if (!raw) return '';
      const t = raw.replace(/_/g, ' ');
      return t.charAt(0).toUpperCase() + t.slice(1);
    };

    const isCancelled = (b) => {
      const s = status(b).toLowerCase();
      return s.includes('cancel');
    };

    const guestLine = (b) => {
      const guest = normalizeBookingField(b, ['guest_name', 'guestName', 'guest'], '').toString();
      const st = formatStatusLabel(status(b));
      return `${guest || 'Reservation'}${st ? ` * (${st})` : ''}`;
    };

    const sortedItems = [...items].sort((a, b) => {
      const ac = isCancelled(a) ? 1 : 0;
      const bc = isCancelled(b) ? 1 : 0;
      return ac - bc;
    });

    return (
      <Box sx={{ width: 420, p: 1.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
            {bookingsOpenUnitName || 'Unit'} • {formatMonthLabel(month)}
          </Typography>
          <IconButton
            size="small"
            aria-label="Close"
            onClick={closeBookingsPopover}
            sx={{
              p: 0.25,
              color: '#6b7280',
              '&:hover': { color: '#111827', backgroundColor: 'rgba(17, 24, 39, 0.06)' },
              flex: '0 0 auto',
            }}
          >
            <CloseIcon fontSize="small" sx={{ display: 'block' }} />
          </IconButton>
        </Box>
        <Typography variant="caption" color="text.secondary">
          Month bookings
        </Typography>

        <Divider sx={{ my: 1 }} />

        {isLoading ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2 }}>
            <CircularProgress size={18} />
            <Typography variant="body2" color="text.secondary">Loading…</Typography>
          </Box>
        ) : errMsg ? (
          <Typography variant="body2" sx={{ color: 'error.main', py: 1 }}>
            {errMsg}
          </Typography>
        ) : items.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
            No bookings in this month.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {sortedItems.slice(0, 10).map((b, idx) => (
              <Box
                key={normalizeBookingField(b, ['id', 'booking_id', 'confirmation_code'], idx)}
                sx={{
                  border: '1px solid #e5e7eb',
                  borderRadius: 1,
                  p: 1,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
                  <Box sx={{ minWidth: 0, flex: '1 1 auto' }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                      {guestLine(b)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {fmtRange(b)}
                    </Typography>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flex: '0 0 auto' }}>
                    {source(b) ? (
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {source(b)}
                      </Typography>
                    ) : null}

                    {url(b) ? (
                      <Tooltip title="Open in new tab">
                        <span>
                          <IconButton
                            size="small"
                            onClick={() => window.open(url(b), '_blank', 'noopener,noreferrer')}
                            sx={{ p: 0.25, color: '#1e6f68' }}
                            aria-label="Open reservation"
                          >
                            <OpenInNewIcon fontSize="small" sx={{ display: 'block' }} />
                          </IconButton>
                        </span>
                      </Tooltip>
                    ) : null}
                  </Box>
                </Box>
              </Box>
            ))}

            {items.length > 10 ? (
              <Typography variant="caption" color="text.secondary">
                Showing 10 of {items.length}
              </Typography>
            ) : null}
          </Box>
        )}
      </Box>
    );
  };


  const unitOptions = useMemo(() => {
    const set = new Set();
    for (const r of rows) {
      const name = (r.unit_name ?? '').toString().trim();
      if (name) set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const rowsToRender = useMemo(() => {
    let out = rows;

    if (cityFilter) {
      out = out.filter((r) => (r.city ?? '').toString() === cityFilter);
    }

    if (statusFilter) {
      out = out.filter((r) => {
        return r.saved.status === statusFilter;
      });
    }

    if (unitFilter) {
      const needle = unitFilter.toString().trim().toLowerCase();
      out = out.filter((r) => (r.unit_name ?? '').toString().toLowerCase() === needle);
    }

    if (warningFilter) {
      const matches = warningFilter === 'loss' ? overCharged : aboveNormal;
      out = out.filter(row => matches({ ...row, ...row.saved }));
    }

    return out;
  }, [rows, cityFilter, statusFilter, unitFilter, warningFilter]);

  const canSave = useMemo(() => rows.length > 0, [rows.length]);

  const headerStats = useMemo(() => {
    const toNum = (v) => {
      const n = Number(String(v ?? '').replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    };

    // Only cleanings marked as reported count towards Charged, Cost and Net.
    const summarize = (list) => {
      let charged = 0;
      let cost = 0;
      let savedRows = 0;
      for (const r of list) {
        if (r.saved.status !== 'reported') continue;
        savedRows += 1;
        charged += toNum(r.charged_cost);
        cost += toNum(r.saved.cleaning_cost) + toNum(r.saved.laundry_cost);
      }
      return { totalRows: list.length, savedRows, charged, cost, net: charged - cost };
    };

    const inCity = (name) => rows.filter((r) => (r.city ?? '').toString() === name);
    const scoped = cityFilter ? inCity(cityFilter) : rows;
    const byCity = cityFilter
      ? null
      : ['Playa del Carmen', 'Tulum'].map((name) => ({ city: name, ...summarize(inCity(name)) }));

    return {
      ...summarize(scoped),
      byCity,
      fmt: (n) => formatMoneyEU(n),
    };
  }, [rows, cityFilter]);

 const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const q = new URLSearchParams({ month, cities: RECON_CITIES.join(',') }).toString();
      const res = await api.get(`/api/hk-reconcile?${q}`);
      const json = res?.data;
      const arr = Array.isArray(json?.data) ? json.data : [];
      setRows(previous => arr.map(item => {
        const draft = previous.find(row => row.id === item.id);
        return draft && changeCount(draft) ? draft : savedRow(item);
      }));
    } catch (e) {
      setErr(e?.response?.data?.message || e?.response?.data?.error || e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [month]);

  const refreshMonthNotesSummary = useCallback(async () => {
    setMonthNotesLoading(true);
    try {
      const responses = await Promise.all(
        RECON_CITIES.map((noteCity) => {
          const q = new URLSearchParams({ month, city: noteCity }).toString();
          return api.get(`/api/hk-reconcile/notes?${q}`);
        }),
      );
      const items = responses.flatMap((res) => {
        const data = res?.data?.data;
        return Array.isArray(data) ? data : [];
      });
      const hasAny = items.length > 0;
      const openCount = items.filter((it) => String(it?.status ?? '').toLowerCase() === 'open').length;
      const allDone = hasAny && openCount === 0;

      setMonthNotesHasValue(hasAny);
      setMonthNotesAllDone(allDone);
      setMonthNotesOpenCount(openCount);
    } catch (e) {
      // Non-blocking: don't break page load if notes fail.
      setErr((prev) => prev || (e?.response?.data?.message || e?.response?.data?.error || e?.message || String(e)));
      setMonthNotesHasValue(false);
      setMonthNotesAllDone(false);
      setMonthNotesOpenCount(0);
    } finally {
      setMonthNotesLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
    refreshMonthNotesSummary();
  }, [load, refreshMonthNotesSummary]);


  const updateRow = (id, patch) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        return { ...r, ...patch };
      }),
    );
  };

  const recomputeTotal = (row) => {
    const c = parseFloat(String(row.cleaning_cost ?? '0').replace(',', '.')) || 0;
    const l = parseFloat(String(row.laundry_cost ?? '0').replace(',', '.')) || 0;
    return (c + l).toFixed(2);
  };

  async function saveRow(row, status = row.display_status) {
    if (!changeCount(row)) { setEditingNote(null); return; }
    if (saving.current.has(row.id)) return;
    saving.current.add(row.id);
    updateRow(row.id, { saving: true });
    setErr(null);
    try {
      const query = new URLSearchParams({ month, city: row.city });
      const { data } = await api.put(`/api/hk-reconcile/${row.id}?${query}`, {
        row_status: status, previous_status: row.saved.status,
        report_status: status === 'cancelled' ? row.report_status : reportStatusFromChoice(status),
        cleaning_cost: amountKey(row.cleaning_cost) === null ? null : row.cleaning_cost,
        laundry_cost: amountKey(row.laundry_cost) === null ? null : row.laundry_cost,
        notes: row.notes, note_changed: row.notes !== row.saved.notes,
      });
      const updated = data?.updated || {};
      updateRow(row.id, savedRow({ ...row, status: updated.status ?? row.status,
        report_status: updated.report_status ?? reportStatusFromChoice(status), display_status: status, saving: false }));
      setEditingNote(current => current === row.id ? null : current);
      if (row.notes !== row.saved.notes) refreshMonthNotesSummary();
    } catch (error) {
      updateRow(row.id, { saving: false });
      setErr(error.response?.data?.message || error.message);
    } finally {
      saving.current.delete(row.id);
    }
  }

  function amountInput(row, field) {
    const key = `${row.id}:${field}`;
    return {
      value: clearedZero === key ? '' : row[field] ?? '',
      onFocus: () => setClearedZero(amountKey(row[field]) === 0 ? key : null),
      onChange: event => {
        setClearedZero(null);
        updateRow(row.id, { [field]: event.target.value });
      },
      onBlur: () => {
        setClearedZero(null);
        autoSaveRow(row);
      },
    };
  }

  function autoSaveRow(row) {
    if (!['pending', 'done'].includes(row.saved.status) || row.display_status !== row.saved.status
        || row.notes !== row.saved.notes || !changeCount(row)) return;
    const ready = value => amountKey(value) !== null && Number.isFinite(amountKey(value)) && amountKey(value) >= 0;
    if (ready(row.cleaning_cost) && (isPlayaCleaning(row) || ready(row.laundry_cost))) {
      saveRow(row, 'reported');
    }
  }

  function changeReportStatus(row, status) {
    if (status === 'cancelled') setCancelRow(row);
    else updateRow(row.id, { display_status: status });
  }

  const openCleaning = async (hkCleaningId) => {
    if (!hkCleaningId) return;
    setErr(null);
    try {
      // Try to fetch the full HK cleaning record (same object shape as HKCleaningsView expects)
      const res = await api.get(`/api/hk-cleanings/${hkCleaningId}`);
      const json = res?.data;
      const rec = json?.data ?? json;
      setEditingCleaning(rec);
    } catch (e) {
      // Fallback: open with minimal data so user can at least see something
      setEditingCleaning({ id: hkCleaningId });
    }
    setEditDrawerOpen(true);
  };

  // Sum of fixed column widths below (120*9 + 240 = 1320)
  const BASE_TABLE_MIN_WIDTH = 1320;
  const NOTES_DRAWER_WIDTH = 500;

  return (
    <PageScaffold
      title="HK Reconciliation"
      subtitle="Manual housekeeper report (cleaning + laundry) for monthly reconciliation"
      layout="table"
      stickyHeader={
        <Box sx={{ width: '100%' }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
            <YearMonthPicker
              value={month}
              onChange={(value) => changeFilter(() => setMonth(value))}
              label="Month"
              size="small"
              sx={{ width: 180 }}
            />

            <FormControl size="small" sx={{ width: 180 }}>
              <InputLabel id="hk-recon-city">City</InputLabel>
              <Select
                labelId="hk-recon-city"
                value={cityFilter}
                label="City"
                onChange={({ target: { value } }) => changeFilter(() => setCityFilter(value))}
              >
                <MenuItem value="">
                  <Typography variant="body2" color="text.secondary">All</Typography>
                </MenuItem>
                {RECON_CITIES.map((cityOption) => (
                  <MenuItem key={cityOption} value={cityOption}>
                    <Typography variant="body2">{cityOption}</Typography>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" sx={{ width: 160 }}>
              <InputLabel id="hk-recon-status">Status</InputLabel>
              <Select
                labelId="hk-recon-status"
                value={statusFilter}
                label="Status"
                onChange={({ target: { value } }) => changeFilter(() => setStatusFilter(value))}
              >
                <MenuItem value="">
                  <Typography variant="body2" color="text.secondary">All</Typography>
                </MenuItem>
                {FILTER_STATUS_VALUES.map((value) => (
                  <MenuItem key={value} value={value}>
                    <Typography variant="body2" sx={{ color: statusColor(value) }}>{HK_STATUS_LABELS[value]}</Typography>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {[['loss', 'Total above Charged'], ['normal', 'Paid above normal']].map(([value, label]) => (
              <Button key={value} size="small" aria-pressed={warningFilter === value}
                variant={warningFilter === value ? 'contained' : 'outlined'}
                onClick={() => changeFilter(() => setWarningFilter(current => current === value ? '' : value))}
                sx={{ textTransform: 'none' }}>{label}</Button>
            ))}

            {/* Summary metrics block */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
              <Box sx={{ display: 'flex', flexDirection: 'column', lineHeight: 1, gap: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.05, whiteSpace: 'nowrap' }}>
                  Rows: <b>{headerStats.totalRows}</b>&nbsp;&nbsp; Charged: <b>{headerStats.fmt(headerStats.charged)}</b>
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.05, whiteSpace: 'nowrap' }}>
                  Saved: <b>{headerStats.savedRows}</b>&nbsp;&nbsp; Cost: <b>{headerStats.fmt(headerStats.cost)}</b>
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', flexDirection: 'column', lineHeight: 1, gap: 0 }}>
                {(headerStats.byCity
                  ? [...headerStats.byCity.map((c) => ({ ...c, city: c.city.startsWith('Playa') ? 'Playa' : c.city })),
                      { city: 'Net Total', net: headerStats.net, total: true }]
                  : [{ city: 'Net', net: headerStats.net, plain: true }]
                ).map((item) => (
                  <Typography
                    key={item.city}
                    variant="body2"
                    sx={{
                      whiteSpace: 'nowrap',
                      lineHeight: 1.2,
                      fontWeight: item.total ? 700 : 400,
                      color: item.net > 0 ? '#1e6f68' : item.net < 0 ? '#dc2626' : 'text.secondary',
                    }}
                  >
                    {item.plain ? 'Net' : item.city}:{' '}
                    <b>{item.net >= 0 ? '+' : ''}{headerStats.fmt(item.net)}</b>
                  </Typography>
                ))}
              </Box>
            </Box>

            <Box sx={{ flex: 1 }} />

            <Button
              variant={monthNotesHasValue ? 'contained' : 'outlined'}
              size="small"
              onClick={async () => {
                setMonthNotesCity(city);
                await refreshMonthNotesSummary();
                setMonthNotesOpen(true);
              }}
              disabled={monthNotesLoading}
              sx={{ textTransform: 'none' }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <span>Month notes</span>
                {monthNotesHasValue ? (
                  monthNotesAllDone ? (
                    <Box
                      sx={{
                        px: 0.75,
                        borderRadius: 1,
                        fontSize: 11,
                        fontWeight: 700,
                        bgcolor: '#1e6f68',
                        color: '#fff',
                        lineHeight: 1.6,
                      }}
                    >
                      ✓
                    </Box>
                  ) : monthNotesOpenCount > 0 ? (
                    <Box
                      sx={{
                        minWidth: 18,
                        px: 0.75,
                        borderRadius: 10,
                        fontSize: 11,
                        fontWeight: 700,
                        bgcolor: '#f97316',
                        color: '#fff',
                        textAlign: 'center',
                        lineHeight: 1.6,
                      }}
                    >
                      {monthNotesOpenCount > 9 ? '9+' : monthNotesOpenCount}
                    </Box>
                  ) : null
                ) : null}
              </Box>
            </Button>

          </Box>

          {err ? (
            <Typography sx={{ mt: 1, color: 'error.main' }}>
              {err}
            </Typography>
          ) : null}
        </Box>
      }
    >

      <Box
        sx={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          height: 'calc(100vh - 260px)',
          width: '100%',
        }}
      >
        <Paper
          variant="outlined"
          sx={{
            // Let the TableContainer own scrolling; don't clip horizontal scrollbar.
            overflow: 'visible',
            display: 'flex',
            flex: 1,
            minWidth: 0,
            flexDirection: 'column',
            transition: 'width 150ms ease',
          }}
        >
          <Divider />
          <TableContainer
            sx={{
              width: '100%',
              minWidth: 0,
              flex: 1,
              maxHeight: '100%',
              // Ensure horizontal + vertical scrollbars appear when needed
              overflowX: 'auto',
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
            }}
          >
              <Table
                size="small"
                stickyHeader
                sx={{
                  // Fill available width (removes the right-side gap)
                  width: '100%',
                  // But never shrink below the base width (enables horizontal scroll when drawer reduces space)
                  minWidth: `${BASE_TABLE_MIN_WIDTH}px`,
                  tableLayout: 'fixed',
                }}
              >
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, fontWeight: 700 }}>Cleaning</TableCell>
                <TableCell sx={{ width: 140, minWidth: 140, maxWidth: 140, fontWeight: 700 }}>
                  <Autocomplete
                    size="small"
                    options={unitOptions}
                    value={unitFilter}
                    onChange={(_e, v) => changeFilter(() => setUnitFilter(v))}
                    clearOnEscape
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        variant="standard"
                        placeholder="Unit"
                        InputProps={{
                          ...params.InputProps,
                          style: { fontWeight: 700 },
                        }}
                      />
                    )}
                  />
                </TableCell>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, fontWeight: 700, textAlign: 'center' }}>Type</TableCell>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, fontWeight: 700, textAlign: 'center' }}>Paid</TableCell>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, fontWeight: 700, textAlign: 'center' }}>Laundry</TableCell>
                {/* <TableCell sx={{ width: 100, minWidth: 100, maxWidth: 100, fontWeight: 700, textAlign: 'center' }}>Total</TableCell> */}
                <TableCell sx={{ width: 140, minWidth: 140, maxWidth: 140, fontWeight: 700, textAlign: 'center' }}>Result</TableCell>
                <TableCell sx={{ width: 240, minWidth: 240, maxWidth: 240, fontWeight: 700 }}>Notes</TableCell>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, textAlign: 'center' }}>
                  <Select
                    variant="standard"
                    size="small"
                    value={statusFilter}
                    onChange={({ target: { value } }) => changeFilter(() => setStatusFilter(value))}
                    displayEmpty
                    renderValue={(v) => {
                      if (!v) return 'Status';
                      return HK_STATUS_LABELS[v] || 'Status';
                    }}
                    sx={{
                      minWidth: 90,
                      fontWeight: 700,
                      color: statusFilter === 'cancelled' ? statusColor('cancelled') : 'inherit',
                      '& .MuiSelect-select': {
                        textAlign: 'center',
                        paddingRight: '20px',
                      },
                    }}
                  >
                    <MenuItem value="">
                      <Typography variant="body2" color="text.secondary">All</Typography>
                    </MenuItem>
                    {FILTER_STATUS_VALUES.map((value) => (
                      <MenuItem key={value} value={value}>
                        <Typography variant="body2" sx={{ color: statusColor(value) }}>{HK_STATUS_LABELS[value]}</Typography>
                      </MenuItem>
                    ))}
                  </Select>
                </TableCell>
                <TableCell sx={{ width: 120, minWidth: 120, maxWidth: 120, fontWeight: 700, textAlign: 'right' }}>Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {rowsToRender.map((r) => {
                const total = recomputeTotal(r);
                const dirtyTotal = r.total_cost !== total;
                const cleaningCode = r.hk_cleaning_id ? `HK-${r.hk_cleaning_id}` : '—';
                const noteStatusRaw = (r.resolution_status ?? r.resolutionStatus ?? '').toString().toLowerCase().trim();
                const noteBorderColor = noteStatusRaw === 'done'
                  ? '#1e6f68' // teal
                  : noteStatusRaw === 'open'
                    ? '#f59e0b' // amber
                    : null;

                const noteBorderSx = noteBorderColor
                  ? {
                      '& .MuiOutlinedInput-notchedOutline': { borderColor: noteBorderColor },
                      '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: noteBorderColor },
                      '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: noteBorderColor },
                    }
                  : {};
                // Format date as dd-mm-yyyy
                const formattedDate = r.service_date
                  ? r.service_date.split('-').reverse().join('-')
                  : '—';
                const rowStatus = r.display_status;

                // Compute charged, total, diff, and color
                const chargedVal = Number(r.charged_cost ?? (dirtyTotal ? total : (r.total_cost ?? total)) ?? 0);
                const totalVal = Number(total ?? 0);
                const diffVal = chargedVal - totalVal;

                const overExpected = aboveNormal(r);
                const overExpectedSx = overExpected
                  ? {
                      '& .MuiOutlinedInput-notchedOutline': { borderColor: '#C47D00' },
                      '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#C47D00' },
                      '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#C47D00' },
                    }
                  : {};

                return (
                  <TableRow key={r.id} hover>
                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120 }}>
                      <TableLiteTwoLineCell
                        className="o2-two-line-click"
                        main={formattedDate}
                        sub={
                          r.hk_cleaning_id ? (
                            <span
                              className="o2-cell-meta"
                              onClick={() => openCleaning(r.hk_cleaning_id)}
                            >
                              {cleaningCode}
                            </span>
                          ) : (
                            cleaningCode
                          )
                        }
                      />
                    </TableCell>

                    <TableCell sx={{ py: 0.5, width: 140, minWidth: 140, maxWidth: 140, overflow: 'visible' }}>
                      <Box
                        sx={{
                          width: 140,
                          minWidth: 0,
                          minHeight: 40,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 0.5,
                          overflow: 'visible',
                        }}
                      >
                        <Typography
                          variant="body2"
                          color="text.primary"
                          sx={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            flex: '1 1 auto',
                            minWidth: 0,
                          }}
                        >
                          {r.unit_name ?? ''}
                        </Typography>

                        {(r.unit_id ?? r.unitId) ? (
                          <Tooltip title="Month bookings">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Show month bookings"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const unitId = r.unit_id ?? r.unitId;
                                  if (!unitId) return;
                                  const key = makeBookingsKey(month, unitId);
                                  setBookingsAnchorEl(e.currentTarget);
                                  setBookingsOpenKey(key);
                                  setBookingsOpenUnitName((r.unit_name ?? '').toString());
                                  await fetchUnitMonthBookings(month, unitId);
                                }}
                                sx={{
                                  p: 0.1,
                                  flex: '0 0 auto',
                                  color: '#6b7280',
                                  '&:hover': {
                                    color: '#111827',
                                    backgroundColor: 'rgba(17, 24, 39, 0.06)',
                                  },
                                }}
                              >
                                <ExpandMoreIcon fontSize="small" sx={{ display: 'block' }} />
                              </IconButton>
                            </span>
                          </Tooltip>
                        ) : null}
                      </Box>
                    </TableCell>

                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120, textAlign: 'center' }}>
                      <Box
                        sx={{
                          width: 120,
                          minHeight: 40,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Typography variant="body2" color="text.secondary">
                          {r.cleaning_type
                            ? r.cleaning_type.charAt(0).toUpperCase() + r.cleaning_type.slice(1)
                            : '—'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" noWrap>
                          {(() => {
                            const raw = (r.bill_to ?? '').toString().trim().toUpperCase();
                            if (raw === 'OWNERS2') return 'O2';
                            if (raw === 'CLIENT') return 'Client';
                            if (raw === 'GUEST') return 'Guest';
                            return raw || '—';
                          })()}
                          {r.expected_cost != null ? (
                            <>
                              {' '}•{' '}
                              {formatMoneyEU(r.expected_cost)}
                            </>
                          ) : null}
                        </Typography>
                      </Box>
                    </TableCell>


                    {/* Cleaning cost */}
                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120, textAlign: 'center' }}>
                      <TextField
                        disabled={r.saving}
                        {...amountInput(r, 'cleaning_cost')}
                        size="small"
                        variant="outlined"
                        sx={{ width: 96, mx: 'auto', ...overExpectedSx }}
                        inputProps={{ 'aria-label': 'Paid', inputMode: 'decimal', style: { textAlign: 'center' } }}
                      />
                    </TableCell>

                    {/* Laundry */}
                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120, textAlign: 'center' }}>
                      {isPlayaCleaning(r) && rowStatus !== 'reported' ? (
                        moneyToNum(r.laundry_cost) > 0 ? `${formatMoneyEU(r.laundry_cost)} MXN` : '—'
                      ) : (
                        <TextField
                          disabled={r.saving}
                          {...amountInput(r, 'laundry_cost')}
                          size="small"
                          variant="outlined"
                          sx={{ width: 96, mx: 'auto' }}
                          inputProps={{ 'aria-label': 'Laundry', inputMode: 'decimal', style: { textAlign: 'center' } }}
                        />
                      )}
                    </TableCell>

                    {/* Result (Paid + Charged + Diff) */}
                    <TableCell sx={{ py: 0.5, width: 140, minWidth: 140, maxWidth: 140, textAlign: 'center' }}>
                      <Box
                        sx={{
                          width: '100%',
                          minHeight: 40,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'center',
                          gap: 0.25,
                        }}
                      >
                        {/* Paid (Total) */}
                        <Box sx={{ display: 'flex', alignItems: 'center' }}>
                          <Typography component="span" variant="caption" sx={{ mr: 0.5, color: '#6b7280' }}>
                            P
                          </Typography>
                          <Typography component="span" variant="body2" color="text.primary">
                            {formatMoneyEU(dirtyTotal ? total : (r.total_cost ?? total))}
                          </Typography>
                        </Box>

                        {/* Charged + Diff */}
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Box sx={{ display: 'flex', alignItems: 'center' }}>
                            <Typography component="span" variant="caption" sx={{ mr: 0.5, color: '#6b7280' }}>
                              C
                            </Typography>
                            <Typography component="span" variant="body2" color="text.secondary">
                              {formatMoneyEU(chargedVal)}
                            </Typography>
                          </Box>

                          <Typography
                            component="span"
                            variant="caption"
                            sx={{
                              color:
                                diffVal > 0
                                  ? '#1e6f68'
                                  : diffVal < 0
                                    ? '#dc2626'
                                    : '#6b7280',
                            }}
                          >
                            {diffVal >= 0 ? '+' : ''}{formatMoneyEU(diffVal)}
                          </Typography>
                        </Box>
                      </Box>
                    </TableCell>

                    <TableCell sx={{ py: 0.5, width: 240, minWidth: 240, maxWidth: 240 }}>
                      <TextField
                        value={r.notes}
                        multiline
                        minRows={editingNote === r.id ? 3 : 1}
                        maxRows={editingNote === r.id ? 10 : 1}
                        onFocus={() => setEditingNote(r.id)}
                        onChange={event => updateRow(r.id, { notes: event.target.value })}
                        disabled={r.saving}
                        inputProps={{ 'aria-label': 'Notes' }}
                        size="small"
                        placeholder="Optional"
                        sx={{ width: '100%', ...noteBorderSx }}
                      />
                    </TableCell>
                    
                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120, textAlign: 'center' }}>
                      <Box sx={{ width: 120, minHeight: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Select
                          size="small"
                          value={rowStatus}
                          onChange={(e) => changeReportStatus(r, e.target.value)}
                          disabled={loading || r.saving}
                          sx={{
                            width: 110,
                            color: statusColor(rowStatus),
                            '& .MuiSelect-icon': { color: statusColor(rowStatus) },
                          }}
                        >
                          {FILTER_STATUS_VALUES.map((value) => (
                            <MenuItem key={value} value={value}>
                              <Typography variant="body2" sx={{ color: statusColor(value) }}>
                                {value === 'needs_review' ? 'Needs Review' : HK_STATUS_LABELS[value]}
                              </Typography>
                            </MenuItem>
                          ))}
                        </Select>
                      </Box>
                    </TableCell>

                    <TableCell sx={{ py: 0.5, width: 120, minWidth: 120, maxWidth: 120, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <IconButton
                        title={changeCount(r) || editingNote === r.id ? 'Save changes' : 'Saved'}
                        aria-label="Save changes"
                        size="small"
                        type="button"
                        onClick={() => saveRow(r)}
                        disabled={loading || r.saving || (!changeCount(r) && editingNote !== r.id)}
                        sx={{ color: theme => r.saved.status === 'reported' || editingNote === r.id || r.notes !== r.saved.notes
                          ? theme.hausin?.colors?.success || '#2E7D5B' : theme.hausin?.colors?.primaryTeal || '#1E6F68' }}
                      >
                        <SaveIcon fontSize="small" />
                      </IconButton>

                    </TableCell>
                  </TableRow>
                );
              })}

              {rowsToRender.length === 0 && !loading ? (
                <TableRow>
                  <TableCell colSpan={10} sx={{ py: 4 }}>
                    <Typography sx={{ color: 'text.secondary', textAlign: 'center' }}>
                      No lines for this month yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
              </Table>
          </TableContainer>
        </Paper>
        {monthNotesOpen ? (
          <Box
            sx={{
              width: `${NOTES_DRAWER_WIDTH}px`,
              flex: `0 0 ${NOTES_DRAWER_WIDTH}px`,
              minWidth: `${NOTES_DRAWER_WIDTH}px`,
              borderLeft: '1px solid #e5e7eb',
              background: '#fff',
            }}
          >
            <HKReconMonthNotesDrawer
              open={monthNotesOpen}
              onClose={async () => {
                setMonthNotesOpen(false);
                setMonthNotesCity(city);
                await refreshMonthNotesSummary();
              }}
              title="Month notes"
              city={monthNotesCity}
              month={month}
              onChanged={async () => {
                await Promise.all([refreshMonthNotesSummary(), load()]);
              }}
            />
          </Box>
        ) : null}
      </Box>

      {canSave ? null : (
        <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>
          Tip: select a month and city to review reconciliation lines.
        </Typography>
      )}

      <Dialog open={Boolean(pendingFilter) || blocker?.state === 'blocked'} aria-labelledby="recon-unsaved-title"
        onClose={() => { setPendingFilter(null); blocker?.reset?.(); }}>
        <DialogTitle id="recon-unsaved-title" sx={{
          bgcolor: theme => theme.hausin?.colors?.primaryTeal ?? '#1E6F68',
          color: 'common.white', fontWeight: 700,
        }}>Unsaved changes</DialogTitle>
        <DialogContent sx={{ mt: 2 }}>You have {unsaved} unsaved {unsaved === 1 ? 'change' : 'changes'}. Proceed without saving?</DialogContent>
        <DialogActions>
          <Button autoFocus variant="contained" onClick={() => { setPendingFilter(null); blocker?.reset?.(); }}
            sx={{ bgcolor: theme => theme.hausin?.colors?.danger ?? '#D9534F', color: 'common.white',
              '&:hover': { bgcolor: '#B5413E' } }}>Cancel</Button>
          <Button variant="contained" onClick={discardAndProceed}
            sx={{ bgcolor: theme => theme.hausin?.colors?.primaryTeal ?? '#1E6F68', color: 'common.white',
              '&:hover': { bgcolor: '#185952' } }}>Proceed</Button>
        </DialogActions>
      </Dialog>
      <HKCancelDialog
        row={cancelRow}
        onClose={() => setCancelRow(null)}
        onConfirm={(row) => updateRow(row.id, { display_status: 'cancelled' })}
      />
      <Popover
        open={Boolean(bookingsAnchorEl) && Boolean(bookingsOpenKey)}
        anchorEl={bookingsAnchorEl}
        onClose={closeBookingsPopover}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        PaperProps={{ sx: { borderRadius: 2 } }}
      >
        {renderBookingsPopoverContent()}
      </Popover>

      <AppDrawer
        open={editDrawerOpen}
        onClose={() => {
          setEditDrawerOpen(false);
          setEditingCleaning(null);
        }}
        title="Edit Cleaning"
        width={520}
      >
        {editingCleaning ? (
          <HKCleaningsEditFormRHF
            cleaning={editingCleaning}
            onSuccess={async () => {
              setEditDrawerOpen(false);
              setEditingCleaning(null);
              await load();
            }}
            onCancel={() => {
              setEditDrawerOpen(false);
              setEditingCleaning(null);
            }}
          />
        ) : null}
      </AppDrawer>
    </PageScaffold>
  );
}
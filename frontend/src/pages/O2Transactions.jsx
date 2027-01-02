import { BriefcaseIcon, LinkIcon, PaperClipIcon } from '@heroicons/react/24/outline';
import { LinkedAllocationDialog } from '../components/forms/AllocationDialog';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import TableLite from '../components/layout/TableLite';
import api from '../api';
import { formatMoney } from '../utils/formatters';
import EditO2TransactionForm from '../components/forms/EditO2TransactionForm';
import NewO2TransactionForm from '../components/forms/NewO2TransactionForm';
import AppDrawer from '../components/common/AppDrawer';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import PageScaffold from '../components/layout/PageScaffold';
import TransactionTableFilters from '../components/layout/TransactionTableFilters';
import TableToolbar from '../components/layout/TableToolbar';
import { Button, Box, IconButton } from '@mui/material';

// Helpers to avoid timezone shifts — treat API dates as plain dates
const toYmd = (s) => {
  if (!s) return '';
  const str = typeof s === 'string' ? s : String(s);
  // Take only the first 10 chars (YYYY-MM-DD), ignoring any time / timezone
  return str.length >= 10 ? str.slice(0, 10) : str;
};

const toDdMmYy = (s) => {
  const ymd = toYmd(s);
  if (!ymd.includes('-')) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}-${m}-${y}`;
};

const costCentreLabels = new Map([['Owners2_Playa', 'Playa'], ['Owners2_Tulum', 'Tulum'], ['Owners2', 'General']]);

const filterFields = [
  { key: 'categoryName', label: 'Category', placeholder: 'All categories', width: 220 },
  { key: 'type', label: 'Type', placeholder: 'All types', width: 160 },
  { key: 'description', label: 'Description', placeholder: 'Search description…', width: 360 },
];
const emptyFilters = { categoryName: '', type: '', description: '' };

export default function O2Transactions() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [linkedAllocation, setLinkedAllocation] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [isCreating, setIsCreating] = useState(false);

  const [docPreviewOpen, setDocPreviewOpen] = useState(false);
  const [docPreviewUrl, setDocPreviewUrl] = useState('');
  const [docPreviewTitle, setDocPreviewTitle] = useState('');

  const [isAdmin, setIsAdmin] = useState(false);

  const [filters, setFilters] = useState(emptyFilters);
  const visibleRows = useMemo(() => isAdmin ? rows : rows.filter(row => !row.private), [rows, isAdmin]);
  const suggestions = useMemo(() => Object.fromEntries(filterFields.map(({ key }) => [
    key, [...new Set(visibleRows.map(row => row[key]).filter(Boolean))].sort(),
  ])), [visibleRows]);

  const location = useLocation();
  const navigate = useNavigate();
  const [focusHandled, setFocusHandled] = useState(false);

  const openDrawer = (row) => {
    if (row.serviceJobId) {
      setLinkedAllocation({ jobId: row.serviceJobId, allocationId: row.allocationId });
      return;
    }
    if (row.hkTransactionId) {
      navigate(`/hk-transactions?editId=${row.hkTransactionId}`);
      return;
    }
    setIsCreating(false);
    setSelectedId(row.id);
    setDrawerOpen(true);
  };
  const openNewDrawer = () => { setIsCreating(true); setSelectedId(null); setDrawerOpen(true); };
  const closeDrawer = () => { setDrawerOpen(false); setSelectedId(null); setIsCreating(false); };

  const extractId = (res) => {
    if (!res) return selectedId;
    try {
      if (typeof res === 'number') return res;
      if (res && typeof res === 'object') {
        if (res.id) return res.id;
        const atId = res['@id'];
        if (typeof atId === 'string') {
          const m = atId.match(/\/(\d+)$/);
          if (m) return Number(m[1]) || m[1];
        }
      }
    } catch (_) {}
    return selectedId;
  };

  const closeAndRefresh = async (highlightId) => {
    closeDrawer();
    try {
      await fetchTransactions();
    } catch (_) {}
    if (highlightId) {
      try {
        window.dispatchEvent(new CustomEvent('datatable:highlight', { detail: { id: highlightId } }));
      } catch (_) {}
    }
  };


  // Define columns (no `id` column)
  const columns = useMemo(() => [
    {
      header: 'Code',
      width: 168,
      accessor: 'transactionCode',
      render: (value, row) => ({
        top: toDdMmYy(row.date),
        bottom: (
          <button
            type="button"
            title={row.serviceJobId ? 'Service job allocation' : row.hkTransactionId ? 'Linked HK transaction' : undefined}
            aria-description={row.serviceJobId ? 'Service job allocation' : row.hkTransactionId ? 'Linked HK transaction' : undefined}
            onClick={(e) => {
              e.stopPropagation();
              try {
                openDrawer(row);
              } catch (_) {}
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              margin: 0,
              cursor: 'pointer',
              color: '#1e6f68',
              textDecoration: 'none',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'orange')}
            onMouseLeave={(e) => (e.currentTarget.style.color = '#1e6f68')}
          >
            {value}
            {Boolean(row.hkTransactionId && !row.serviceJobId) && <LinkIcon aria-hidden="true" width={14} height={14}
              style={{ marginLeft: 4, verticalAlign: 'text-bottom' }} />}
            {Boolean(row.serviceJobId) && <BriefcaseIcon aria-hidden="true" width={14} height={14}
              style={{ marginLeft: 4, verticalAlign: 'text-bottom' }} />}
          </button>
        ),
      }),
    },
    {
      header: 'Category',
      accessor: 'categoryName',
      filterable: true,
      filterType: 'autocomplete',
      width: '200px',
      minWidth: '200px',
      render: (value, row) => (
        <Box>
          <Box>{value}</Box>
          {row.costCentre && (
            <Box sx={{ typography: 'caption', color: theme => theme.hausin.colors.textSecondary }}>
              {costCentreLabels.get(row.costCentre) ?? row.costCentre}
            </Box>
          )}
        </Box>
      ),
    },
    { header: 'Description', accessor: 'description', filterType: 'autocomplete', width: 340 },
    {
      header: 'Amount',
      align: 'right',
      accessor: 'amount',
      filter: { key: 'type', type: 'autocomplete', valueAccessor: 'type' },
      format: 'money',
      isMoney: true,
      render: (value, row) => (
        <Box sx={{ textAlign: 'right' }}>
          <Box component="span" sx={{ color: theme => row.type === 'Ingreso' ? theme.hausin.colors.primaryTeal : 'inherit' }}>
            {formatMoney(value)}
          </Box>
          {row.type && <Box sx={{ typography: 'caption', color: theme => theme.hausin.colors.textSecondary }}>{row.type}</Box>}
        </Box>
      ),
    },
    { header: 'Comments', accessor: 'comments', width: 350 },
    {
      header: 'Files',
      accessor: 'documentUrl',
      render: (value) =>
        /^https:\/\/console\.aws\.amazon\.com\/billing\/home#\/bills\?year=20\d{2}&month=([1-9]|1[0-2])$/.test(value) ? (
          <IconButton component="a" href={value} target="_blank" rel="noopener noreferrer"
            size="small" title="Open AWS bill" aria-label="Open AWS bill"
            onClick={event => event.stopPropagation()}
            sx={{ color: theme => theme.hausin.colors.primaryTeal }}>
            <PaperClipIcon width={20} height={20} aria-hidden="true" />
          </IconButton>
        ) : value ? (
          <IconButton
            size="small"
            title="Open document"
            aria-label="Open document"
            onClick={(event) => {
              event.stopPropagation();
              setDocPreviewUrl(value);
              setDocPreviewTitle('Document');
              setDocPreviewOpen(true);
            }}
            sx={{ color: theme => theme.hausin.colors.primaryTeal }}
          >
            <InsertDriveFileOutlinedIcon fontSize="small" />
          </IconButton>
        ) : '',
    },
  ], []);

  const fetchTransactions = async () => {
    try {
      setLoading(true);
      const res = await api.get('/api/o2transactions');
      const data = res.data;
      const listRaw = (data.member || data['hydra:member'] || [])
        .map((item) => {
          const amountNum = item.amount ? Number(item.amount) : 0;
          const documentUrl = item.documentUrl || item.document_url || '';
          const dateYmd = toYmd(item.date);
          return {
            id: item.id ?? item.__id ?? null,
            serviceJobId: item.serviceJobId,
            allocationId: item.allocationId,
            hkTransactionId: item.hkTransactionId,
            transactionCode: item.transactionCode || item.transaction_code || '',
            date: dateYmd,
            costCentre: item.costCentre || item.cost_centre || '',
            city: item.city || '',
            categoryName: item.categoryName || item.category_name || '',
            type: item.type || '',
            description: item.shuttleUnitName
              ? [item.description?.trim(), item.shuttleUnitName].filter(Boolean).join(' · ')
              : item.description || '',
            amount: amountNum,
            amountDisplay: amountNum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            documentUrl,
            comments: item.comments || '',
            private: item?.private === true || item?.private === 1 || item?.private === 'true',
          };
        });

      // Sort by date descending
      const list = listRaw.sort((a, b) => b.date.localeCompare(a.date));

      setRows(list);
      setError('');
    } catch (e) {
      console.error('Error loading O2 transactions', e);
      setError('Error loading O2 transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    function computeIsAdmin() {
      try {
        const rolesRaw = localStorage.getItem('roles');
        const roles = rolesRaw ? JSON.parse(rolesRaw) : [];
        setIsAdmin(Array.isArray(roles) && roles.includes('ROLE_ADMIN'));
      } catch (e) {
        setIsAdmin(false);
      }
    }
    computeIsAdmin();

    // Also recompute when tab becomes visible again (user may log in/out elsewhere)
    const onVisibility = () => computeIsAdmin();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    // Reset focus highlight handling when the URL search changes
    setFocusHandled(false);
  }, [location.search]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!mounted) return;
      await fetchTransactions();
    })();
    return () => { mounted = false; };
  }, []);

useEffect(() => {
  const search = location.search || '';
  if (!search) return;

  const params = new URLSearchParams(search);
  const focusId = params.get('focusId');
  if (!focusId) return;

  // Only attempt highlight once data is loaded and we haven't handled this focus yet
  if (loading) return;
  if (!rows || rows.length === 0) return;
  if (focusHandled) return;

  try {
    const id = Number(focusId) || focusId;
    window.dispatchEvent(new CustomEvent('datatable:highlight', { detail: { id } }));
  } catch (e) {
    console.error('Error dispatching datatable:highlight for focusId', e);
  }
  setFocusHandled(true);

  // After using focusId once, remove it from the URL so refreshes don't re-highlight
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('focusId');
    window.history.replaceState({}, '', url.toString());
  } catch (e) {
    // If URL API is not available, fail silently
  }
}, [location.search, loading, rows, focusHandled]);

  const toolbar = (
    <TableToolbar
      title="HausIn Transactions"
      layout="stacked"
      actions={(
        <Button variant="contained" onClick={openNewDrawer}
          sx={theme => ({ height: theme.hausin.controls.height, bgcolor: theme.hausin.colors.primaryTeal })}>
          + New Transaction
        </Button>
      )}
      filters={(
        <TransactionTableFilters fields={filterFields} suggestions={suggestions}
          filters={filters} setFilters={setFilters} onClear={() => setFilters(emptyFilters)} />
      )}
    />
  );

  return (
    <PageScaffold
      title="HausIn Transactions"
      sectionKey="transactions"
      currentPath="/o2-transactions"
      layout="table"
      stickyHeader={toolbar}
      tableToolbar
    >
      <Box sx={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <TableLite
          columns={columns}
          rows={visibleRows}
          height="100%"
          loading={loading}
          error={error}
          enableFilters
          filterValues={filters}
          onFilterChange={(key, value) => setFilters(previous => ({ ...previous, [key]: value }))}
          showHeaderFilters={false}
          visualVariant="hausin"
          clientPagination
          onRowClick={openDrawer}
        />
      </Box>
      {linkedAllocation && <LinkedAllocationDialog {...linkedAllocation}
        onClose={() => setLinkedAllocation(null)}
        onComplete={() => { setLinkedAllocation(null); fetchTransactions(); }} />}
      <AppDrawer anchor="right" open={drawerOpen} onClose={closeDrawer} title={isCreating ? 'New O2 Transaction' : 'Edit O2 Transaction'}>
        <div style={{ width: 'min(720px, 100vw)', maxWidth: '100%', minWidth: 0, overflowX: 'hidden' }}>
          {isCreating ? (
            <NewO2TransactionForm
              onCancel={closeDrawer}
              onSaved={(result) => { const id = extractId(result); closeAndRefresh(id); }}
            />
          ) : (
            selectedId && (
              <EditO2TransactionForm
                id={selectedId}
                onCancel={closeDrawer}
                onDeleted={() => { closeAndRefresh(); }}
                onSaved={(result) => { const id = extractId(result); closeAndRefresh(id); }}
              />
            )
          )}
        </div>
      </AppDrawer>
      <AppDrawer
        anchor="right"
        open={docPreviewOpen}
        onClose={() => { setDocPreviewOpen(false); setDocPreviewUrl(''); }}
        title={docPreviewTitle || 'Document'}
        size="document"
      >
        <div style={{ width: 'min(720px, 100vw)', maxWidth: '100%', minWidth: 0, overflowX: 'hidden' }}>
          {docPreviewUrl ? (
            <iframe
              src={docPreviewUrl}
              title="Document preview"
              style={{ width: '100%', height: 'calc(100vh - 140px)', border: 'none' }}
            />
          ) : (
            <div style={{ padding: 12 }}>No document to preview.</div>
          )}
        </div>
      </AppDrawer>
    </PageScaffold>
  );
}

import { BriefcaseIcon } from '@heroicons/react/24/outline';
import { LinkedAllocationDialog } from '../components/forms/AllocationDialog';
import { eligibleHKTransactionUnitNames } from './hkTransactionFilters';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
// import DataTable from '../components/layouts/DataTable';
import api from '../api';
import { formatMoney } from '../utils/formatters';
import { Box, Button } from '@mui/material';
import AppDrawer from '../components/common/AppDrawer';
import HKTransactionEditFormRHF from '../components/forms/HKTransactionEditFormRHF';
import HKTransactionNewFormRHF from '../components/forms/HKTransactionNewFormRHF';
import MarkUpCalculatorFormRHF from '../components/forms/MarkUpCalculatorFormRHF';
// import '../components/layouts/Buttons.css';
import { Calculate } from '@mui/icons-material';
import TransactionTableFilters from '../components/layout/TransactionTableFilters';
import TableToolbar from '../components/layout/TableToolbar';
import TableLite from '../components/layout/TableLite';
import PageScaffold from '../components/layout/PageScaffold';
const filterFields = [
  { key: 'unitName', label: 'Unit', placeholder: 'Unit or city', width: 220 },
  { key: 'categoryName', label: 'Category', placeholder: 'All categories', width: 220 },
  { key: 'allocationLabel', label: 'Cost Centre', placeholder: 'All cost centres', width: 180 },
  { key: 'description', label: 'Description', placeholder: 'Search description…', width: 320 },
];
const emptyFilters = { unitName: '', categoryName: '', allocationLabel: '', description: '' };

function allocationLabel(target) {
  if (target === 'Owners2') return 'HausIn';
  if (target === 'Unit') return 'Client';
  if (['Housekeepers_Both', 'Housekeepers_Playa', 'Housekeepers_Tulum', 'Housekeepers_General'].includes(target)) {
    return 'Housekeepers';
  }
  return target || '';
}

const formatUnitLabel = (value = '') => {
  if (value === 'Housekeepers_Playa') return 'HK Playa';
  if (value === 'Housekeepers_Tulum') return 'HK Tulum';
  if (value === 'Housekeepers_General') return 'HK General';
  return value;
};

const formatDateDMY = (isoDate) => {
  if (!isoDate) return '';
  const s = String(isoDate).split('T')[0];
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const [y, m, d] = parts;
  if (!y || !m || !d) return s;
  return `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`;
};

const HKTransactions = () => {
  const [linkedAllocation, setLinkedAllocation] = useState(null);
  const [allTransactions, setAllTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [markupOpen, setMarkupOpen] = useState(false);
  const [formOptions, setFormOptions] = useState({ units: [], categories: [] });
  const [filters, setFilters] = useState(emptyFilters);
  const location = useLocation();
  const displayRows = useMemo(() => allTransactions.filter(
    row => String(row.unitStatus).toLowerCase() !== 'alor'
  ), [allTransactions]);
  const suggestions = useMemo(() => ({
    unitName: [...new Set([
      ...eligibleHKTransactionUnitNames(displayRows).map(formatUnitLabel),
      ...displayRows.map(row => row.cityLabel).filter(Boolean),
    ])].sort(),
    categoryName: [...new Set(displayRows.map(row => row.categoryName).filter(Boolean))].sort(),
    allocationLabel: ['Client', 'Guest', 'HausIn', 'Housekeepers'],
    description: [...new Set(displayRows.map(row => row.description).filter(Boolean))].sort(),
  }), [displayRows]);

  const normalizeUrl = (u) => {
    if (!u) return '';
    return u.startsWith('/') ? `${window.location.origin}${u}` : u;
  };

  const fetchData = () => {
    api.get('/api/hk-transactions')
      .then(response => {
        const formattedData = response.data.map(tx => {
          // Use attachments from API (cloned/reused documents)
          const docs = Array.isArray(tx.attachments) ? tx.attachments : [];
          const documentLinks = docs
            .filter((d) => d && d.url)
            .map((d) => {
              const urlRaw = d.url || '';
              return {
                url: normalizeUrl(urlRaw),
                fileName: d.fileName || 'document',
              };
            });
          const paidNum = (tx.paid === null || tx.paid === undefined || tx.paid === '')
            ? null
            : Number(String(tx.paid).replace(/[^0-9.\-]/g, ''));
          const chargedNum = (tx.charged === null || tx.charged === undefined || tx.charged === '')
            ? null
            : Number(String(tx.charged).replace(/[^0-9.\-]/g, ''));
          const cityRaw = tx.city || '';
          const cityLabel = cityRaw === 'General' ? 'General' : cityRaw;
          return {
            ...tx,
            date: tx.date ? tx.date.split('T')[0] : '',
            unitName: (tx.unitLabel || tx.unit?.unitName || '') === 'Housekeepers'
              ? `Housekeepers_${tx.city === 'Playa del Carmen'
                  ? 'Playa'
                  : tx.city === 'Tulum'
                    ? 'Tulum'
                    : 'General'}`
              : (tx.unitLabel || tx.unit?.unitName || ''),
            city: cityRaw,
            cityLabel,
            unitStatus: (tx.unitStatus ?? tx.unit?.status ?? ''),
            allocationLabel: allocationLabel(tx.allocationTarget),
            categoryName: tx.category?.name || '',
            paid: paidNum,
            charged: chargedNum,
            balance: chargedNum === null && paidNum === null ? null : (chargedNum ?? 0) - (paidNum ?? 0),
            confirmationCode: (tx.confirmationCode || tx.confirmation_code || ''),
            documentLinks,
          };
        });
        const sortedData = formattedData.sort((a, b) => {
          const da = new Date(a.date || 0);
          const db = new Date(b.date || 0);
          return db - da; // latest first
        });
        setAllTransactions(sortedData);
        setLoading(false);
      })
      .catch((error) => {
        console.error('Error loading HK Transactions:', error);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const editId = Number(params.get('editId'));
    const source = editId && allTransactions.find(row => Number(row.id) === editId);
    if (source && !loading && new URLSearchParams(window.location.search).has('editId')) {
      setSelectedId(source.id);
      const url = new URL(window.location.href);
      url.searchParams.delete('editId');
      window.history.replaceState(window.history.state, '', url);
      setDrawerOpen(true);
    }
    const focusParam = params.get('focusId');
    if (!focusParam || loading) return;

    const id = Number(focusParam) || focusParam;
    window.dispatchEvent(
      new CustomEvent('datatable:highlight', {
        detail: { id },
      }),
    );

    // Clean the focusId from the URL so the highlight is one-shot
    const url = new URL(window.location.href);
    url.searchParams.delete('focusId');
    window.history.replaceState({}, '', url.toString());
  }, [location.search, loading, allTransactions]);

  useEffect(() => {
    let ignore = false;
    const loadOptions = async () => {
      try {
        const { data } = await api.get('/api/hk-transactions/form-options');
        if (!ignore && data) {
          setFormOptions({
            units: Array.isArray(data.units) ? data.units : [],
            categories: Array.isArray(data.categories) ? data.categories : [],
          });
        }
      } catch (e) {
        console.warn('Failed to load HK form options', e);
      }
    };
    loadOptions();
    return () => { ignore = true; };
  }, []);

  function openTransaction(row) {
    if (row.serviceJobId) {
      setLinkedAllocation({ jobId: row.serviceJobId, allocationId: row.id });
      return;
    }
    setSelectedId(row.id);
    setDrawerOpen(true);
  }

  const columns = [
    {
      header: 'Transaction',
      accessor: 'transactionCode',
      width: 150,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      render: (value, row) => (
        <div className="o2-cell-two-line o2-two-line-click">
          <div className="o2-cell-primary">{formatDateDMY(row.date)}</div>
          <div
            className="o2-cell-meta"
            role="button"
            title={row.serviceJobId ? 'Service job allocation' : undefined}
            aria-description={row.serviceJobId ? 'Service job allocation' : undefined}
            tabIndex={0}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openTransaction(row);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                openTransaction(row);
              }
            }}
          >
            {row.transactionCode}
            {Boolean(row.serviceJobId) && <BriefcaseIcon aria-hidden="true" width={14} height={14}
              style={{ marginLeft: 4, verticalAlign: 'text-bottom' }} />}
          </div>
        </div>
      ),
    },
    {
      header: 'Unit',
      accessor: 'unitName',
      width: 168,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      render: (value, row) => ({
        primary: formatUnitLabel(value || ''),
        meta: row?.cityLabel || '',
      }),
      filter: {
        type: 'autocomplete',
        valueAccessor: row => `${formatUnitLabel(row.unitName)} ${row.cityLabel}`,
      },
    },
    {
      header: 'C. Centre',
      accessor: 'allocationLabel',
      filterType: 'autocomplete',
      width: 140,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      render: (value, row) => {
        const status = String(row?.unitStatus || '').toLowerCase();
        const cost = row?.costCentre || '';

        // Keep Alor override for cost centre label
        const costLabel = (status === 'alor')
          ? 'Alor'
          : (cost === 'Housekeepers_Playa')
            ? 'HK Playa'
            : (cost === 'Housekeepers_Tulum')
              ? 'HK Tulum'
              : (cost === 'Housekeepers_General')
                ? 'HK General'
                : cost;

        return {
          primary: value,
          meta: costLabel,
        };
      },
    },
    {
      header: 'Category',
      accessor: 'categoryName',
      width: 160,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      filterType: 'autocomplete',
    },
    {
      header: 'Description',
      accessor: 'description',
      filterType: 'autocomplete',
      width: 180,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      render: (value, row) => ({
        primary: value || '',
        meta: row?.notes || '',
      }),
    },
    {
      header: 'Amounts',
      accessor: 'paid',
      align: 'right',
      width: 160,
      render: (_, row) => ({
        primary: `Charged ${formatMoney(row.charged) || '—'}`,
        meta: `Paid ${formatMoney(row.paid) || '—'}`,
      }),
    },
    {
      header: 'Balance',
      accessor: 'balance',
      align: 'right',
      width: 110,
      render: balance => (
        <Box component="span" sx={theme => ({
          color: balance < 0 ? theme.hausin.colors.danger : 'inherit',
        })}>
          {formatMoney(balance) || '—'}
        </Box>
      ),
    },
    {
      header: 'Docs',
      accessor: 'documentLinks',
      width: 132,
      cellStyle: { py: 1, px: 1.5 },
      headerStyle: { textAlign: 'left' },
      render: (value, row) =>
        Array.isArray(row.documentLinks) && row.documentLinks.length
          ? row.documentLinks.map((doc, idx) => (
              <a
                key={idx}
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="table-link"
                title={doc.fileName}
                onClick={(e) => e.stopPropagation()}
                style={{ marginRight: '4px', textDecoration: 'none' }}
              >
                📎
              </a>
            ))
          : '',
    },
  ];

  const selectedRow = selectedId ? allTransactions.find(row => row.id === selectedId) : null;
  const toolbar = (
    <TableToolbar
      title="Housekeepers Transactions"
      layout="stacked"
      actions={(
        <>
          <Button variant="outlined" startIcon={<Calculate />} onClick={() => setMarkupOpen(true)}
            sx={{
              color: 'var(--color-coral)',
              border: '2px solid #f59f90',
              '&:hover': { bgcolor: 'var(--color-coral)', color: 'var(--color-white)' },
            }}>
            Markup
          </Button>
          <Button variant="contained" onClick={() => setCreateOpen(true)}
            sx={theme => ({ height: theme.hausin.controls.height, bgcolor: theme.hausin.colors.primaryTeal })}>
            + New Transaction
          </Button>
        </>
      )}
      filters={(
        <TransactionTableFilters fields={filterFields} suggestions={suggestions}
          filters={filters} setFilters={setFilters} onClear={() => setFilters(emptyFilters)} />
      )}
    />
  );

  return (
      <PageScaffold
        layout="table"
        sectionKey="transactions"
        currentPath="/hk-transactions"
        title="Housekeepers Transactions"
        stickyHeader={toolbar}
        tableToolbar
      >
        <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
          <TableLite
            columns={columns}
            rows={displayRows}
            loading={loading}
            height="100%"
            defaultStringTransform={null}
            enableFilters
            filterValues={filters}
            onFilterChange={(key, value) => setFilters(previous => ({ ...previous, [key]: value }))}
            showHeaderFilters={false}
            visualVariant="hausin"
            clientPagination
            onRowClick={openTransaction}
            rowProps={row => ({ id: `row-${row.id}` })}
          />
        </div>
      {linkedAllocation && <LinkedAllocationDialog {...linkedAllocation}
        onClose={() => setLinkedAllocation(null)}
        onComplete={() => { setLinkedAllocation(null); fetchData(); }} />}
        <AppDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title="Edit HK Transaction"
          showActions
          formId="hk-tx-form-edit"
          actions={{ saveLabel: 'Save', cancelLabel: 'Cancel', showDelete: true }}
          onDelete={async () => {
            try {
              if (!selectedRow) return;
              const ok = window.confirm(selectedRow.owners2ExpenseCode ? `Delete both HK transaction ${selectedRow.transactionCode} and O2 expense ${selectedRow.owners2ExpenseCode}?` : `Delete transaction ${selectedRow.transactionCode}? This cannot be undone.`);
              if (!ok) return;
              await api.delete(`/api/hk-transactions/${selectedRow.id}`);
              setDrawerOpen(false);
              fetchData();
            } catch (e) {
              console.error('Failed to delete HK transaction:', e);
              alert('Could not delete the transaction. Please try again.');
            }
          }}
        >
          {selectedRow?.owners2ExpenseCode && <p>Saving updates this HK transaction and linked O2 expense {selectedRow.owners2ExpenseCode}.</p>}
          {selectedRow && (
            <HKTransactionEditFormRHF
              formId="hk-tx-form-edit"
              initialValues={selectedRow}
              unitOptions={formOptions.units}
              categoryOptions={formOptions.categories}
              onSave={async (payload) => {
                try {
                  await api.put(`/api/hk-transactions/${payload.id}`, payload);
                  setDrawerOpen(false);
                  fetchData();
                } catch (e) {
                  console.error('Failed to update HK transaction:', e);
                  alert('Could not update the transaction. Please review the fields and try again.');
                }
              }}
            />
          )}
        </AppDrawer>

        <AppDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title="New HK Transaction"
          showActions
          formId="hk-tx-form"
          actions={{ saveLabel: 'Save', cancelLabel: 'Cancel', showDelete: false }}
        >
         <HKTransactionNewFormRHF
          formId="hk-tx-form"
          lockHousekeepersTarget
          onSave={async (payload) => {
            try {
            // Persist via API; form does not POST by itself
            const { data } = await api.post('/api/hk-transactions', payload);

            // Success → close and refresh
            setCreateOpen(false);
            fetchData();

            return data;
          } catch (err) {
            console.error('Failed to create HK transaction:', err);

            // Keep drawer open so the user can fix inputs
            alert('Could not save the transaction. Please review the fields and try again. Check console/network for details.');

            throw err;
          }
        }}
        onClose={() => setCreateOpen(false)}
        unitOptions={formOptions.units}
        categoryOptions={formOptions.categories}
      />
        </AppDrawer>

        <AppDrawer
          open={markupOpen}
          onClose={() => setMarkupOpen(false)}
          title="Calculate Markup"
          showActions
          formId="markup-form"
          actions={{ showSave: false, cancelLabel: 'Close', showDelete: false }}
        >
          <MarkUpCalculatorFormRHF
            formId="markup-form"
            onClose={() => setMarkupOpen(false)}
          />
        </AppDrawer>
      </PageScaffold>
  );
};

export default HKTransactions;

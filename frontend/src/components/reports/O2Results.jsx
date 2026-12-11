import React, { useEffect, useMemo, useState } from 'react';
import { Box, Typography } from '@mui/material';
import ConsolidatedResults from './ConsolidatedResults';
import CCO2Results from './CCO2Results';
import { useNavigate } from 'react-router-dom';
import { LinkedAllocationDialog } from '../forms/AllocationDialog';
import HousekeepersResults from './HousekeepersResults';
import PageScaffold from '../layout/PageScaffold';
import api from '../../api';
import FinancialResultsHeader from './FinancialResultsHeader';
import AppDrawer from '../common/AppDrawer';
import NewO2TransactionForm from '../forms/NewO2TransactionForm';
import EditO2TransactionForm from '../forms/EditO2TransactionForm';

import useYearMonth from '../layout/helpers/useYearMonth';


export default function O2Results() {
  const navigate = useNavigate();
  const [linkedAllocation, setLinkedAllocation] = useState(null);
  const today = useMemo(() => new Date(), []);

  const initialYm = useMemo(() => {
    const thisMonth = today.getMonth() + 1; // 1..12
    const prevMonth = thisMonth === 1 ? 12 : thisMonth - 1;
    const prevYear = thisMonth === 1 ? today.getFullYear() - 1 : today.getFullYear();
    return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  }, [today]);

  const { ym, year, month, setYm } = useYearMonth(initialYm);
  const expenseDefaults = useMemo(() => ({ date: `${ym}-01` }), [ym]);

  const monthOptions = useMemo(() => {
    if (!ym) return [];
    const [yy, mm] = ym.split('-').map(Number);
    const base = new Date(yy, mm - 1, 1);

    const fmtVal = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const fmtLabel = (d) =>
      d.toLocaleString(undefined, { month: 'short', year: 'numeric' });

    const opts = [];
    for (let delta = -5; delta <= 1; delta++) {
      const d = new Date(base.getFullYear(), base.getMonth() + delta, 1);
      opts.push({ value: fmtVal(d), label: fmtLabel(d) });
    }
    return opts;
  }, [ym]);

  const [report, setReport] = useState(null);
  const [loadedOwnersMonth, setLoadedOwnersMonth] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [hkData, setHkData] = useState(null);
  const [hkLoading, setHkLoading] = useState(false);
  const [hkError, setHkError] = useState(null);
  const [tab, setTab] = useState(2);
  const [o2TxDrawerOpen, setO2TxDrawerOpen] = useState(false);
  const [editTxDrawerOpen, setEditTxDrawerOpen] = useState(false);
  const [editTx, setEditTx] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    if (tab !== 0) return;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/api/reports/monthly-results', {
          params: {
            year: Number(year),
            month: Number(month),
            scope: 'owners2',
          },
        });
        if (cancelled) return;

        const payload = res?.data?.data ?? null;
        setReport(payload);
        setLoadedOwnersMonth(ym);
      } catch (e) {
        if (cancelled) return;
        console.error('Failed to load monthly results (owners2)', e);
        const msg = e?.response?.data?.message || e?.message || 'Failed to load';
        setError(msg);
        setReport(null);
        setLoadedOwnersMonth(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [tab, year, month, ym, reloadKey]);

  useEffect(() => {
    // Only load HK data when user is on HK or All tab
    if (tab !== 1) return;

    let cancelled = false;

    async function loadHk() {
      setHkLoading(true);
      setHkError(null);
      try {
        const res = await api.get('/api/reports/monthly-results', {
          params: { year: Number(year), month: Number(month), scope: 'hk' },
        });
        if (cancelled) return;
        setHkData({ month: res?.data?.yearMonth, report: res?.data?.data });
      } catch (e) {
        if (cancelled) return;
        console.error('Failed to load HK monthly summary', e);
        const msg = e?.response?.data?.message || e?.message || 'Failed to load';
        setHkError(msg);
        setHkData(null);
      } finally {
        if (!cancelled) setHkLoading(false);
      }
    }

    loadHk();
    return () => {
      cancelled = true;
    };
  }, [tab, year, month, reloadKey]);

  const openNewExpenseDrawer = () => {
    setO2TxDrawerOpen(true);
  };
  const openEditTxDrawer = (tx) => {
    if (tx.serviceJobId) {
      setLinkedAllocation({ jobId: Number(tx.serviceJobId), allocationId: tx.hkTransactionId ? Number(tx.hkTransactionId) : tx.allocationId });
      return;
    }
    if (tx.hkTransactionId) {
      navigate(`/hk-transactions?editId=${tx.hkTransactionId}`);
      return;
    }
    setEditTx(tx);
    setEditTxDrawerOpen(true);
  };

  return (
    <PageScaffold
      title="Financial Results"
      layout="table"
      withCard
      headerPlacement="inside"
    >
      <Box sx={{ pb: 3 }}>
        <FinancialResultsHeader {...{ ym, setYm, monthOptions, tab, setTab }} />

        {/* Loading/Error note (no counts) */}
        <Typography variant="body2" color="text.secondary">
          {tab === 0 && loading && 'Loading…'}
          {tab === 0 && !loading && error && `Error: ${error}`}

          {tab === 1 && hkLoading && 'Loading…'}
          {tab === 1 && !hkLoading && hkError && `Error: ${hkError}`}
        </Typography>

        {tab === 0 && loadedOwnersMonth === ym && report && (
          <CCO2Results key={ym} report={report} month={ym}
            onBookingSaved={() => setReloadKey(key => key + 1)}
            onAdd={openNewExpenseDrawer} onEdit={openEditTxDrawer} />
        )}

        {tab === 1 && hkData?.month === ym && hkData.report && (
          <HousekeepersResults key={ym} report={hkData.report} month={ym}
            onSaved={() => setReloadKey(value => value + 1)} />
        )}

        {tab === 2 && <ConsolidatedResults key={ym} month={ym} />}
      </Box>
      {linkedAllocation && <LinkedAllocationDialog {...linkedAllocation}
        onClose={() => setLinkedAllocation(null)}
        onComplete={() => { setLinkedAllocation(null); setReloadKey(key => key + 1); }} />}
      <AppDrawer
        open={o2TxDrawerOpen}
        onClose={() => setO2TxDrawerOpen(false)}
        title="New Expense"
        size="large"
      >
        <NewO2TransactionForm
          expenseOnly
          defaultValues={expenseDefaults}
          onCancel={() => setO2TxDrawerOpen(false)}
          onSaved={() => {
            setO2TxDrawerOpen(false);
            setReloadKey((k) => k + 1);
          }}
        />
      </AppDrawer>
     <AppDrawer
        open={editTxDrawerOpen}
        onClose={() => {
          setEditTxDrawerOpen(false);
          setEditTx(null);
        }}
        title="Edit Transaction"
        width={520}
      >
        {editTx ? (
          <EditO2TransactionForm
            id={editTx?.id ?? editTx?.transaction_id ?? editTx?.transactionId ?? null}
            onCancel={() => {
              setEditTxDrawerOpen(false);
              setEditTx(null);
            }}
            onSaved={() => {
              setEditTxDrawerOpen(false);
              setEditTx(null);
              setReloadKey((k) => k + 1);
            }}
          />
        ) : null}
      </AppDrawer>
    </PageScaffold>
  );
}

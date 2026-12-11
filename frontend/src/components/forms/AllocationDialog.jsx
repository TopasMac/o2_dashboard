import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import api from '../../api';
import { isShuttleAllocation, SERVICE_JOB_BILL_TO } from '../../utils/serviceJobBilling';
import HKTransactionNewFormRHF from './HKTransactionNewFormRHF';

export function AllocationDialog({ job, line, categories, onComplete, onClose }) {
  const [allocationError, setAllocationError] = useState('');
  const [savingAllocation, setSavingAllocation] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [requestKey] = useState(() => line ? undefined : crypto.randomUUID());
  const saved = useRef(null);
  const editing = Boolean(line);
  const attachmentSlots = 2 - (line?.attachmentCount ?? 0);
  const shuttleAllocation = isShuttleAllocation(job, line);
  const endpoint = `/api/service-jobs/${job.id}/allocations`;

  async function saveAllocation(values) {
    if (savingAllocation) return;
    setSavingAllocation(true);
    setAllocationError('');
    try {
      const response = await api.put(endpoint, { ...values, allocationId: line?.id, requestKey });
      saved.current = response.data?.allocation;
      if (!saved.current?.id) throw new Error('Unexpected allocation response.');
      return saved.current;
    } catch (error) {
      setSavingAllocation(false);
      setAllocationError(error.response?.data?.error || 'Could not save the allocation.');
    }
  }

  async function deleteAllocation() {
    if (savingAllocation) return;
    setSavingAllocation(true);
    try {
      await api.delete(`${endpoint}/${line.id}`);
      onComplete(null);
    } catch (error) {
      setSavingAllocation(false);
      setDeleteError(error.response?.data?.error || 'Could not delete the allocation.');
    }
  }

  return (
    <>
      <Dialog open onClose={savingAllocation ? undefined : onClose} fullWidth maxWidth="sm">

        <DialogTitle sx={{ overflowWrap: 'anywhere' }}>
          {editing ? 'Edit' : 'Allocate'} - {job.unit.name} * {job.description}
        </DialogTitle>
        <DialogContent sx={{ pt: '12px !important' }}>
          {line?.owners2ExpenseCode && <p>Saving updates the HK transaction and O2 expense {line.owners2ExpenseCode}.</p>}
          {allocationError && <Alert severity="error" sx={{ mb: 2 }}>{allocationError}</Alert>}
          {line?.documents?.map((doc) => (
            <Button key={doc.url} href={doc.url} target="_blank" rel="noreferrer">{doc.name}</Button>
          ))}
          <HKTransactionNewFormRHF
            formId="service-job-allocation"
            serviceJobAllocation
            attachmentSlots={attachmentSlots}
            showInlineActions={!editing}
            unitOptions={[{ ...job.unit, unitName: job.unit.name }]}
            shuttleJobId={shuttleAllocation ? job.id : null}
            categoryOptions={shuttleAllocation ? [job.category] : categories}
            initialValues={{
              jobCategoryId: job.category.id,
              date: job.scheduledDate,
              unitId: job.unit.id,
              city: job.unit.city,
              description: job.description,
              allocationTarget: SERVICE_JOB_BILL_TO[job.bill_to],
              categoryId: !shuttleAllocation && job.allocations?.length ? undefined : job.category.id,
              ...line,
              comments: line?.notes,
            }}
            onSubmit={saveAllocation}
            onSubmitComplete={() => onComplete(saved.current)}
            onAttachmentUploaded={(_, updated) => {
              saved.current = updated ?? { ...saved.current, attachmentCount: (saved.current.attachmentCount ?? 0) + 1 };
            }}
            onUploadError={() => onComplete(saved.current, 'Allocation saved. An attachment could not be uploaded. Reopen the allocation to try again.')}
            onCancel={() => { if (!savingAllocation) onClose(); }}
          />
        </DialogContent>
        {editing && (
          <DialogActions sx={{ justifyContent: 'flex-start', px: 3, '& > .delete-allocation': { ml: 'auto' } }}>
            <Button type="submit" form="service-job-allocation" variant="outlined" disabled={savingAllocation}
              sx={{ color: '#1E6F68', borderColor: '#1E6F68' }}>Save</Button>
            <Button variant="outlined" disabled={savingAllocation} onClick={onClose}
              sx={{ color: '#C24125', borderColor: '#F0907D' }}>Cancel</Button>
            <Button variant="contained" color="error" disabled={savingAllocation}
              className="delete-allocation"
              onClick={() => { setDeleteError(''); setConfirmDelete(true); }}>Delete</Button>
          </DialogActions>
        )}

      </Dialog>

      <Dialog open={confirmDelete} onClose={savingAllocation ? undefined : () => setConfirmDelete(false)}
        aria-labelledby="delete-allocation-title">
        <DialogTitle id="delete-allocation-title">Delete allocation?</DialogTitle>
        <DialogContent>
          Delete {line?.transactionCode ?? 'break-even allocation'}{line?.owners2ExpenseCode && ` and O2 expense ${line.owners2ExpenseCode}`} and its attachments?
          {deleteError && <Alert severity="error" sx={{ mt: 1 }}>{deleteError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button autoFocus disabled={savingAllocation} onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button variant="contained" color="error" disabled={savingAllocation} onClick={deleteAllocation}>Delete</Button>
        </DialogActions>
      </Dialog>

    </>
  );
}

// Transaction/report rows carry only the IDs. Load the current allocation before editing.
export function LinkedAllocationDialog({ jobId, allocationId, onClose, onComplete }) {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    Promise.all([api.get(`/api/service-jobs/${jobId}`), api.get('/api/service-jobs/options')])
      .then(([response, options]) => {
        const job = response.data.job;
        const line = job.allocations.find(item => String(item.id) === String(allocationId));
        if (!line) throw new Error('This allocation is no longer available.');
        if (current) setContext({ job, line, categories: options.data.allocationCategories });
      })
      .catch(err => {
        if (current) setError(err.response?.data?.error || err.message || 'Could not load the allocation.');
      });
    return () => { current = false; };
  }, [jobId, allocationId]);

  if (context) return <AllocationDialog {...context} onClose={onClose} onComplete={(_, warning) => {
    if (warning) window.alert(warning);
    try { localStorage.setItem('serviceJobAllocationChanged', crypto.randomUUID()); } catch {}
    onComplete();
  }} />;
  return <Dialog open onClose={onClose}>
    <DialogTitle>Service job allocation</DialogTitle>
    <DialogContent>{error ? <Alert severity="error">{error}</Alert> : 'Loading allocation…'}</DialogContent>
    <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
  </Dialog>;
}

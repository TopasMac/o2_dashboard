import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { ChevronLeft, ChevronRight, PhotoLibraryOutlined } from '@mui/icons-material';
import { Photo } from '../photoLibrary';
import { dashboardFormSx } from '../../components/layout/DashboardForm';
import { filePath, orderedPhotos } from './pictureWorkspace';

function unitThumbnail(data) {
  return data?.active.find(photo => photo.id === data.channels.Internal.main);
}

export default function UnitThumbnail({ library, viewAll }) {
  const { data, busy, save, error } = library;
  const current = unitThumbnail(data);
  const [choice, setChoice] = useState(null);
  const [index, setIndex] = useState(0);
  const choices = orderedPhotos(data, 'Internal');
  const photos = current ? [current, ...choices.filter(p => p.id !== current.id)] : [null];
  const page = index % photos.length;
  const shown = photos[page];
  const label = choices.length ? 'Choose unit thumbnail' : 'Open unit pictures';
  const step = delta => setIndex((page + delta + photos.length) % photos.length);
  const close = () => setChoice(null);
  async function confirm() {
    if (await save({ action: 'cover', channel: 'Internal', ids: [choice] })) {
      setIndex(0);
      close();
    }
  }
  return <section className="uo-feature" aria-label="Photo preview">
    <button className="uo-thumbnail" type="button" disabled={busy}
      title={label} aria-label={label} onClick={() => choices.length ? setChoice(shown?.id || choices[0].id) : viewAll()}>
       {shown ? <Photo path={filePath(shown)} adjustments={shown.adjustments} alt={shown.alt} fill preview />
          : <PhotoLibraryOutlined fontSize="large" color="disabled" />}
    </button>
    <div className="uo-feature-actions">
      {photos.length > 1 && <>
        <button aria-label="Previous photo" onClick={() => step(-1)}><ChevronLeft /></button>
        <span aria-live="polite">{page + 1} / {photos.length}</span>
        <button aria-label="Next photo" onClick={() => step(1)}><ChevronRight /></button>
      </>}
      <button onClick={viewAll}><PhotoLibraryOutlined fontSize="small" />View All Photos ({choices.length})</button>
    </div>
    {choice && <Dialog open fullWidth maxWidth="md" sx={theme => ({
      ...dashboardFormSx(theme), '& .MuiDialog-paper': { ...dashboardFormSx(theme)['& .MuiDialog-paper'], maxWidth: 860 },
    })} onClose={busy ? undefined : close} aria-labelledby="thumbnail-title">
      <DialogTitle id="thumbnail-title">Choose unit thumbnail</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>This photo will appear across the dashboard. Airbnb and HausIn covers stay unchanged.</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 1.5 }}>
          {choices.map((p, index) => <Box key={p.id} component="button" type="button"
            aria-pressed={choice === p.id} disabled={busy} onClick={() => setChoice(p.id)}
            sx={{ bgcolor: 'background.paper', cursor: 'pointer', border: '2px solid', borderRadius: 2,
              borderColor: choice === p.id ? 'primary.main' : 'divider', overflow: 'hidden', p: 0 }}>
            <Photo path={filePath(p)} adjustments={p.adjustments} alt="" />
            <Typography component="span" variant="body2" display="block" sx={{ p: .75 }}>
              {index + 1} · {p.type === 'condo' && 'Shared · '}{p.division || 'Unassigned'}
            </Typography>
          </Box>)}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button color="error" disabled={busy} onClick={close}>Cancel</Button>
        <Button variant="contained" disabled={busy || (choice === current?.id && data.thumbnailSelected !== false)} onClick={confirm}>Set thumbnail</Button>
      </DialogActions>
    </Dialog>}
  </section>;
}

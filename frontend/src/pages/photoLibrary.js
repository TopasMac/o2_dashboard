import React, { useEffect, useState } from 'react';
import { renderCopy } from './unitOverview/enhance';
import { Box, CircularProgress } from '@mui/material';

export const api = '/api/admin/property-photos';
export const labels = ['Airbnb', 'HausIn'];
export const divisions = {
  unit: ['Main Bedroom', 'Bedroom 2', 'Living Room', 'Dining Room', 'Kitchen', 'Bathroom', 'Balcony', 'Terrace'],
  condo: ['Lobby', 'Pool', 'Gym', 'Rooftop', 'Garden', 'Parking', 'Exterior'],
};

export async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer ' + localStorage.getItem('token'),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message = response.status === 401 ? 'Sign in again to access photos.'
      : response.status === 403 ? 'Administrator access required.'
      : response.status === 409 ? 'Data changed. Reload before saving.'
      : response.status === 400 || response.status === 415 ? body.error || body.detail || body.message : null;
    throw new Error(message || 'Could not complete the request (' + response.status + ').');
  }
  return response;
}

export function uploadPhoto(path, file) {
  return request(path, {
    method: 'POST', body: file, headers: { 'X-Upload-Filename': encodeURIComponent(file.name) },
  });
}

export async function downloadPhoto(path, adjustments = null, variant = 'original') {
  const response = await request(path + '/' + variant);
  const header = response.headers.get('Content-Disposition') || '';
  const name = /filename="([A-Za-z0-9_-]+\.(?:jpg|png|webp))"/i.exec(header)?.[1];
  if (!name) throw new Error('Missing photo download name. Refresh and try again.');
  const original = await response.blob();
  const file = adjustments ? await renderCopy(original, adjustments) : original;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = adjustments ? name.replace(/\.[^.]+$/, '_enhanced.png') : name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function Photo({ path, alt, adjustments, preview = false, fill = false }) {
  // Refreshing a gallery replaces photo objects, even when their settings did not change.
  const recipe = adjustments ? JSON.stringify(adjustments) : '';
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl;
    setUrl('');
    setFailed(false);
    request(path + (preview ? '/preview' : '/thumbnail'))
      .then(response => response.blob())
      .then(blob => active && recipe ? renderCopy(blob, JSON.parse(recipe)) : blob)
      .then(blob => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, preview, recipe]);

  return (
    <Box sx={{ bgcolor: 'grey.100', display: 'grid', placeItems: 'center', width: '100%',
      ...(fill ? { height: '100%' } : preview ? { height: 'min(55vh, 540px)' } : { aspectRatio: '4/3' }) }}>
      {url ? <Box component="img" src={url} alt={alt} sx={{ width: '100%', height: '100%', minHeight: 0,
        objectFit: preview ? 'contain' : 'cover' }} />
        : failed ? 'Preview unavailable' : <CircularProgress size={22} />}
    </Box>
  );
}

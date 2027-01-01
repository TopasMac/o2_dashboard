import React, { useEffect, useRef, useState } from 'react';
import { acquirePhoto, clearPhotoCache } from './photoCache';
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
    if (response.status === 401 || response.status === 403) clearPhotoCache();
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

// The dashboard bearer token must never accompany the separate object request.
export async function previewBlob(response, signal) {
  if (process.env.NODE_ENV === 'production' || response.headers?.get?.('X-Local-Preview') !== 'signed') {
    return response.blob();
  }
  const { url, sha256 } = await response.json();
  const target = new URL(url);
  if (target.origin !== 'https://hausin-property-media.s3.us-east-2.amazonaws.com' ||
      target.username || target.password || !/^\/production\/media\/[a-f0-9]{32}-[a-f0-9]{32}-(thumbnail|preview)$/.test(target.pathname)) {
    throw new Error('Unexpected photo location.');
  }
  const object = await fetch(url, { signal, credentials: 'omit', mode: 'cors', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!object.ok) throw new Error('Preview unavailable.');
  const blob = await object.blob();
  const digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== sha256) throw new Error('Preview checksum mismatch.');
  return blob;
}

export function Photo({ path, alt, adjustments, preview = false, fill = false, fallback = 'Preview unavailable' }) {
  // Refreshing a gallery replaces photo objects, even when their settings did not change.
  const recipe = adjustments ? JSON.stringify(adjustments) : '';
  const element = useRef(null);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(() => !window.IntersectionObserver);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => setNear(entries[entries.length - 1].isIntersecting),
      { rootMargin: '300px 0px' });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setUrl('');
    setFailed(false);
    if (!near) return;
    let active = true;
    let objectUrl;
    const key = path + (preview ? '/preview' : '/thumbnail');
    const device = localStorage.getItem('deviceSession');
    const token = localStorage.getItem('token');
    const acquire = () => acquirePhoto(key, signal => request(key, { signal }).then(response => previewBlob(response, signal)));
    let image = acquire();
    image.result.catch(error => {
      // A background renewal can invalidate an in-flight request. Retry once with fresh authorization.
      const renewed = localStorage.getItem('token');
      if (!active || !device || device !== localStorage.getItem('deviceSession') || !renewed || token === renewed) {
        throw error;
      }
      image.release();
      image = acquire();
      return image.result;
    }).then(blob => active && recipe ? renderCopy(blob, JSON.parse(recipe)) : blob)
      .then(blob => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => { if (active) setFailed(true); });
    function hide() {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      setUrl('');
    }
    window.addEventListener('hausin:hide-photos', hide);
    return () => {
      window.removeEventListener('hausin:hide-photos', hide);
      active = false;
      image.release();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, preview, recipe, near]);

  return (
    <Box ref={element} sx={{ bgcolor: 'grey.100', display: 'grid', placeItems: 'center', width: '100%',
      ...(fill ? { height: '100%' } : preview ? { height: 'min(55vh, 540px)' } : { aspectRatio: '4/3' }) }}>
      {url ? <Box component="img" src={url} alt={alt} sx={{ width: '100%', height: '100%', minHeight: 0,
        objectFit: preview ? 'contain' : 'cover' }} />
        : failed ? fallback : near && <CircularProgress size={22} />}
    </Box>
  );
}

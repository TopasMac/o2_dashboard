import React from 'react';
import { IconButton, Tooltip } from '@mui/material';
import { TrendingUp } from '@mui/icons-material';
import { FaAirbnb } from 'react-icons/fa';
import { readDraft, writeDraft } from './ListingDraftStore';

export function listingUrl(data) {
  return data?.airbnb_link || (/^[1-9]\d*$/.test(data?.airbnb_id) ? 'https://www.airbnb.com/rooms/' + data.airbnb_id : '');
}

export function canOpenListing(url) {
  return /^https:\/\/(?:www\.)?airbnb\.(?:com|co\.uk|com\.mx|ca|de|fr|es|it|com\.au)\/(?:rooms|h)\//i.test(url);
}

const linkKey = (id, kind) => 'hausin:listing:v1:' + kind + '-' + id;

export function validListingShortcut(url) {
  if (typeof url !== 'string' || url.length > 2048 || !/^https:\/\//i.test(url) || /[\s\\]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return !parsed.username && !parsed.password;
  } catch { return false; }
}

export function shortcutUrl(id, kind) {
  try {
    const url = JSON.parse(readDraft(linkKey(id, kind)))?.url;
    return validListingShortcut(url) ? url : '';
  } catch { return ''; }
}

export function saveShortcutUrl(id, kind, url) {
  return writeDraft(linkKey(id, kind), JSON.stringify({ url }));
}

function Shortcut({ label, href, color, children }) {
  const title = href ? 'Open ' + label + ' in a new tab' : label + ' · Not configured';
  return <Tooltip title={title}>
    <span><IconButton size="small" aria-label={title} disabled={!href} sx={{ color }}
      {...(href ? { component: 'a', href, target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}
    </IconButton></span>
  </Tooltip>;
}

export default function ListingLinks({ unitId, listing }) {
  return <>
    <Shortcut label="Airbnb listing" color="#ff385c" href={canOpenListing(listing) ? listing : ''}>
      <FaAirbnb size={20} />
    </Shortcut>
    <Shortcut label="HausIn listing" color="var(--teal)" href={shortcutUrl(unitId, 'hausin')}>
      <span aria-hidden="true" style={{ width: 20, height: 20, backgroundColor: 'currentColor',
        mask: 'url(/branding/hausin/hausin-mark.png) center / contain no-repeat' }} />
    </Shortcut>
    <Shortcut label="Dynamic pricing" color="#2563eb" href={shortcutUrl(unitId, 'pricing')}><TrendingUp /></Shortcut>
  </>;
}

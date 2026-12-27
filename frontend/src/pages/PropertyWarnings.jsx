import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorOutline, HideImageOutlined } from '@mui/icons-material';
import { Tooltip } from '@mui/material';
import api from '../api';

export function usePropertyWarnings(type, rows, enabled) {
  const [warnings, setWarnings] = useState({});
  useEffect(() => {
    if (!enabled || !rows.length) return;
    let live = true;
    api.get('/api/admin/property-photos/' + type + '/warnings')
      .then(({ data }) => { if (live) setWarnings(data); })
      .catch(() => { if (live) setWarnings(null); });
    return () => { live = false; };
  }, [type, rows, enabled]);
  return enabled ? warnings : {};
}

export default function PropertyWarnings({ warnings, id, type }) {
  if (!warnings) return <span title="Could not check information or photos">?</span>;
  const summary = warnings[id];
  if (!summary) return null;
  const { sections, areas, empty } = summary;
  const path = '/' + type + 's/' + id + '/overview';
  const photos = [
    empty && 'No active ' + type + ' photos',
    areas > 0 && areas + (areas === 1 ? ' area' : ' areas') + ' missing photos',
  ].filter(Boolean).join(' · ');
  function badge(label, target, Icon, color) {
    return <Tooltip title={label} arrow>
      <Link to={target} aria-label={label} data-row-action="" style={{ display: 'inline-flex', color, padding: 2 }}>
        <Icon sx={{ fontSize: 17 }} />
      </Link>
    </Tooltip>;
  }
  if (!sections.length && !photos) return null;
  return <span style={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center' }}>
    {!!sections.length && badge('Missing information · ' + sections.join(', '),
      type === 'unit' ? path + '?tab=configuration' : path, ErrorOutline, '#b42318')}
    {photos && badge(photos, path + '?tab=pictures', HideImageOutlined, '#a65b00')}
  </span>;
}

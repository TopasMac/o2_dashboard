import React from 'react';
import { Link } from 'react-router-dom';
import { Box, Tooltip } from '@mui/material';
import { ImageOutlined } from '@mui/icons-material';
import { Photo, api as media } from './photoLibrary';

export default function PropertyThumbnail({ owner, thumbnail, adjustments, name, to }) {
  const path = media + owner + '/' + thumbnail;
  const empty = <ImageOutlined sx={{ color: 'text.disabled', fontSize: 21 }} />;
  return <Tooltip arrow enterDelay={350} title={thumbnail
    ? <Box sx={{ width: 240, height: 160 }}><Photo path={path} adjustments={adjustments} preview fill alt={name} /></Box>
    : 'Open pictures'}>
    <Link to={to} aria-label={'Pictures for ' + name}
      style={{ width: 64, height: 44, flexShrink: 0, borderRadius: 6, overflow: 'hidden', display: 'grid', placeItems: 'center', background: '#f1f4f5' }}>
      {thumbnail ? <Photo path={path} adjustments={adjustments} fill alt="" fallback={empty} /> : empty}
    </Link>
  </Tooltip>;
}

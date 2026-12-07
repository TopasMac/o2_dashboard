import * as React from 'react';
import { Navigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import useCurrentUserAccess from '../hooks/useCurrentUserAccess';
import { canAccessMobileFeature, getMobileV2EntryPath } from './mobileFeatures';

export default function MobileV2AccessGate({ feature, children, redirectToEntry = false }) {
  const access = useCurrentUserAccess();

  if (access.isLoading) {
    return (
      <Box
        sx={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          bgcolor: '#f4f7f6',
        }}
      >
        <CircularProgress aria-label="Cargando acceso" size={32} />
      </Box>
    );
  }

  if (!canAccessMobileFeature(access, feature)) {
    const entry = redirectToEntry && getMobileV2EntryPath(access);
    if (entry) return <Navigate to={entry} replace />;
    return (
      <Box sx={{ minHeight: '100dvh', bgcolor: '#f4f7f6', p: 2, pt: 8 }}>
        <Alert severity="warning">
          Tu cuenta no tiene acceso a esta página móvil.
        </Alert>
      </Box>
    );
  }

  return typeof children === 'function' ? children(access) : children;
}

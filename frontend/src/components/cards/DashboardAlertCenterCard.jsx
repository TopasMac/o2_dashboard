import React, { useEffect, useState } from 'react';
import { Card, CardContent, Box, Button } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import defaultTheme from '../../theme';
import DashboardCardHeader from './DashboardCardHeader';
import AlertCenter from './AlertCenter';
import AirbnbReviewsCard from './AirbnbReviewsCard';
import useAlerts from '../../hooks/useAlerts';
import ServicePaymentDialog from '../forms/ServicePaymentDialog';

const DashboardAlertCenterCard = ({ showAirbnbReviews = false, homepage = false, refreshKey = 0 }) => {
  const colors = useTheme().hausin?.colors || defaultTheme.hausin.colors;
  const { alerts, dismissAlert, refresh, loading, error, stateError, retryStates, legacyDismissalCount, importLegacyDismissals } = useAlerts();
  useEffect(() => { if (refreshKey) refresh(); }, [refreshKey, refresh]);
  const [paymentAlert, setPaymentAlert] = useState(null);
  const [tab, setTab] = useState('alerts');
  const [pendingReviews, setPendingReviews] = useState(null);

  const serviceAlerts = alerts.filter((a) =>
    [
      // Legacy types (if any still exist)
      'cfe-missing-payment',
      'internet-missing-payment',
      'hoa-missing-payment',
      'water-missing-payment',
      // New unified service-payment alert types
      'service-payment-overdue',
      'service-payment-due-soon',
      'service-payment-mismatch',
    ].includes(a.type)
  );

  const reservationAlerts = alerts.filter((a) =>
    ['booking-unpaid', 'booking-ical-conflict'].includes(a.type)
  );

  const homepagePayments = homepage && tab === 'alerts';
  const flushList = homepagePayments || (homepage && tab === 'reviews');
  const filters = (
    <Box component="span" role="group" aria-label="Filtrar alertas" sx={{ display: 'flex', flexWrap: 'wrap', gap: homepage ? 0.5 : 0.75, ml: homepage ? 'auto' : 0 }}>
      {[
        { value: 'alerts', label: `${homepage ? 'Payments' : 'Pagos de Servicios'} (${serviceAlerts.length})` },
        { value: 'notifications', label: `${homepage ? 'Conflicts' : 'Conflictos de Reservas'} (${reservationAlerts.length})` },
        ...(showAirbnbReviews ? [{ value: 'reviews', label: pendingReviews === null ? (homepage ? 'Reviews' : 'Reseñas Airbnb') : `${homepage ? 'Reviews' : 'Reseñas Airbnb'} (${pendingReviews})` }] : []),
      ].map((t) => {
        const active = tab === t.value;
        return (
          <Button
            key={t.value}
            onClick={() => setTab(t.value)}
            size="small"
            aria-pressed={active}
            sx={homepage ? { minWidth: 0, color: 'white', bgcolor: active ? 'rgba(255,255,255,0.2)' : undefined } : {
              minWidth: 0,
              px: 1.25,
              py: 0.75,
              fontSize: 13,
              fontWeight: 700,
              textTransform: 'none',
              border: '1px solid',
              borderRadius: '9px',
              borderColor: active ? '#087f80' : '#dce6e7',
              color: active ? '#fff' : '#4c5964',
              backgroundColor: active ? '#087f80' : '#f7fafa',
              '&:hover': {
                backgroundColor: active ? '#087f80' : '#edf5f5',
              },
            }}
          >
            {t.label}
          </Button>
        );
      })}
    </Box>
  );

  return (
    <Card
      elevation={0}
      sx={{
        height: 420,
        maxWidth: homepage ? undefined : 720,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        border: `1px solid ${homepage ? colors.border : '#dce6e7'}`,
        borderRadius: '16px',
        backgroundColor: '#fff',
        boxShadow: homepage ? 'none' : '0 2px 8px rgba(6, 24, 37, 0.06)',
        p: '14px',
      }}
    >
      {homepage ? <DashboardCardHeader sx={{ mt: '-14px', mx: '-14px', flexWrap: 'wrap', height: 'auto', py: 0.5, borderRadius: '15px 15px 0 0' }}>Alerts{filters}</DashboardCardHeader> : <Box component="h2" sx={{ m: 0, mb: 1.5, color: '#061825', fontSize: 21, lineHeight: 1.1 }}>
        Alerts
      </Box>}

      {stateError && (
        <Box role="alert" sx={{ color: 'error.main', fontSize: 13, mt: 1 }}>
          {stateError} <Button size="small" onClick={retryStates}>Reintentar</Button>
        </Box>
      )}
      {error && (
        <Box role="alert" sx={{ color: 'error.main', fontSize: 13 }}>
          No se pudieron actualizar las alertas. <Button size="small" onClick={refresh}>Reintentar</Button>
        </Box>
      )}
      {legacyDismissalCount > 0 && (
        <Button size="small" onClick={importLegacyDismissals} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Importar descartes de este navegador ({legacyDismissalCount})
        </Button>
      )}

      {!homepage && filters}

      <CardContent
        sx={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          mt: flushList ? '14px' : 1.5,
          border: `1px solid ${homepage ? colors.border : '#dce6e7'}`,
          borderRadius: '12px',
          p: flushList ? 0 : 1.5,
          '&:last-child': { pb: flushList ? 0 : 1.5 },
          ...(homepagePayments && {
            '& li': { px: 2, py: 1, borderBottom: `1px solid ${colors.subtle}` },
          }),
        }}
      >
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            pt: homepage ? 0 : 0.5,
            display: tab === 'alerts' ? 'block' : 'none',
          }}
        >
          <AlertCenter
            homepagePayments={homepage}
            alerts={serviceAlerts}
            dismissAlert={dismissAlert}
            loading={loading}
            embedded
            onPayService={setPaymentAlert}
          />
        </Box>
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            pt: 0.5,
            display: tab === 'notifications' ? 'block' : 'none',
          }}
        >
          {reservationAlerts.length > 0 && (
            <Box sx={{ mb: 1 }}>
              <AlertCenter
                alerts={reservationAlerts}
                dismissAlert={dismissAlert}
                loading={loading}
                embedded
              />
            </Box>
          )}
        </Box>
        {showAirbnbReviews && (
          <Box hidden={tab !== 'reviews'}>
            <AirbnbReviewsCard embedded onPendingCountChange={setPendingReviews} />
          </Box>
        )}
      </CardContent>
      {paymentAlert && (
        <ServicePaymentDialog
          alert={paymentAlert}
          onClose={() => setPaymentAlert(null)}
          onSaved={() => { setPaymentAlert(null); refresh(); }}
        />
      )}
    </Card>
  );
};

export default DashboardAlertCenterCard;

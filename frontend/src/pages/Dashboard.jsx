import React, { useState } from 'react';
import { Box, Stack } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DashboardNotificationsCard from '../components/cards/DashboardNotificationsCard';
import ActivityCard from '../components/cards/ActivityCard';
import DashboardAlertCenterCard from '../components/cards/DashboardAlertCenterCard';
import MonthSummaryCard from '../components/cards/MonthSummaryCard';
import DashboardQuickActions from '../components/cards/DashboardQuickActions';
import AppShell from '../components/layout/AppShell';
export default function Dashboard({
  showAirbnbReviews = false,
  showServiceJobs = false
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const [refreshKey, setRefreshKey] = useState(0);
  return <AppShell title="Dashboard" withCard={false}>
      <Box sx={{
      height: '100%',
      overflowY: 'auto',
      p: {
        xs: 0.5,
        md: 1.5
      },
      color: colors.textPrimary
    }}>
        <Stack gap={2}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '250px minmax(0, 1fr)' }, gap: 2, alignItems: 'stretch' }}>
          <DashboardQuickActions compact isAdmin={showServiceJobs} onSaved={() => setRefreshKey(n => n + 1)} />
          <MonthSummaryCard compact refreshKey={refreshKey} />
          </Box>
          <Box sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            lg: 'repeat(2, minmax(0, 1fr))',
            xl: showServiceJobs ? 'minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))'
          },
          alignItems: 'start',
          gap: 2
        }}>
            <DashboardAlertCenterCard showAirbnbReviews={showAirbnbReviews} refreshKey={refreshKey} homepage />
            <ActivityCard showServiceJobs={showServiceJobs} refreshKey={refreshKey} homepage />
            {showServiceJobs && <DashboardNotificationsCard />}
          </Box>
        </Stack>
      </Box>
    </AppShell>;
}

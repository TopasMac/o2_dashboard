import React, { useState } from 'react';
import { Box, Snackbar, Stack } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import MyDay from '../components/cards/MyDay';
import ActivityCard from '../components/cards/ActivityCard';
import DashboardAlertCenterCard from '../components/cards/DashboardAlertCenterCard';
import MonthSummaryCard from '../components/cards/MonthSummaryCard';
import DashboardQuickActions from '../components/cards/DashboardQuickActions';
import AppShell from '../components/layout/AppShell';
import TaskDialog from './myTasks/TaskDialog';
import { saveTask, useTaskOptions } from './myTasks/taskApi';

function DashboardTaskEditor({ task, onClose, onSaved }) {
  const { options, unitError } = useTaskOptions();
  const [saving, setSaving] = useState(false);
  async function save(fields) {
    setSaving(true);
    try {
      const { data } = await saveTask(task.id, fields);
      onSaved(data);
    } finally {
      setSaving(false);
    }
  }
  return <TaskDialog dashboard task={task} options={options} unitError={unitError}
    saving={saving} onSave={save} onClose={onClose} />;
}

export default function Dashboard({
  showAirbnbReviews = false,
  showServiceJobs = false
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  return <AppShell title="Dashboard" withCard={false}>
      <Box sx={{
      height: '100%',
      boxSizing: 'border-box',
      overflowY: 'auto',
      p: {
        xs: 0.5,
        md: 1.5
      },
      color: colors.textPrimary
    }}>
        <Stack gap={2} sx={{ height: '100%' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: showServiceJobs ? 'clamp(370px, 28vw, 416px) minmax(0, 1fr)' : '250px minmax(0, 1fr)' }, gap: 2, alignItems: 'stretch' }}>
          <DashboardQuickActions compact isAdmin={showServiceJobs} onNewTask={() => setEditor({})} onSaved={() => setRefreshKey(n => n + 1)} />
          <MonthSummaryCard canOpenReviews={showAirbnbReviews} compact refreshKey={refreshKey} />
          </Box>
          {showServiceJobs ? (
            <MyDay refreshKey={refreshKey} showAirbnbReviews={showAirbnbReviews} revision={revision} edit={setEditor} />
          ) : (
            <Box sx={{ display: 'grid', gridTemplateColumns: { lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
              <DashboardAlertCenterCard showAirbnbReviews={showAirbnbReviews} refreshKey={refreshKey} homepage />
              <ActivityCard refreshKey={refreshKey} homepage />
            </Box>
          )}
        </Stack>
      </Box>
      {showServiceJobs && editor && (
        <DashboardTaskEditor task={editor} onClose={() => setEditor(null)} onSaved={task => {
          setEditor(null);
          setRevision(n => n + 1);
          setNotice(task.code + (editor.id ? ' updated' : ' created'));
        }} />
      )}
      <Snackbar open={Boolean(notice)} message={notice} autoHideDuration={4000} onClose={() => setNotice('')} />
    </AppShell>;
}

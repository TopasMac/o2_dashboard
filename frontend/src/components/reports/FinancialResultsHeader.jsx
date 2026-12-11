import React from 'react';
import { Box, Button, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import YearMonthPicker from '../layout/components/YearMonthPicker';

const teal = theme => theme.hausin.colors.primaryTeal;

export default function FinancialResultsHeader({ ym, setYm, monthOptions, tab, setTab }) {
  return <Box component="header" sx={{
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2.5, rowGap: 1, mb: 1.5,
    '& > *': { flexShrink: 0 },
  }}>
    <Typography variant="h2" component="h1" sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
      <BarChartOutlined sx={{ color: teal }} /> Financial Results
    </Typography>
    <YearMonthPicker value={ym} onChange={setYm} options={monthOptions} allowClear={false}
      label="" inputAriaLabel="Reporting month" leadingIcon={<CalendarTodayOutlined fontSize="small" />}
      sx={{ width: 235, '& .MuiOutlinedInput-root': {
        height: 42, color: teal, fontWeight: 600, borderRadius: 2,
        bgcolor: t => alpha(teal(t), 0.08), pl: 0.75,
        '& fieldset': { borderColor: t => alpha(teal(t), 0.32) },
        '& .MuiIconButton-root': { color: 'inherit' },
      } }} />
    <Tabs value={tab} onChange={(_, value) => setTab(value)} aria-label="Financial results view"
      sx={{ flex: '0 0 auto', border: 1, borderColor: 'divider', bgcolor: 'background.paper', borderRadius: 2, p: 0.375, minHeight: 0,
        '& .MuiTabs-list': { gap: 0.5 }, '& .MuiTabs-indicator': { display: 'none' },
        '& .MuiTab-root': { minWidth: 0, minHeight: 34, py: 0.5, px: 1.5, textTransform: 'none', borderRadius: 1 },
        '& .Mui-selected': { bgcolor: t => t.hausin.colors.primaryTeal, color: 'white !important' } }}>
      <Tab label="Consolidated" value={2} /><Tab label="HausIn" value={0} /><Tab label="Housekeepers" value={1} />
    </Tabs>
    <Tooltip title="PDF reporting is coming soon." describeChild>
      <Box component="span" tabIndex={0} sx={{ ml: 'auto', display: 'inline-flex' }}>
        <Button disabled variant="outlined" startIcon={<FileDownloadOutlined />} sx={{
          height: 42, borderRadius: 2, textTransform: 'none',
          '&.Mui-disabled': { color: t => alpha(teal(t), 0.75), borderColor: t => alpha(teal(t), 0.3) },
        }}>Download PDF</Button>
      </Box>
    </Tooltip>
  </Box>;
}

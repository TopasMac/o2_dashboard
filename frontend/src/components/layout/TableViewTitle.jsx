import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { useTheme } from '@mui/material/styles';

export default function TableViewTitle({ icon: Icon, title, views, value, onChange }) {
  const { colors, controls } = useTheme().hausin;
  return <Box component="span" sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      <Icon sx={{ color: colors.primaryTeal }} />{title}
    </Box>
    <Box component="span" display="flex" flexWrap="wrap">
      {views.map(([key, label]) => (
        <ButtonBase key={key} aria-pressed={value === key}
          onClick={() => { if (key !== value) onChange(key); }}
          sx={{
            px: 1.5, minHeight: controls.compactHeight, color: colors.textSecondary, fontSize: controls.fontSize,
            fontWeight: 400, borderLeft: '1px solid ' + colors.border,
            '&:hover': { bgcolor: colors.subtle },
            '&[aria-pressed="true"]': {
              color: colors.primaryTeal, fontWeight: 600, boxShadow: 'inset 0 -2px ' + colors.primaryTeal,
            },
            '&.Mui-focusVisible': { outline: '2px solid ' + colors.primaryTeal, outlineOffset: -2 },
          }}>{label}</ButtonBase>
      ))}
    </Box>
  </Box>;
}

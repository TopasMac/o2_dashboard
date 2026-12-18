import React from 'react';
import { Button, DialogActions } from '@mui/material';
import defaultTheme from '../../theme';

// Only the content scrolls. Keep the title and actions as direct paper children.
export const dashboardFormSx = theme => {
  const { colors } = theme.hausin || defaultTheme.hausin;
  return {
    '& .MuiDialog-paper': { maxWidth: 600, overflow: 'hidden', borderRadius: '12px' },
    '& .MuiDialogTitle-root': {
      flexShrink: 0, px: 3, py: 1.75, bgcolor: colors.primaryTeal, color: 'white',
      fontSize: 19, lineHeight: 1.35, fontWeight: 600, overflowWrap: 'anywhere',
    },
    '& .MuiDialogTitle-root + .MuiDialogContent-root': {
      minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', pt: 2.5,
    },
    '& .MuiDialogActions-root': {
      flexShrink: 0, px: 3, py: 1.5, borderTop: '1px solid ' + colors.border, bgcolor: 'white',
    },
  };
};

export function DashboardFormActions({ formId, onCancel, saving, disabled, saveLabel = 'Save' }) {
  return (
    <DialogActions>
      <Button type="button" variant="outlined" color="error" disabled={saving} onClick={onCancel}
        sx={{ '&:not(:disabled)': { color: 'error.main', borderColor: 'error.main' } }}>
        Cancel
      </Button>
      <Button type="submit" form={formId} variant="contained" disabled={saving || disabled}
        sx={theme => ({ '&:not(:disabled)': { bgcolor: (theme.hausin || defaultTheme.hausin).colors.primaryTeal, color: 'white' } })}>
        {saveLabel}
      </Button>
    </DialogActions>
  );
}

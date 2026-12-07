import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';

export default function TransactionTableFilters({ fields, suggestions, filters, setFilters, onClear }) {
  return (
    <>
      {fields.map(({ key, label, width, placeholder }) => (
        <Box key={key} sx={{ width, minWidth: 150, display: 'grid', gap: 0.5 }}>
          <Typography component="span" sx={theme => ({
            color: theme.hausin.colors.textSecondary, fontSize: '0.75rem', fontWeight: 600,
          })}>{label}</Typography>
          <Autocomplete
            size="small"
            clearOnBlur={false}
            options={suggestions[key]}
            value={suggestions[key].includes(filters[key]) ? filters[key] : null}
            inputValue={filters[key]}
            onInputChange={(_, value, reason) => {
              if (reason !== 'reset') setFilters(previous => ({ ...previous, [key]: value }));
            }}
            onChange={(_, value) => setFilters(previous => ({ ...previous, [key]: value || '' }))}
            sx={theme => ({ '& .MuiOutlinedInput-root': { height: theme.hausin.controls.height } })}
            renderInput={params => <TextField {...params} placeholder={placeholder} inputProps={{ ...params.inputProps, 'aria-label': label }} />}
          />
        </Box>
      ))}
      <Button variant="outlined" disabled={!Object.values(filters).some(Boolean)}
        onClick={onClear} sx={theme => ({ whiteSpace: 'nowrap', alignSelf: 'flex-end', height: theme.hausin.controls.height })}>
        Clear Filters
      </Button>
    </>
  );
}

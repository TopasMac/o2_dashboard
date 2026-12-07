import React from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';

export default function UnitSelector({ units, selected, onChange, inline = false }) {
  const [searchOpen, setSearchOpen] = React.useState(false);
  return (
    <Autocomplete
      {...(inline && {
        open: searchOpen,
        forcePopupIcon: false,
        onInputChange: (_, text, reason) => setSearchOpen(reason === 'input' && Boolean(text.trim())),
        onClose: () => setSearchOpen(false),
      })}
      fullWidth
      size="small"
      options={units}
      value={selected}
      onChange={(_, unit) => onChange(unit)}
      getOptionLabel={(unit) => `${unit.unitName}${unit.city ? ` · ${unit.city}` : ''}`}
      isOptionEqualToValue={(option, value) => String(option.id) === String(value.id)}
      noOptionsText="No encontramos esa unidad"
      clearText="Limpiar"
      openText="Ver unidades"
      closeText="Cerrar"
      renderInput={(params) => (
        <TextField
          {...params}
          label={inline ? undefined : "Unidad"}
          placeholder={inline ? 'Buscar unidad...' : 'Escribe para buscar'}
          inputProps={{ ...params.inputProps, autoComplete: 'off', 'aria-label': 'Unidad' }}
        />
      )}
    />
  );
}

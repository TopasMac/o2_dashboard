import React from 'react';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import './VacancyBadge.css';

export default function VacancyBadge({ days }) {
  if (!Number.isInteger(days) || days < 7) return null;
  return <span className="agenda-vacancy" title={`${days} días desde la última salida hasta esta entrada`}>
    <WarningAmberOutlined />{days} días
  </span>;
}

import React from 'react';
import { Box, Tooltip, useTheme } from '@mui/material';
import { alpha, lighten } from '@mui/material/styles';

export const money = (value) => (value < 0 ? '-$' : '$') + Math.abs(value).toLocaleString('en-US');
export function format(key, value) {
  if (value == null) return '—';
  if (['occupancy', 'mix', 'revenueMix'].includes(key)) return value + '%';
  return ['adr', 'revpar', 'revenue', 'owner', 'after'].includes(key) ? money(value) : value;
}

function useColors() {
  const { primaryTeal } = useTheme().hausin.colors;
  return [primaryTeal, lighten(primaryTeal, 0.42)];
}

export function Chart({ monthly, series, bars }) {
  const colors = useColors();
  const keys = Object.keys(series);
  const pairedBars = bars && keys.length > 1;
  const longest = Math.max(...monthly.flatMap((row) => keys.map((key) => format(key, row[key]).length)));
  const columnWidth = Math.max(
    40,
    longest * 6 + 4,
    monthly.some((row) => row.month.length > 3) ? 46 : 0,
  );
  const values = monthly.flatMap((row) => keys.map((key) => row[key] ?? 0));
  const step = keys[0] === 'occupancy' ? 25 : Math.max(...values) > 4000 ? 1000 : 100;
  const max =
    keys[0] === 'occupancy' ? 100 : Math.max(1, Math.ceil(Math.max(...values) / (4 * step))) * 4 * step;
  const min = Math.min(0, Math.floor(Math.min(...values) / (4 * step)) * 4 * step);
  const position = (value) => ((value - min) * 100) / (max - min);
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const points = (key) =>
    monthly.map((row, i) => [((i + 0.5) * 120) / monthly.length, 100 - position(row[key])]);
  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, fontSize: 12, my: 1 }}>
        {keys.map((key, i) => (
          <span key={key}>
            <span style={{ color: colors[i] }}>● </span>
            {series[key]}
          </span>
        ))}
      </Box>
      <Box sx={{ overflowX: 'auto' }}>
        <Box
          sx={{
            position: 'relative',
            minWidth: monthly.length * columnWidth,
            height: 150,
            ml: '60px',
            mr: 1,
            mt: pairedBars ? 4.5 : 3,
            mb: keys.length > 1 && !bars ? 6 : 4,
            fontSize: 11,
            color: 'text.secondary',
          }}
        >
          {ticks.map((t) => (
            <Box
              key={t}
              sx={{
                position: 'absolute',
                top: (1 - t) * 100 + '%',
                width: '100%',
                borderTop: 1,
                borderColor: 'divider',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  right: '102%',
                  transform: 'translateY(-55%)',
                }}
              >
                {format(keys[0], min + (max - min) * t)}
              </span>
            </Box>
          ))}
          {!bars && (
            <svg
              width="100%"
              height="100%"
              viewBox="0 0 120 100"
              preserveAspectRatio="none"
              style={{ position: 'absolute' }}
            >
              {keys.map((key, i) => (
                <g key={key}>
                  {keys.length === 1 && (
                    <polygon
                      points={
                        60 / monthly.length +
                        ',100 ' +
                        points(key).join(' ') +
                        ' ' +
                        (120 - 60 / monthly.length) +
                        ',100'
                      }
                      fill={alpha(colors[i], 0.12)}
                    />
                  )}
                  <polyline
                    points={points(key).join(' ')}
                    stroke={colors[i]}
                    fill="none"
                    strokeWidth="2.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
            </svg>
          )}
          {monthly.map((row, i) => (
            <Tooltip
              key={row.id}
              arrow
              title={
                <>
                  {row.month}
                  {keys.map((key) => (
                    <div key={key}>
                      {series[key]} · {format(key, row[key])}
                    </div>
                  ))}
                </>
              }
            >
              <Box
                tabIndex={0}
                sx={{
                  position: 'absolute',
                  height: '100%',
                  left: (i * 100) / monthly.length + '%',
                  width: 100 / monthly.length + '%',
                  display: 'flex',
                  alignItems: 'end',
                  justifyContent: 'center',
                  '&:hover, &:focus': { bgcolor: alpha(colors[0], 0.07) },
                }}
              >
                {keys.map((key, j) =>
                  row[key] == null ? null : bars ? (
                    <Box
                      key={key}
                      sx={{
                        position: 'absolute',
                        left: (keys.length === 1 ? 30 : 16 + j * 34) + '%',
                        width: keys.length === 1 ? '40%' : '34%',
                        bottom: position(Math.min(0, row[key])) + '%',
                        height: Math.abs(position(row[key]) - position(0)) + '%',
                        bgcolor: colors[j],
                        borderRadius: '3px 3px 0 0',
                      }}
                    />
                  ) : (
                    <Box
                      key={key}
                      sx={{
                        position: 'absolute',
                        bottom: position(row[key]) + '%',
                        transform: 'translateY(50%)',
                        border: '2px solid ' + colors[j],
                        bgcolor: 'white',
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                      }}
                    />
                  ),
                )}
                {keys.map((key, j) => {
                  if (row[key] == null) return null;
                  const below = !bars && j === 1;
                  const anchor = pairedBars ? Math.max(0, ...keys.map((k) => row[k] ?? 0)) : row[key];
                  return (
                    <Box
                      component="span"
                      key={'label-' + key}
                      aria-label={row.month + ' ' + series[key] + ' ' + format(key, row[key])}
                      sx={{
                        position: 'absolute',
                        bottom: position(anchor) + '%',
                        transform: below
                          ? 'translateY(calc(100% + 6px))'
                          : 'translateY(-' + (pairedBars ? 4 + 13 * (keys.length - 1 - j) : 6) + 'px)',
                        fontSize: 10,
                        fontWeight: 600,
                        lineHeight: '13px',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        color: j === 0 ? colors[0] : 'text.primary',
                        backgroundColor: 'rgba(255,255,255,0.92)',
                        borderRadius: '3px',
                        px: '1px',
                        pointerEvents: 'none',
                      }}
                    >
                      {format(key, row[key])}
                    </Box>
                  );
                })}
                <span
                  style={{
                    position: 'absolute',
                    top: !bars && keys.length > 1 ? '116%' : '105%',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {row.month}
                </span>
              </Box>
            </Tooltip>
          ))}
        </Box>
      </Box>
    </>
  );
}

export function Donut({ channels }) {
  const colors = { Airbnb: '#FF385C', Private: useTheme().hausin.colors.primaryTeal };
  return (
    <Box sx={{ position: 'relative', width: 130, height: 130, mx: 'auto' }}>
      <svg viewBox="0 0 100 100" role="img" aria-label="Reservation mix">
        {channels.map((row, i) => (
          <circle
            key={row.channel}
            aria-label={row.channel}
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke={colors[row.channel]}
            strokeWidth="14"
            pathLength="100"
            strokeDasharray={row.mix + ' 100'}
            strokeDashoffset={i ? -channels[0].mix : 0}
            transform="rotate(-90 50 50)"
          >
            <title>
              {row.channel} {row.mix}%
            </title>
          </circle>
        ))}
      </svg>
      <Box
        sx={{
          position: 'absolute',
          inset: '30% 0',
          textAlign: 'center',
          fontSize: 13,
          pointerEvents: 'none',
        }}
      >
        <strong style={{ fontSize: 20 }}>{channels[0].mix}%</strong>
        <br />
        {channels[0].channel}
      </Box>
    </Box>
  );
}

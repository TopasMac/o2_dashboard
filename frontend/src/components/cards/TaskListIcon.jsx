import React from 'react';

export default function TaskListIcon({ width, height }) {
  return (
    <svg width={width} height={height} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7l2 2 4-5M13 7h8M13 17h8" />
      <circle cx="6" cy="17" r="2.25" />
    </svg>
  );
}

import React, { useLayoutEffect, useRef, useState } from 'react';

import { ChevronRightIcon } from '@heroicons/react/24/outline';

export default function DayList({ title, count, overdue, children }) {
  const [expanded, setExpanded] = useState(false);
  const heading = title + ' (' + count + ')';
  return <div className={overdue ? 'day-group late' : 'day-group'}>
    <h4>{overdue ? (
      <button className="day-overdue-toggle" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
        <ChevronRightIcon width={15} />{heading}
      </button>
    ) : heading}</h4>
    {(!overdue || expanded) && <ListBody overdue={overdue}>{children}</ListBody>}
  </div>;
}

// Payment references and task descriptions can wrap, so size the initial viewport to three actual rows.
function ListBody({ overdue, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!overdue) return;
    const list = ref.current;
    const rows = Array.from(list.querySelectorAll(':scope > ul > li, :scope > .day-task')).slice(0, 3);
    if (!rows.length) {
      list.style.maxHeight = '';
      return;
    }
    const measure = () => {
      const height = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
      if (height) list.style.maxHeight = height + 'px';
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    rows.forEach(row => observer.observe(row));
    return () => observer.disconnect();
  }, [overdue, children]);
  return <div ref={ref} className="day-list">{children}</div>;
}

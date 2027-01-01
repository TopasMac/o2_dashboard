import { useEffect, useState } from 'react';
import api from '../../api';

export default function useGuideChecks(unitId, scope, ready, snapshot) {
  const [remote, setRemote] = useState(null);
  useEffect(() => {
    if (!ready) return;
    let version = 0;
    async function load() {
      const current = ++version;
      try {
        const result = await api.get('/api/admin/property-photos/unit/' + unitId + '/guide-progress');
        if (current === version && result.data.checks !== undefined) setRemote({ unitId, scope, checks: result.data.checks, hasCode: result.data.hasCommonAreaCode });
      } catch {
        if (current === version) setRemote(previous => ({ ...(previous?.unitId === unitId && previous.scope === scope ? previous : {}), unitId, scope, failed: true }));
      }
    }
    const sync = event => { if (event.key === 'hausin:listing:v1:' + scope) load(); };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
    window.addEventListener('focus', load);
    window.addEventListener('storage', sync);
    return () => {
      version++;
      clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('storage', sync);
    };
  }, [ready, unitId, scope, snapshot]);
  return ready && remote?.unitId === unitId && remote.scope === scope ? remote : null;
}

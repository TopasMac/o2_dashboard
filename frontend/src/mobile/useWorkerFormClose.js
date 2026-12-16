import { useEffect } from 'react';

export default function useWorkerFormClose(onClose, dirty, saving) {
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = event => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return () => {
    if (saving) return;
    if (!dirty || window.confirm('Tienes cambios sin guardar. ¿Quieres descartarlos?')) onClose();
  };
}

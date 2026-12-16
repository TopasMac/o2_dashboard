import api from '../api';
import useAlerts from '../hooks/useAlerts';
import { useSnapshot } from './agendaData';
import { getTodayYmd } from './calendarModel';
import { buildMobileServiceAlerts } from './mobileAlertsModel';

const emptyAlerts = [];
async function fetchPayments(_, signal) {
  return (await api.get('/api/dashboard/alerts', { signal })).data.serviceAlerts;
}

export default function useMobilePayments(version) {
  const payments = useSnapshot(fetchPayments, 'payments', version);
  const { alerts, retryStates, statesReady, stateError } = useAlerts({
    serverAlerts: payments.data || emptyAlerts, autoFetch: false,
  });
  return {
    items: payments.data && statesReady && !stateError ? buildMobileServiceAlerts(alerts, getTodayYmd()) : null,
    loading: payments.loading || (!statesReady && !stateError),
    error: payments.error || stateError,
    retryStates,
  };
}

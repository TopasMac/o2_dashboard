import { useEffect, useRef, useState } from 'react';
import {
  BrowserRouter as Router,
  createBrowserRouter, RouterProvider, useBlocker,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import Layout from './components/Layout';
import Employees from './pages/Employees';
import ServicesPaymentsV2 from './pages/ServicesPaymentsV2';
import UnitMonthlyReport from './pages/UnitMonthlyReport';
import AirbnbPayoutsRecon from './pages/AirbnbPayoutsRecon';
import Dashboard from './pages/Dashboard';
import AirbnbReviews from './pages/AirbnbReviews';
import SeeBookings from './pages/SeeBookings';
import Units from './pages/Units';
import UnitOverview from './pages/unitOverview/UnitOverview';
import UnitDetails from './pages/UnitDetails';
import { propertyDashboard } from './propertyDashboard';
import EditClientForm from './components/forms/EditClientForm';
import UnitTransactionNewFormRHF from './components/forms/UnitTransactionNewFormRHF';
import EditUnitTransactionForm from './components/forms/UnitMonthlyReportPage/UnitMonthlyEditUnitTransactionForm';
import NewO2TransactionForm from './components/forms/NewO2TransactionForm';
import EditO2TransactionForm from './components/forms/EditO2TransactionForm';
import O2Transactions from './pages/O2Transactions';
import PortfolioPerformance from './pages/portfolio/PortfolioPerformance';
import O2Results from './components/reports/O2Results';
import CondoDetails from './pages/CondoDetails';
import Condos from './pages/Condos';
import Clients from './pages/Clients';
import ServiceProviders from './pages/ServiceProviders';
import MyTasks from './pages/MyTasks';
import ServiceJobs from './pages/ServiceJobs';
import ClientForm from './components/forms/ClientForm';
import NewCondoForm from './components/forms/NewCondoForm';
import EditCondoForm from './components/forms/EditCondoForm';
import Owners2UnitTransactions from './pages/Owners2UnitTransactions';
import HKTransactions from './pages/HKTransactions';
import HRTransactions from './pages/HRTransactions';
import EmployeeCashAdmin from './pages/EmployeeCashAdmin';
import Reports from './pages/Reports';
import AccountingRecords from './pages/AccountingRecords';
import Occupancy from './pages/Occupancy';
import Login from './pages/Login';
import ManagerDashboard from './pages/ManagerDashboard';
import './styles/form.css';
import NewClientUnitNote from './components/forms/NewClientUnitNote';
import UnitBalance from './pages/UnitBalance';
import NewUnitLedgerForm from './components/forms/NewUnitLedgerForm';
import EditUnitLedgerForm from './components/forms/EditUnitLedgerForm';
import IconGallery from './components/dev/IconGallery';
import ReportComments from './pages/ReportComments';
import NewReportCommentForm from './components/forms/NewReportCommentForm';
import UnitContract from './pages/UnitContract';
import CheckInOutView from './pages/CheckInOutView';
import HKCleaningsView from './pages/HKCleaningsView';
import HKCleaningsRecon from './pages/HKCleaningsRecon';
import TimelineUnitCalendar from './pages/TimelineUnitCalendar';
import BookingsTimeline from './pages/BookingsTimeline';
import AirbnbCalTable from './pages/AirbnbCalTable';
import HKResults from './components/reports/HKResults';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import SocialPosts from './pages/SocialPosts';
import SocialCalendar from './pages/SocialCalendar';
import ShareLinkHandler from './pages/ShareLinkHandler';
import Onboarding from './pages/Onboarding';
import UnitAmenities from './pages/UnitAmenities';
import UnitInventoryPage from './pages/UnitInventory';
import AppBranding from './components/AppBranding';
import MobileV2AccessGate from './mobile/MobileV2AccessGate';
import MobileV2Shell from './mobile/MobileV2Shell';
import MobileV2Notifications from './mobile/MobileV2Notifications';
import MobileV2Payments from './mobile/MobileV2Payments';
import { MobileTasksPage } from './mobile/HomeTasks';
import MobileV2Home from './mobile/MobileV2Home';
import MobileV2Calendar from './mobile/MobileV2Calendar';
import AdminWorkAgenda from './mobile/AdminWorkAgenda';
import MobileV2Cleanings from './mobile/MobileV2Cleanings';
import MobileV2Units from './mobile/MobileV2Units';
import MobileV2EntryRedirect from './mobile/MobileV2EntryRedirect';
import { MOBILE_FEATURES } from './mobile/mobileFeatures';

import { isMobileHost, mobilePage, mobilePath } from './mobile/mobileRoutes';

function LegacyMobileRedirect() {
  const { pathname, search, hash, state } = useLocation();
  const path = pathname.replace(/\/$/, '').toLowerCase();
  const destination = path === '/m/login' ? '/login' : mobilePage(path)?.path;
  return <Navigate to={destination ? destination + search + hash : '/'} state={state} replace />;
}

// --- Sticky mobile/desktop shell preference ---
function PreferredShellStickyRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  const firstLoadRef = useRef(true);

  // Remember user's current shell on every path change
  useEffect(() => {
    const path = location.pathname || '';
    try {
      if (path === '/m' || path.startsWith('/m/')) {
        // Every mobile route belongs to Mobile V2. Pre-V2 paths are handled by
        // the Mobile V2 entry route below.
        localStorage.setItem('o2_preferred_shell', 'mobile-v2');
      } else if (path && path !== '/login') {
        // any non-/m and non-login path counts as desktop shell
        localStorage.setItem('o2_preferred_shell', 'desktop');
      }
    } catch {}
  }, [location.pathname]);

  // On first load only, migrate both the previous generic "mobile" value and
  // the current value to Mobile V2. Never send users to the legacy shell.
  useEffect(() => {
    if (!firstLoadRef.current) return;
    firstLoadRef.current = false;
    try {
      const pref = localStorage.getItem('o2_preferred_shell');
      const path = location.pathname || '';
      if ((pref === 'mobile' || pref === 'mobile-v2') && path !== '/login' && !path.startsWith('/m')) {
        navigate('/m/v2', { replace: true });
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
// --- end sticky preference ---

// --- Role helpers & guard ---
function getToken() {
  try {
    return localStorage.getItem('token') || null;
  } catch {
    return null;
  }
}

function getUserRolesFromToken(token) {
  if (!token) return [];
  try {
    const parts = token.split('.');
    if (parts.length < 2) return [];
    // Base64URL decode payload
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(escape(window.atob(base64))));
    const roles = json.roles || json.authorities || json.roles_claim || [];
    return Array.isArray(roles) ? roles : (typeof roles === 'string' ? [roles] : []);
  } catch {
    return [];
  }
}

function hasAnyRole(userRoles, allowedRoles) {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  const set = new Set((userRoles || []).map(String));
  return allowedRoles.some(r => set.has(String(r)));
}

// Guard that requires authentication + one of the allowed roles
function RoleRoute({ roles = [], children, fallback = '/dashboard' }) {
  const location = useLocation();
  const token = getToken();
  if (!token) return <Navigate to="/login" replace state={{ from: location }} />;
  const userRoles = getUserRolesFromToken(token);
  return hasAnyRole(userRoles, roles) ? children : <Navigate to={fallback} replace />;
}
// --- end role helpers ---

function DashboardRoute() {
  const userRoles = getUserRolesFromToken(getToken());
  const isAdmin = hasAnyRole(userRoles, ['ROLE_ADMIN']);
  return <Dashboard showAirbnbReviews={isAdmin} showServiceJobs={isAdmin} />;
}

function ActivityScheduleRoute() {
  const roles = getUserRolesFromToken(getToken());
  return <CheckInOutView showServiceJobs={hasAnyRole(roles, ['ROLE_ADMIN'])} />;
}

// Decides where to land after auth based on role
function LandingRedirect() {
  const token = getToken();
  if (!token) return <Navigate to="/login" replace />;
  const roles = getUserRolesFromToken(token);
  if (Array.isArray(roles) && roles.includes('ROLE_MANAGER')) {
    return <Navigate to="/manager-dashboard" replace />;
  }
  if (Array.isArray(roles) && roles.includes('ROLE_ADMIN')) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Navigate to="/m/v2" replace />;
}

// PrivateRoute wrapper to check authentication
function PrivateRoute({ children }) {
  const token = localStorage.getItem('token');
  const location = useLocation();
  return token ? children : <Navigate to="/login" replace state={{ from: location }} />;
}

function AppRoutes({ mobileHost }) {
  return (
    <>
        <AppBranding />
        {!mobileHost && <PreferredShellStickyRedirect />}
        <Routes>
        {/* Login Page */}
        <Route path="/login" element={<Login />} />

        {/* All other pages wrapped in Layout and protected */}
        {!mobileHost && <Route
          element={
            <PrivateRoute>
              <Layout />
            </PrivateRoute>
          }
        >
          <Route
            path="/services-payments"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <ServicesPaymentsV2 />
              </RoleRoute>
            }
          />
          <Route index element={<LandingRedirect />} />
          <Route path="/" element={<LandingRedirect />} />
          <Route
            path="/dashboard"
            element={
              <RoleRoute roles={['ROLE_ADMIN','ROLE_MANAGER']}>
                <DashboardRoute />
              </RoleRoute>
            }
          />
          <Route
            path="/bookings"
            element={
              <RoleRoute roles={['ROLE_ADMIN','ROLE_MANAGER']}>
                <SeeBookings />
              </RoleRoute>
            }
          />
          <Route
            path="/bookings-basic"
            element={<Navigate to="/bookings?view=basic" replace />}
          />
          <Route
            path="/see-bookings-basic"
            element={<Navigate to="/bookings?view=basic" replace />}
          />
          <Route path="/bookings-reviews" element={
            <RoleRoute roles={['ROLE_ADMIN']}><AirbnbReviews /></RoleRoute>
          } />
          <Route path="/bookings/search" element={<Navigate to="/bookings" replace />} />
          <Route path="/clients" element={<Clients />} />
          <Route
            path="/service-providers"
            element={
              <RoleRoute roles={['ROLE_ADMIN']} fallback="/">
                <ServiceProviders />
              </RoleRoute>
            }
          />
          <Route path="/clients/new" element={<ClientForm />} />
          <Route path="/clients/edit/:id" element={<EditClientForm />} />
          <Route path="/onboarding" element={<RoleRoute roles={['ROLE_ADMIN']}><Onboarding /></RoleRoute>} />
          <Route path="/units" element={<RoleRoute roles={['ROLE_ADMIN']}><Units canManage={propertyDashboard} /></RoleRoute>} />
          <Route path="/units/:id/overview" element={<RoleRoute roles={['ROLE_ADMIN']}><UnitOverview canManage={propertyDashboard} /></RoleRoute>} />
          <Route path="/units/:id" element={<RoleRoute roles={['ROLE_ADMIN']}><UnitDetails /></RoleRoute>} />
          <Route path="/settings" element={<Navigate replace to="/settings/unit-amenities" />} />
          <Route path="/settings/unit-amenities" element={<RoleRoute roles={['ROLE_ADMIN']}><UnitAmenities /></RoleRoute>} />
          <Route path="/condos" element={<RoleRoute roles={['ROLE_ADMIN']}><Condos canOpenDetails={propertyDashboard} /></RoleRoute>} />
          {propertyDashboard && (
            <Route path="/condos/:id/overview" element={<RoleRoute roles={['ROLE_ADMIN']} fallback="/condos"><CondoDetails /></RoleRoute>} />
          )}
          <Route path="/condos/edit/:id" element={<RoleRoute roles={['ROLE_ADMIN']}><EditCondoForm /></RoleRoute>} />
          <Route path="/condos/new" element={<RoleRoute roles={['ROLE_ADMIN']}><NewCondoForm /></RoleRoute>} />
          <Route path="/hk-transactions" element={<HKTransactions />} />
          <Route path="/hr-transactions" element={<HRTransactions />} />
          <Route
            path="/employee-cash-admin"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <EmployeeCashAdmin />
              </RoleRoute>
            }
          />
          <Route path="/hk-results" element={<HKResults />} />
        <Route path="/hk-cleanings" element={<HKCleaningsView />} />
        <Route
          path="/service-jobs"
          element={
            <RoleRoute roles={['ROLE_ADMIN']} fallback="/">
              <ServiceJobs />
            </RoleRoute>
          }
        />
        <Route
          path="/hk-cleanings-reconcile"
          element={
            <RoleRoute roles={['ROLE_ADMIN','ROLE_MANAGER']}>
              <HKCleaningsRecon useRouteGuard={useBlocker} />
            </RoleRoute>
          }
        />
        <Route path="/check-in-out" element={<ActivityScheduleRoute />} />
        <Route path="/bookings-timeline" element={<BookingsTimeline />} />
        <Route path="/bookings-timeline/unit/:unitId" element={<TimelineUnitCalendar />} />
        <Route
          path="/bookings-ical"
          element={
            <RoleRoute roles={['ROLE_ADMIN','ROLE_MANAGER']}>
              <AirbnbCalTable />
            </RoleRoute>
          }
        />
          <Route path="/unit-transactions" element={<Owners2UnitTransactions />} />
          <Route path="/unit-transactions/new" element={<UnitTransactionNewFormRHF />} />
          <Route path="/unit-transactions/edit/:id" element={<EditUnitTransactionForm />} />
          <Route path="/o2-transactions" element={<O2Transactions />} />
          <Route path="/o2-transactions/new" element={<NewO2TransactionForm />} />
          <Route path="/o2-transactions/edit/:id" element={<EditO2TransactionForm />} />
          <Route path="/o2-results" element={<O2Results />} />
          <Route
            path="/portfolio-performance"
            element={
              <RoleRoute roles={['ROLE_ADMIN']}>
                <PortfolioPerformance />
              </RoleRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <Reports />
              </RoleRoute>
            }
          />
          <Route
            path="/accounting/import"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <AccountingRecords />
              </RoleRoute>
            }
          />
          <Route
            path="/airbnb-payouts-recon"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <AirbnbPayoutsRecon />
              </RoleRoute>
            }
          />
          <Route path="/occupancy-report" element={<Occupancy />} />
          <Route
            path="/unit-monthly-report"
            element={
              <RoleRoute roles={['ROLE_ADMIN','ROLE_MANAGER']}>
                <UnitMonthlyReport />
              </RoleRoute>
            }
          />
          <Route path="/manager-dashboard" element={<ManagerDashboard />} />
          <Route path="/report-comments" element={<ReportComments />} />
          <Route
            path="/report-comments/add"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <NewReportCommentForm />
              </RoleRoute>
            }
          />
          <Route path="/client-unit-notes/new" element={<NewClientUnitNote />} />
          <Route path="/unit-balance" element={<UnitBalance />} />
          <Route path="/unit-balance/:unitId" element={<UnitBalance />} />
          <Route path="/unit-balance-ledger/new" element={<NewUnitLedgerForm />} />
          <Route path="/unit-balance-ledger/edit/:id" element={<EditUnitLedgerForm />} />
          <Route path="/dev/icons" element={<IconGallery />} />
          <Route path="/unit-contract" element={<UnitContract />} />
          <Route path="/my-tasks" element={
            <RoleRoute roles={['ROLE_ADMIN']} fallback="/">
              <MyTasks />
            </RoleRoute>
          } />
          <Route path="/employees" element={<Employees />} />
          <Route path="/social-posts" element={<SocialPosts />} />
          <Route path="/social-calendar" element={<SocialCalendar />} />
          <Route
            path="/inventory/review"
            element={
              <RoleRoute roles={['ROLE_ADMIN', 'ROLE_MANAGER']}>
                <UnitInventoryPage />
              </RoleRoute>
            }
          />
        </Route>}

        {/* ===================== Public Routes (no auth) ===================== */}
        <Route path="/p/share/:token" element={<ShareLinkHandler />} />

        {/* ===================== Mobile Routes (no desktop Layout) ===================== */}
        {!mobileHost && <Route path="/m/login" element={<Login />} />}
        <Route
          path={MOBILE_FEATURES.dashboard.path}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.dashboard} redirectToEntry={mobileHost}>
                {(access) => (
                  <MobileV2Shell access={access}>
                    <MobileV2Home />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={mobilePath('/tasks')}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.dashboard} redirectToEntry={mobileHost}>
                {(access) => (
                  <MobileV2Shell access={access} disableScroll>
                    <MobileTasksPage />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={mobilePath('/payments')}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.dashboard} redirectToEntry={mobileHost}>
                {(access) => (
                  <MobileV2Shell access={access}>
                    <MobileV2Payments />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={mobilePath('/notifications')}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.dashboard} redirectToEntry={mobileHost}>
                {(access) => (
                  <MobileV2Shell access={access}>
                    <MobileV2Notifications />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={MOBILE_FEATURES.calendar.path}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.calendar}>
                {(access) => (
                  <MobileV2Shell access={access} disableScroll>
                    <MobileV2Calendar />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={MOBILE_FEATURES.cleanings.path}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.cleanings}>
                {(access) => (
                  <MobileV2Shell access={access}>
                    {access.isAdmin ? <AdminWorkAgenda /> : <MobileV2Cleanings access={access} />}
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        <Route
          path={MOBILE_FEATURES.units.path}
          element={
            <PrivateRoute>
              <MobileV2AccessGate feature={MOBILE_FEATURES.units} redirectToEntry>
                {(access) => (
                  <MobileV2Shell access={access}>
                    <MobileV2Units />
                  </MobileV2Shell>
                )}
              </MobileV2AccessGate>
            </PrivateRoute>
          }
        />
        {/* Mobile V2 is the only supported mobile application. Any pre-V2
            /m/* bookmark enters Mobile V2 and its current access gate. */}
        <Route
          path="/m/*"
          element={mobileHost ? <LegacyMobileRedirect /> : (
            <PrivateRoute>
              <MobileV2EntryRedirect />
            </PrivateRoute>
          )}
        />
        {/* =================== End Mobile Routes (no desktop Layout) =================== */}
        {/* Default route: redirect to login */}
        <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
    </>
  );
}

function DesktopRouter() {
  const [router, setRouter] = useState(null);
  useEffect(() => {
    const desktop = createBrowserRouter([{ path: '*', element: <AppRoutes mobileHost={false} /> }]);
    setRouter(desktop);
    return () => desktop.dispose();
  }, []);
  return router && <RouterProvider router={router} />;
}

export default function App() {
  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      {isMobileHost() ? <Router><AppRoutes mobileHost /></Router> : <DesktopRouter />}
    </LocalizationProvider>
  );
}

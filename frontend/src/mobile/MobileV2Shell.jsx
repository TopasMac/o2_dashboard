import { mobilePath, mobilePage } from '../mobile/mobileRoutes';
import * as React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded';
import EventNoteRoundedIcon from '@mui/icons-material/EventNoteRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import { getAccessibleMobileFeatures } from './mobileFeatures';

const NAV_ICONS = {
  calendar: CalendarMonthRoundedIcon,
  dashboard: null,
  cleanings: EventNoteRoundedIcon,
};

// Left to right: Calendario, Inicio (HausIn logo), Mi agenda.
const NAV_ORDER = ['calendar', 'dashboard', 'cleanings'];

function HausInLogo() {
  return (
    <Box
      component="img"
      src="/branding/hausin/hausin-mark.png"
      alt=""
      sx={{ width: 48, height: 48, bgcolor: '#fff', borderRadius: '50%', p: '5px', boxSizing: 'border-box', display: 'block' }}
    />
  );
}

export default function MobileV2Shell({ access, children, disableScroll = false }) {
  const navigate = useNavigate();
  const shellRef = React.useRef(null);
  const cleanerOnly = access.isCleaner && !access.isAdmin;
  const home = cleanerOnly ? '/cleanings' : '/';
  const showVersion = (cleanerOnly || access.isAdmin) && mobilePage(window.location.pathname)?.path === home;
  const navigation = getAccessibleMobileFeatures(access).sort(
    (a, b) => NAV_ORDER.indexOf(a.id) - NAV_ORDER.indexOf(b.id)
  );

  React.useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousRootOverflow = document.getElementById('root')?.style.overflow || '';
    const previousBodyOverscroll = document.body.style.overscrollBehavior;
    const previousHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const shell = shellRef.current;
    const root = document.getElementById('root');

    let focusFrame;
    const keepSearchVisible = () => {
      window.cancelAnimationFrame(focusFrame);
      focusFrame = window.requestAnimationFrame(() => {
        const input = document.activeElement;
        const main = input?.closest('.unit-selector')?.closest('main');
        if (!main) return;
        const field = input.getBoundingClientRect();
        const bounds = main.getBoundingClientRect();
        const top = Math.max(bounds.top, window.visualViewport?.offsetTop || 0) + 12;
        const bottom = bounds.bottom - 12;
        if (field.bottom > bottom) main.scrollTop += field.bottom - bottom;
        else if (field.top < top) main.scrollTop -= top - field.top;
      });
    };

    const syncViewportHeight = () => {
      const visibleHeight = window.visualViewport?.height || window.innerHeight;
      shell.style.setProperty('--mobile-v2-viewport-top', Math.round(window.visualViewport?.offsetTop || 0) + 'px');
      shell.style.setProperty('--mobile-v2-viewport-height', `${Math.round(visibleHeight)}px`);
      if (document.activeElement?.closest('.unit-selector')) keepSearchVisible();

    };

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    if (root) root.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.documentElement.style.overscrollBehavior = 'none';
    syncViewportHeight();

    document.addEventListener('focusin', syncViewportHeight);
    window.addEventListener('resize', syncViewportHeight);
    window.addEventListener('orientationchange', syncViewportHeight);
    window.visualViewport?.addEventListener('resize', syncViewportHeight);
    window.visualViewport?.addEventListener('scroll', syncViewportHeight);

    const resetFrame = window.requestAnimationFrame(syncViewportHeight);

    return () => {
      window.cancelAnimationFrame(resetFrame);
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('focusin', syncViewportHeight);
      window.removeEventListener('resize', syncViewportHeight);
      window.removeEventListener('orientationchange', syncViewportHeight);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
      window.visualViewport?.removeEventListener('scroll', syncViewportHeight);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      if (root) root.style.overflow = previousRootOverflow;
      document.body.style.overscrollBehavior = previousBodyOverscroll;
      document.documentElement.style.overscrollBehavior = previousHtmlOverscroll;
    };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    navigate(mobilePath('/login'), { replace: true });
  };

  return (
    <Box
      ref={shellRef}
      sx={{
        position: 'fixed',
        left: 0,
        top: 'var(--mobile-v2-viewport-top, 0px)',
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        height: 'var(--mobile-v2-viewport-height, 100dvh)',
        maxHeight: 'var(--mobile-v2-viewport-height, 100dvh)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        overscrollBehavior: 'none',
        touchAction: 'pan-y pinch-zoom',
        bgcolor: '#f4f7f6',
      }}
    >
      <Container
        component="main"
        maxWidth="sm"
        sx={{
          flex: 1,
          minHeight: 0,
          maxWidth: '100%',
          width: '100%',
          overflowY: disableScroll ? 'hidden' : 'auto',
          overflowX: 'hidden',
          overscrollBehaviorX: 'none',
          overscrollBehaviorY: 'contain',
          pl: 'max(16px, env(safe-area-inset-left))',
          pr: 'max(16px, env(safe-area-inset-right))',
          pt: disableScroll
            ? 'max(12px, env(safe-area-inset-top))'
            : 'max(20px, env(safe-area-inset-top))',
          pb: disableScroll ? 1.5 : 2.5,
        }}
      >
        {children}
      </Container>

      <AppBar
        component="footer"
        position="static"
        elevation={5}
        sx={{
          bgcolor: '#1E6F68',
          flexShrink: 0,
          pb: 'env(safe-area-inset-bottom)',
          pl: 'env(safe-area-inset-left)',
          pr: 'env(safe-area-inset-right)',
        }}
      >
        <Toolbar sx={{ minHeight: 60, px: 1.5, justifyContent: 'space-between',
          ...(cleanerOnly && { display: 'grid', gridTemplateColumns: '1fr auto 1fr' }),
        }}>
          <Box sx={{ width: 72, flexShrink: 0 }}>
            {process.env.NODE_ENV !== 'production' ? (
              <IconButton
                color="inherit"
                aria-label="Recargar aplicación"
                onClick={() => navigate(0)}
                sx={{ flexDirection: 'column', width: 68, minHeight: 48, p: 0.5, borderRadius: 2 }}
              >
                <RefreshRoundedIcon />
                <Typography component="span" sx={{ fontSize: 11, fontWeight: 600 }}>Recargar</Typography>
              </IconButton>
            ) : (
              <>
                <Typography noWrap sx={{ fontWeight: 800, fontSize: 14, lineHeight: 1.1 }}>
                  HausIn
                </Typography>
                {showVersion && process.env.REACT_APP_BUILD_VERSION && (
                  <Typography component="small" noWrap data-commit={process.env.REACT_APP_BUILD_COMMIT}
                    sx={{ display: 'block', fontSize: 11, lineHeight: '14px', letterSpacing: '0.1px', color: '#d2e8e5' }}>
                    v{process.env.REACT_APP_BUILD_VERSION}
                  </Typography>
                )}
              </>
            )}
          </Box>

          <Box
            component="nav"
            aria-label="Navegación móvil"
            sx={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', columnGap: 1 }}
          >
            {[
              { key: 'left', ids: ['calendar'], justify: 'flex-end' },
              { key: 'center', ids: cleanerOnly ? ['cleanings'] : ['dashboard'], justify: 'center' },
              { key: 'right', ids: cleanerOnly ? [] : ['cleanings'], justify: 'flex-start' },
            ].map((group) => (
              <Box key={group.key} sx={{ display: 'flex', alignItems: 'center', justifyContent: group.justify, gap: 1 }}>
                {navigation.filter((feature) => group.ids.includes(feature.id)).map((feature) => {
                  const label = access.isAdmin && feature.id === 'cleanings' ? 'Agenda' : feature.label;
                  const NavigationIcon = NAV_ICONS[feature.id];
                  const cleanerAgenda = cleanerOnly && feature.id === 'cleanings';
                  const isLogo = !NavigationIcon;
                  return (
                    <IconButton
                      key={feature.id}
                      component={NavLink}
                      to={feature.path}
                      aria-label={label}
                      title={label}
                      sx={cleanerAgenda ? { width: 48, height: 48, '& svg': { fontSize: 28 } } : isLogo ? { p: 0.25 } : undefined}
                      style={({ isActive }) => ({
                        color: cleanerAgenda ? '#1E6F68' : isActive ? '#ffffff' : 'rgba(255,255,255,.58)',
                        background: cleanerAgenda ? '#ffffff' : isActive && !isLogo ? 'rgba(255,255,255,.15)' : 'transparent',
                        opacity: isLogo && !isActive ? 0.8 : 1,
                      })}
                    >
                      {isLogo ? <HausInLogo /> : <NavigationIcon />}
                    </IconButton>
                  );
                })}
              </Box>
            ))}
          </Box>

          <IconButton sx={{ justifySelf: 'end' }} color="inherit" onClick={handleLogout} aria-label="Salir" title="Salir">
            <LogoutRoundedIcon />
          </IconButton>
        </Toolbar>
      </AppBar>
    </Box>
  );
}

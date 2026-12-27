import { isMobileHost } from '../mobile/mobileRoutes';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { usesHausInBrand } from './appBrandingModel';

const HAUSIN_ICON_ROOT = '/branding/hausin';

function setMetaContent(selector, content) {
  const element = document.querySelector(selector);
  if (element) element.setAttribute('content', content);
}

function replaceIcons(isHausIn) {
  document.querySelectorAll('link[rel*="icon"]').forEach((link) => link.remove());

  const environment = process.env.NODE_ENV === 'production' ? 'production' : 'development';
  let icons = [{ rel: 'icon', href: '/favicon.ico' }];
  if (isHausIn && isMobileHost()) {
    icons = [16, 32, 48, 96, 192, 512].map((size) => ({
      rel: 'icon',
      type: 'image/png',
      sizes: `${size}x${size}`,
      href: `${HAUSIN_ICON_ROOT}/icon-${size}x${size}.png`,
    }));
  } else if (isHausIn) {
    icons = [{
      rel: 'icon', type: 'image/svg+xml', sizes: 'any',
      href: `${HAUSIN_ICON_ROOT}/dashboard-${environment}.svg`,
    }];
  }

  const appleTouchIcon = {
    rel: 'apple-touch-icon',
    type: 'image/png',
    sizes: '180x180',
    href: isHausIn
      ? `${HAUSIN_ICON_ROOT}/app-icon-180x180-white.png`
      : '/apple-touch-icon.png',
  };

  [...icons, appleTouchIcon].forEach((attributes) => {
    const link = document.createElement('link');
    Object.entries(attributes).forEach(([name, value]) => link.setAttribute(name, value));
    link.setAttribute('data-runtime-brand-icon', 'true');
    document.head.appendChild(link);
  });
}

export default function AppBranding() {
  const location = useLocation();

  useEffect(() => {
    const isHausIn = usesHausInBrand(window.location.hostname, location.pathname);
    const title = 'HausIn Dashboard';
    const description = 'HausIn Dashboard';

    document.title = title;
    setMetaContent('meta[name="description"]', description);
    setMetaContent('meta[name="theme-color"]', isHausIn ? '#1E6F68' : '#000000');
    setMetaContent('meta[property="og:title"]', title);
    setMetaContent('meta[property="og:description"]', description);

    replaceIcons(isHausIn);

    const manifest = document.querySelector('link[rel="manifest"]');
    if (manifest) {
      const hausInManifest = isMobileHost() ? '/manifest-hausin.json' : '/manifest-hausin-dashboard.json';
      manifest.setAttribute('href', isHausIn ? hausInManifest : '/manifest.json');
    }
  }, [location.pathname]);

  return null;
}

import React, { createContext, useCallback, useContext, useState } from 'react';
import { useLocation } from 'react-router-dom';
import NotificationBell from './NotificationBell';

const NotificationHostContext = createContext(null);
export const useNotificationHost = () => useContext(NotificationHostContext);

// Owned by the persistent desktop Layout, never by a route's page/header.
export default function NotificationHost({ children }) {
  useLocation(); // Recheck the authenticated session when navigating.
  let token = ''; let roles = [];
  try {
    token = localStorage.getItem('token') || '';
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const claim = payload.roles || payload.authorities || payload.roles_claim || [];
    roles = Array.isArray(claim) ? claim : [claim];
  } catch {}
  const enabled = Boolean(token) && roles.includes('ROLE_ADMIN') && !roles.includes('ROLE_POWER_AUTOMATE');
  const [inlineHeaderTarget, setInlineHeaderTarget] = useState(null);
  const registerCardHeader = useCallback((element) => setInlineHeaderTarget(element), []);
  const [inlineTarget, setInlineTarget] = useState(null);
  const registerCard = useCallback((element) => setInlineTarget(element), []);
  const [targets, setTargets] = useState([]);
  const register = useCallback((element, oldElement) => {
    setTargets((previous) => [...previous.filter((target) => target.isConnected && target !== element && target !== oldElement), ...(element ? [element] : [])]);
  }, []);
  const target = targets[targets.length - 1] || null;
  return <NotificationHostContext.Provider value={{ enabled, register, registerCard, registerCardHeader }}>
    {children}
    {enabled && <NotificationBell key={token} toolbarTarget={target} inlineTarget={inlineTarget} inlineHeaderTarget={inlineHeaderTarget} persistent />}
  </NotificationHostContext.Provider>;
}

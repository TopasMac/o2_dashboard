// Deployment must explicitly enable both the admin UI and the server.
export const propertyDashboard = process.env.NODE_ENV === 'development'
  || (process.env.NODE_ENV === 'production' && process.env.REACT_APP_HAUSIN_PROPERTY_DASHBOARD === '1');

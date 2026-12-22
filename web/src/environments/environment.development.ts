// Empty apiUrl: requests go through the dev-server proxy (proxy.conf.json), so the
// refresh cookie stays same-origin and no CORS setup is needed locally.
export const environment = {
  production: false,
  apiUrl: '',
  version: '0.1.0-dev',
  demo: true,
};

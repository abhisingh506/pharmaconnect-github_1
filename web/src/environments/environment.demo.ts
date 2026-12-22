// Demo server: the web app and the API share one domain (Caddy routes /api, /hubs and /blobs to the API),
// so the HttpOnly refresh cookie stays same-origin and no CORS is involved.
export const environment = {
  production: true,
  apiUrl: '',
  version: '0.1.0-demo',
  demo: true,
};

// Public settings. Safe to commit: the Worker checks every key; nothing secret lives here.
// API: the travel-api Worker's workers.dev address (set once Cloudflare is set up).
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
export const API = LOCAL ? 'http://localhost:8787' : 'https://travel-api.WORKERS_SUBDOMAIN.workers.dev';

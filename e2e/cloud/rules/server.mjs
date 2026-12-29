// The built app and its made-up answers, on this computer only: no API and no real data. One server for each state the
// pages are seen in, because the app keeps what it read. (`loading` is held back in the page: `browser.mjs`.)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { answerer, guid, NOW } from './answers.mjs';

/** The three amounts of data, then the two answers that are none: held back, and refused. */
export const STATES = ['nothing', 'normal', 'much', 'loading', 'failed'];
/** A normal day of a person who may only read: the buttons of a page are then others, or none. */
export const READER = 'reader';

const TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};
const FAILURE = JSON.stringify({ title: 'Server.Error', status: 500, detail: 'تعذّر تحميل البيانات. حاول مرة أخرى.' });

/** A signed-in person with these permissions. The app reads `permissions` and `roles` from the token (`permissions/jwt.ts`). */
function session(permissions) {
  const until = Date.parse(NOW) + 8 * 3_600_000;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const claims = { sub: guid('employee', 0), email: 'name@example.org', name: 'محمود عبد الله', roles: permissions.some((p) => /\.Manage$/.test(p)) ? ['Admin'] : [], permissions, exp: Math.floor(until / 1000) };
  const at = new Date(until).toISOString();
  return JSON.stringify({ accessToken: `${part({ alg: 'none' })}.${part(claims)}.x`, accessTokenExpiresAt: at, sessionExpiresAt: at, mustChangePassword: false });
}

/** Every permission string of the app's own catalog (`core/permissions/permissions.ts`). */
export const everyPermission = (catalog) => {
  const out = [];
  const walk = (v) => (typeof v === 'string' ? out.push(v) : v && typeof v === 'object' && Object.values(v).forEach(walk));
  Object.values(catalog).forEach(walk);
  return [...new Set(out)];
};

/** What is left of them for a person who may only read. */
export const readerOf = (permissions) => permissions.filter((p) => /\.View\w*$/.test(p));

/** `{ url, unknown, close }`: `unknown` collects the reads that had no shape. `signedIn` false answers the sign-in page. */
export async function serve({ root, shapes, state, permissions, signedIn = true }) {
  if (!existsSync(join(root, 'index.html'))) throw new Error(`no build in ${root}: run npm run build first`);
  const answer = answerer(structuredClone(shapes), ['nothing', 'much'].includes(state) ? state : 'normal');
  const token = session(permissions);
  const unknown = new Set();
  const files = new Map();
  // The same address gets the same answer, and many pages ask for the same ones.
  const said = new Map();
  const told = (method, url) => {
    const key = `${method} ${url.pathname}${url.search}`;
    if (!said.has(key)) {
      const { body, total, known } = answer(method, url);
      said.set(key, { text: body === null ? null : JSON.stringify(body), total, known });
    }
    return said.get(key);
  };
  const file = (path) => {
    const at = join(root, path);
    return at.startsWith(root) && existsSync(at) && !statSync(at).isDirectory() ? at : join(root, 'index.html');
  };
  const api = (req, res, url) => {
    const say = (code, body, headers = {}) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(body);
    if (url.pathname === '/api/auth/refresh') return signedIn ? say(200, token) : say(401, '{}');
    if (state === 'failed') return say(500, FAILURE);
    const { text, total, known } = told(req.method, url);
    if (!known && req.method === 'GET') unknown.add(url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '*'));
    return text === null ? say(204) : say(200, text, { 'x-total-count': String(total) });
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return api(req, res, url);
    const at = file(decodeURIComponent(url.pathname));
    if (!files.has(at)) files.set(at, readFileSync(at));
    const fresh = extname(at) === '.html';
    return res.writeHead(200, { 'content-type': TYPES[extname(at)] ?? 'application/octet-stream', 'cache-control': fresh ? 'no-store' : 'max-age=3600' }).end(files.get(at));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    unknown,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

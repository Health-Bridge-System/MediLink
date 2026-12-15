// EMR server: receives HL7 v2.5.1 over MLLP (TCP) and serves a web console.
//   MLLP  :2575  ADT^A04/A08, SIU^S12, ORM^O01, ORU^R01 in -> ACK out
//                QRY^A19 -> ADR^A19, QRY^R02 -> ORF^R04, SQM^S25 -> SQR^S25
//   HTTP  :8090  web console and JSON API for the EMR's records
//
// Security (all set by environment variables, see README):
//   MLLP_TLS_CERT / MLLP_TLS_KEY  serve MLLP over TLS instead of plain TCP
//   MLLP_TLS_CA                   also require a client certificate signed by this CA (mutual TLS)
//   EMR_CONSOLE_USER / _PASSWORD  HTTP Basic sign-in for the console and API (/api/health stays open)
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Emr, EmrStore } from './emr.js';
import { frame, mllpReader } from './hl7.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MLLP_PORT = Number(process.env.MLLP_PORT ?? 2575);
const HTTP_PORT = Number(process.env.HTTP_PORT ?? 8090);
const DATA_FILE = process.env.DATA_FILE ?? path.join(here, 'data', 'emr.json');

const emr = new Emr(new EmrStore(DATA_FILE));
const read = (file) => (file ? fs.readFileSync(file) : undefined);

export function tlsOptionsFromEnv(env = process.env) {
  if (!env.MLLP_TLS_CERT || !env.MLLP_TLS_KEY) return null;
  const ca = read(env.MLLP_TLS_CA);
  return { cert: read(env.MLLP_TLS_CERT), key: read(env.MLLP_TLS_KEY), ca, requestCert: Boolean(ca), rejectUnauthorized: Boolean(ca), minVersion: 'TLSv1.2' };
}

// tlsOptions: null for plain TCP, or node:tls server options.
export function startMllp(port = MLLP_PORT, target = emr, tlsOptions = tlsOptionsFromEnv()) {
  const onSocket = (socket) => {
    const peer = `${socket.remoteAddress}:${socket.remotePort}`;
    socket.on(
      'data',
      mllpReader((raw) => socket.write(frame(target.handle(raw, peer)))),
    );
    socket.on('error', () => socket.destroy());
  };
  const server = tlsOptions ? tls.createServer(tlsOptions, onSocket) : net.createServer(onSocket);
  server.on('tlsClientError', () => {});
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

const page = fs.readFileSync(path.join(here, 'console.html'), 'utf8');

const same = (a, b) => {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

export function isAuthorized(header = '', user = process.env.EMR_CONSOLE_USER, password = process.env.EMR_CONSOLE_PASSWORD) {
  if (!user || !password) return false; // no credentials configured: the console stays closed
  const [scheme, value = ''] = header.split(' ');
  if (scheme !== 'Basic') return false;
  const decoded = Buffer.from(value, 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 1) return false;
  const userOk = same(decoded.slice(0, i), user); // compare both, so timing does not reveal which was wrong
  const passwordOk = same(decoded.slice(i + 1), password);
  return userOk && passwordOk;
}

function startHttp(port = HTTP_PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const json = (body, status = 200, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/api/health') return json({ status: 'ok', mllpPort: MLLP_PORT, tls: Boolean(tlsOptionsFromEnv()) });
    if (!isAuthorized(req.headers.authorization)) {
      return json({ message: 'Sign in to the EMR console' }, 401, { 'WWW-Authenticate': 'Basic realm="MediLink EMR", charset="UTF-8"' });
    }
    if (url.pathname === '/api/records') {
      const { patients, appointments, orders, results } = emr.data;
      return json({
        patients: Object.values(patients),
        appointments: Object.values(appointments),
        orders: Object.values(orders),
        results: Object.values(results),
      });
    }
    if (url.pathname === '/api/messages') return json(emr.data.messages.slice(0, Number(url.searchParams.get('limit') ?? 100)));
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    json({ message: 'Not found' }, 404);
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await startMllp();
  await startHttp();
  if (!process.env.EMR_CONSOLE_USER || !process.env.EMR_CONSOLE_PASSWORD) console.warn('EMR_CONSOLE_USER/EMR_CONSOLE_PASSWORD not set: the console is locked.');
  console.log(`EMR HL7 listener (MLLP${tlsOptionsFromEnv() ? ' over TLS' : ''}) on port ${MLLP_PORT}; web console on http://localhost:${HTTP_PORT}`);
}

// EMR server: receives HL7 v2.5.1 over MLLP (TCP) and serves a web console.
//   MLLP  :2575  ADT^A04/A08, SIU^S12, ORM^O01, ORU^R01 in -> ACK out
//                QRY^A19 -> ADR^A19, QRY^R02 -> ORF^R04, SQM^S25 -> SQR^S25
//   HTTP  :8090  web console and JSON API for the EMR's records
import http from 'node:http';
import net from 'node:net';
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

export function startMllp(port = MLLP_PORT, target = emr) {
  const server = net.createServer((socket) => {
    const peer = `${socket.remoteAddress}:${socket.remotePort}`;
    socket.on(
      'data',
      mllpReader((raw) => socket.write(frame(target.handle(raw, peer)))),
    );
    socket.on('error', () => socket.destroy());
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

const page = fs.readFileSync(path.join(here, 'console.html'), 'utf8');

function startHttp(port = HTTP_PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const json = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/api/health') return json({ status: 'ok', mllpPort: MLLP_PORT });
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
  console.log(`EMR HL7 listener (MLLP) on port ${MLLP_PORT}; web console on http://localhost:${HTTP_PORT}`);
}

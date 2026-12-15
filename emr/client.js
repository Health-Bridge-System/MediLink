// Command-line HL7 client for the EMR: sends a query over MLLP and prints the reply.
//
//   node client.js demographics <MRN>   QRY^A19 -> ADR^A19 (patient record)
//   node client.js results <MRN>        QRY^R02 -> ORF^R04 (lab and imaging results)
//   node client.js appointments <MRN>   SQM^S25 -> SQR^S25 (appointments)
//   node client.js send <file.hl7>      send any HL7 message from a file
//
// EMR_HOST and EMR_PORT choose the server (default localhost:2575).
// With TLS: EMR_TLS_CA (server CA) and, for mutual TLS, EMR_TLS_CERT / EMR_TLS_KEY.
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import { controlId, frame, mllpReader, timestamp } from './hl7.js';

const HOST = process.env.EMR_HOST ?? 'localhost';
const PORT = Number(process.env.EMR_PORT ?? 2575);

const readEnv = (name) => (process.env[name] ? fs.readFileSync(process.env[name]) : undefined);
const ENV_TLS = process.env.EMR_TLS_CA ? { ca: readEnv('EMR_TLS_CA'), cert: readEnv('EMR_TLS_CERT'), key: readEnv('EMR_TLS_KEY') } : null;

// tlsOptions: null for plain TCP, or { ca, cert, key, servername } for TLS.
export function sendMllp(message, { host = HOST, port = PORT, timeoutMs = 5000, tlsOptions = ENV_TLS } = {}) {
  return new Promise((resolve, reject) => {
    const socket = tlsOptions
      ? tls.connect({ host, port, servername: tlsOptions.servername ?? host, minVersion: 'TLSv1.2', ...tlsOptions })
      : net.connect(port, host);
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('No reply from the EMR')));
    socket.on(tlsOptions ? 'secureConnect' : 'connect', () => socket.write(frame(message)));
    let done = false;
    socket.on('data', mllpReader((reply) => ((done = true), socket.end(), resolve(reply))));
    socket.on('error', reject);
    // The EMR closed the connection without replying (e.g. plain TCP to a TLS port).
    socket.on('close', () => done || reject(new Error('The EMR closed the connection without a reply')));
  });
}

const QUERIES = {
  demographics: { type: 'QRY^A19^QRY_A19', what: 'DEM' },
  results: { type: 'QRY^R02^QRY_R02', what: 'RES' },
  appointments: { type: 'SQM^S25^SQM_S25', what: 'APN' },
};

export function buildQuery(kind, mrn) {
  const q = QUERIES[kind];
  const id = controlId('CLI');
  return [
    `MSH|^~\\&|EMR_CLIENT|CLINIC|EMR_SIM|HOSPITAL|${timestamp()}||${q.type}|${id}|P|2.5.1`,
    `QRD|${timestamp()}|R|I|${id}|||10^RD|${mrn}^^^MEDILINK^MR|${q.what}|||T`,
  ].join('\r');
}

if (process.argv[1]?.endsWith('client.js')) {
  const [kind, arg] = process.argv.slice(2);
  let message;
  if (kind === 'send' && arg) message = fs.readFileSync(arg, 'utf8').trim();
  else if (QUERIES[kind] && arg) message = buildQuery(kind, arg);
  else {
    console.log('usage: node client.js demographics|results|appointments <MRN>  |  node client.js send <file.hl7>');
    process.exit(1);
  }
  console.log('--> sent\n' + message.replace(/\r/g, '\n'));
  try {
    const reply = await sendMllp(message);
    console.log('\n<-- reply\n' + reply.replace(/\r/g, '\n'));
  } catch (error) {
    console.error(`Could not reach the EMR at ${HOST}:${PORT}: ${error.message}`);
    process.exit(1);
  }
}

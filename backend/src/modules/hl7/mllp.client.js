// MLLP (Minimal Lower Layer Protocol): the standard way to carry HL7 v2 over TCP.
// Each message is framed as <VT> message <FS><CR>; the receiver answers on the same socket.
import net from 'node:net';
import tls from 'node:tls';

const START = 0x0b;
const END = Buffer.from([0x1c, 0x0d]);

// tlsOptions: null for plain TCP, or { ca, cert, key } for MLLP over TLS (mutual TLS when cert/key are given).
export function sendMllp(message, { host, port, timeoutMs = 5000, tlsOptions = null }) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const socket = tlsOptions
      ? tls.connect({ host, port, servername: host, minVersion: 'TLSv1.2', ...tlsOptions })
      : net.connect(port, host);
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`No HL7 reply from ${host}:${port}`)));
    socket.on(tlsOptions ? 'secureConnect' : 'connect', () => socket.write(Buffer.concat([Buffer.from([START]), Buffer.from(message, 'utf8'), END])));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const start = buffer.indexOf(START);
      const end = buffer.indexOf(END, start + 1);
      if (start !== -1 && end !== -1) {
        socket.end();
        resolve(buffer.subarray(start + 1, end).toString('utf8'));
      }
    });
    // A connection closed without a reply (e.g. a TLS mismatch) is a failure, never a hang.
    // After a successful reply, this later reject is ignored by the settled promise.
    socket.on('close', () => reject(new Error(`EMR at ${host}:${port} closed the connection without an HL7 reply`)));
    socket.on('error', (error) =>
      reject(error.code === 'ECONNREFUSED' ? new Error(`EMR not reachable at ${host}:${port}`) : error),
    );
  });
}

// Splits a raw HL7 message into { MSH: [fields], ... } helpers.
export function parseHl7(raw) {
  const segments = raw.split(/\r\n|\r|\n/).filter(Boolean).map((line) => {
    const parts = line.split('|');
    return parts[0] === 'MSH' ? ['MSH', '|', ...parts.slice(1)] : parts;
  });
  const unescape = (v = '') => v.replace(/\\F\\/g, '|').replace(/\\S\\/g, '^').replace(/\\R\\/g, '~').replace(/\\T\\/g, '&').replace(/\\E\\/g, '\\');
  const comp = (seg, f, c = 1) => unescape((seg?.[f] ?? '').split('~')[0].split('^')[c - 1] ?? '');
  return {
    segments,
    get: (name) => segments.find((s) => s[0] === name),
    all: (name) => segments.filter((s) => s[0] === name),
    comp,
    unescape,
  };
}

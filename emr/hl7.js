// Minimal HL7 v2 toolkit for the EMR server: MLLP framing, parsing and message building.
// HL7 v2 text: segments separated by \r, fields by |, components by ^, repetitions by ~.

export const MLLP_START = 0x0b;
export const MLLP_END = Buffer.from([0x1c, 0x0d]);

export function frame(message) {
  return Buffer.concat([Buffer.from([MLLP_START]), Buffer.from(message, 'utf8'), MLLP_END]);
}

// Collects bytes from a TCP stream and calls onMessage for each complete MLLP frame.
export function mllpReader(onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const start = buffer.indexOf(MLLP_START);
      if (start === -1) {
        buffer = Buffer.alloc(0);
        return;
      }
      const end = buffer.indexOf(MLLP_END, start);
      if (end === -1) {
        buffer = buffer.subarray(start);
        return;
      }
      onMessage(buffer.subarray(start + 1, end).toString('utf8'));
      buffer = buffer.subarray(end + MLLP_END.length);
    }
  };
}

export function unescape(value = '') {
  return value
    .replace(/\\F\\/g, '|')
    .replace(/\\S\\/g, '^')
    .replace(/\\R\\/g, '~')
    .replace(/\\T\\/g, '&')
    .replace(/\\E\\/g, '\\');
}

export function escape(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\\/g, '\\E\\')
    .replace(/\|/g, '\\F\\')
    .replace(/\^/g, '\\S\\')
    .replace(/~/g, '\\R\\')
    .replace(/&/g, '\\T\\');
}

// Returns { segments: [{ name, fields }], get(name), all(name) }.
// fields[n] is HL7 field n (for MSH, fields[1] is the field separator, as in the standard).
export function parse(raw) {
  const segments = raw
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const parts = line.split('|');
      const name = parts[0];
      const fields = name === 'MSH' ? [name, '|', ...parts.slice(1)] : parts;
      return { name, fields };
    });
  if (!segments.length || segments[0].name !== 'MSH') throw new Error('Message does not start with an MSH segment');
  return {
    segments,
    get: (name) => segments.find((s) => s.name === name),
    all: (name) => segments.filter((s) => s.name === name),
  };
}

// Field value helpers: component n (1-based) of field f, unescaped.
export function field(segment, f) {
  return segment?.fields[f] ?? '';
}
export function comp(segment, f, c = 1, rep = 0) {
  const value = field(segment, f).split('~')[rep] ?? '';
  return unescape(value.split('^')[c - 1] ?? '');
}

const pad = (n) => String(n).padStart(2, '0');
export function timestamp(date = new Date()) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function parseTimestamp(ts = '') {
  const m = ts.match(/^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).toISOString();
}

let counter = 0;
export function controlId(prefix = 'EMR') {
  counter = (counter + 1) % 10000;
  return `${prefix}${Date.now().toString(36).toUpperCase()}${String(counter).padStart(4, '0')}`;
}

export function msh({ type, id, sendingApp = 'EMR_SIM', sendingFacility = 'HOSPITAL', receivingApp = 'MEDILINK', receivingFacility = 'LAB_IMAGING' }) {
  return `MSH|^~\\&|${sendingApp}|${sendingFacility}|${receivingApp}|${receivingFacility}|${timestamp()}||${type}|${id}|P|2.5.1`;
}

// ACK for an incoming message. ackCode: AA accepted, AE error, AR rejected.
export function ack(incoming, ackCode, text = '') {
  const header = incoming?.get('MSH');
  const replyTo = { receivingApp: field(header, 3) || 'UNKNOWN', receivingFacility: field(header, 4) || '' };
  const trigger = comp(header, 9, 2);
  return [msh({ type: `ACK^${trigger}^ACK`, id: controlId('ACK'), ...replyTo }), `MSA|${ackCode}|${field(header, 10)}|${escape(text)}`].join('\r');
}

// The EMR's record store and HL7 message handling.
// Incoming messages update the record; queries are answered from it.
import fs from 'node:fs';
import path from 'node:path';
import * as hl7 from './hl7.js';

const EMPTY = () => ({ patients: {}, appointments: {}, orders: {}, results: {}, messages: [] });
const MAX_LOG = 500;

export class EmrStore {
  constructor(file) {
    this.file = file;
    try {
      this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch {
      this.data = EMPTY();
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }

  log(entry) {
    this.data.messages.unshift({ at: new Date().toISOString(), ...entry });
    this.data.messages.length = Math.min(this.data.messages.length, MAX_LOG);
  }
}

// Reads the patient from a PID segment. The MediLink medical record number (MR) is the key.
function readPatient(pid) {
  const ids = hl7.field(pid, 3).split('~').map((rep) => rep.split('^'));
  const mrn = ids.find((p) => p[4] === 'MR')?.[0] || ids[0]?.[0];
  const nationalId = ids.find((p) => p[4] === 'NI')?.[0] || '';
  if (!mrn) throw new Error('PID-3 has no patient identifier');
  return {
    mrn,
    nationalId: hl7.unescape(nationalId),
    familyName: hl7.comp(pid, 5, 1),
    givenName: hl7.comp(pid, 5, 2),
    birthDate: hl7.field(pid, 7).replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3') || null,
    sex: hl7.field(pid, 8),
    address: hl7.comp(pid, 11, 1),
    phone: hl7.comp(pid, 13, 1),
  };
}

const SUPPORTED_VERSIONS = ['2.3', '2.3.1', '2.4', '2.5', '2.5.1'];

export class Emr {
  constructor(store) {
    this.store = store;
  }

  get data() {
    return this.store.data;
  }

  // Entry point: one raw HL7 message in, one raw HL7 reply out.
  handle(raw, peer = 'unknown') {
    let message;
    try {
      message = hl7.parse(raw);
    } catch (error) {
      const reply = [hl7.msh({ type: 'ACK', id: hl7.controlId('ACK'), receivingApp: 'UNKNOWN', receivingFacility: '' }), `MSA|AR||${hl7.escape(error.message)}`].join('\r');
      this.store.log({ direction: 'IN', peer, type: 'INVALID', controlId: '', status: 'AR', error: error.message, raw, reply });
      this.store.save();
      return reply;
    }

    const header = message.get('MSH');
    const type = `${hl7.comp(header, 9, 1)}^${hl7.comp(header, 9, 2)}`;
    const controlId = hl7.field(header, 10);
    const version = hl7.comp(header, 12, 1);
    let reply;
    let status = 'AA';
    let error = '';

    try {
      if (!controlId) throw new Rejected('MSH-10 (message control ID) is required');
      if (!SUPPORTED_VERSIONS.includes(version)) throw new Rejected(`HL7 version ${version || '(none)'} is not supported`);
      reply = this.dispatch(type, message);
    } catch (err) {
      status = err instanceof Rejected ? 'AR' : 'AE';
      error = err.message;
      reply = hl7.ack(message, status, err.message);
    }

    this.store.log({ direction: 'IN', peer, type, controlId, status, error, raw, reply });
    this.store.save();
    return reply;
  }

  dispatch(type, message) {
    switch (type) {
      case 'ADT^A04':
      case 'ADT^A08':
      case 'ADT^A01':
        this.upsertPatient(message);
        return hl7.ack(message, 'AA', 'Patient record stored');
      case 'SIU^S12':
      case 'SIU^S14':
      case 'SIU^S15':
        this.storeAppointment(message, type);
        return hl7.ack(message, 'AA', 'Appointment stored');
      case 'ORM^O01':
        this.storeOrders(message);
        return hl7.ack(message, 'AA', 'Order received');
      case 'ORU^R01':
        this.storeResults(message);
        return hl7.ack(message, 'AA', 'Results filed');
      case 'QRY^A19':
        return this.queryDemographics(message);
      case 'QRY^R02':
        return this.queryResults(message);
      case 'SQM^S25':
        return this.queryAppointments(message);
      default:
        throw new Rejected(`Message type ${type} is not supported by this EMR`);
    }
  }

  requirePid(message) {
    const pid = message.get('PID');
    if (!pid) throw new Error('PID segment is required');
    return pid;
  }

  upsertPatient(message) {
    const patient = readPatient(this.requirePid(message));
    const existing = this.data.patients[patient.mrn];
    this.data.patients[patient.mrn] = { ...existing, ...patient, updatedAt: new Date().toISOString(), createdAt: existing?.createdAt ?? new Date().toISOString() };
    return patient.mrn;
  }

  storeAppointment(message, type) {
    const mrn = this.upsertPatient(message);
    const sch = message.get('SCH');
    if (!sch) throw new Error('SCH segment is required');
    const ais = message.get('AIS');
    const id = hl7.comp(sch, 1, 1);
    this.data.appointments[id] = {
      id,
      mrn,
      start: hl7.parseTimestamp(hl7.comp(sch, 11, 4)),
      service: hl7.comp(ais, 3, 2) || null,
      notes: hl7.comp(sch, 7, 1),
      status: type === 'SIU^S15' ? 'CANCELLED' : 'BOOKED',
      receivedAt: new Date().toISOString(),
    };
  }

  storeOrders(message) {
    const mrn = this.upsertPatient(message);
    const orcs = message.all('ORC');
    const obrs = message.all('OBR');
    if (!obrs.length) throw new Error('At least one OBR segment is required');
    obrs.forEach((obr, i) => {
      const orc = orcs[i];
      const placer = hl7.comp(obr, 2, 1);
      this.data.orders[placer] = {
        placer,
        mrn,
        control: hl7.comp(orc, 1, 1) || 'NW',
        code: hl7.comp(obr, 4, 1),
        service: hl7.comp(obr, 4, 2),
        priority: hl7.comp(orc, 7, 6) === 'S' ? 'STAT' : 'ROUTINE',
        orderedBy: hl7.comp(orc, 12, 2),
        orderedAt: hl7.parseTimestamp(hl7.field(obr, 7)),
        status: this.data.results[placer] ? 'RESULTED' : 'ORDERED',
      };
    });
  }

  storeResults(message) {
    const mrn = this.upsertPatient(message);
    const obr = message.get('OBR');
    if (!obr) throw new Error('OBR segment is required');
    const placer = hl7.comp(obr, 2, 1);
    this.data.results[placer] = {
      placer,
      mrn,
      code: hl7.comp(obr, 4, 1),
      service: hl7.comp(obr, 4, 2),
      status: hl7.field(obr, 25) || 'F',
      observations: message.all('OBX').map((obx) => ({
        type: hl7.field(obx, 2),
        name: hl7.comp(obx, 3, 1),
        value: hl7.unescape(hl7.field(obx, 5)),
        unit: hl7.comp(obx, 6, 1),
        range: hl7.unescape(hl7.field(obx, 7)),
        flag: hl7.field(obx, 8),
      })),
      receivedAt: new Date().toISOString(),
    };
    if (this.data.orders[placer]) this.data.orders[placer].status = 'RESULTED';
  }

  // Queries use the QRD segment; QRD-8 (who subject filter) holds the patient's MRN.
  queryPatient(message) {
    const qrd = message.get('QRD');
    if (!qrd) throw new Error('QRD segment is required');
    const mrn = hl7.comp(qrd, 8, 1);
    return { qrd, mrn, patient: this.data.patients[mrn] };
  }

  queryReply(message, type, body) {
    const header = message.get('MSH');
    const { qrd, patient } = this.queryPatient(message);
    const found = Boolean(patient);
    return [
      hl7.msh({ type, id: hl7.controlId('QRY'), receivingApp: hl7.field(header, 3), receivingFacility: hl7.field(header, 4) }),
      `MSA|AA|${hl7.field(header, 10)}|${found ? 'Record found' : 'No record for this patient'}`,
      `QAK|${hl7.field(qrd, 4)}|${found ? 'OK' : 'NF'}`,
      qrd.fields.join('|'),
      ...(found ? body(patient) : []),
    ].join('\r');
  }

  pid(p) {
    return `PID|1||${hl7.escape(p.mrn)}^^^MEDILINK^MR~${hl7.escape(p.nationalId)}^^^EG^NI||${hl7.escape(p.familyName)}^${hl7.escape(p.givenName)}||${(p.birthDate ?? '').replace(/-/g, '')}|${p.sex}|||${hl7.escape(p.address)}||${hl7.escape(p.phone)}`;
  }

  queryDemographics(message) {
    return this.queryReply(message, 'ADR^A19^ADR_A19', (p) => [this.pid(p), 'PV1|1|O']);
  }

  queryResults(message) {
    return this.queryReply(message, 'ORF^R04^ORF_R04', (p) => {
      const lines = [this.pid(p)];
      Object.values(this.data.results)
        .filter((r) => r.mrn === p.mrn)
        .forEach((r, i) => {
          lines.push(`OBR|${i + 1}|${hl7.escape(r.placer)}||${hl7.escape(r.code)}^${hl7.escape(r.service)}^MEDILINK|||||||||||||||||||||${r.status}`);
          r.observations.forEach((o, j) =>
            lines.push(`OBX|${j + 1}|${o.type}|${hl7.escape(o.name)}||${hl7.escape(o.value)}|${hl7.escape(o.unit)}|${hl7.escape(o.range)}|${o.flag}|||F`),
          );
        });
      return lines;
    });
  }

  queryAppointments(message) {
    return this.queryReply(message, 'SQR^S25^SQR_S25', (p) => {
      const lines = [this.pid(p)];
      Object.values(this.data.appointments)
        .filter((a) => a.mrn === p.mrn)
        .sort((a, b) => String(a.start).localeCompare(String(b.start)))
        .forEach((a) => {
          const start = a.start ? hl7.timestamp(new Date(a.start)) : '';
          lines.push(`SCH|${hl7.escape(a.id)}||||||${hl7.escape(a.notes)}|||||^^^${start}||||||||||||||${a.status === 'CANCELLED' ? 'Cancelled' : 'Booked'}`);
          lines.push(`AIS|1||${hl7.escape(a.service ?? '')}|${start}`);
        });
      return lines;
    });
  }
}

class Rejected extends Error {}

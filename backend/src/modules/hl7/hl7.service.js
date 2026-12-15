import { BadRequestException, NotFoundException, ServiceUnavailableException } from '../../common/exceptions/http.exception.js';
import * as builder from './hl7.builder.js';
import { parseHl7, sendMllp } from './mllp.client.js';

// Sends HL7 v2.5.1 messages to the hospital EMR over MLLP and logs every message
// and reply in hl7_message. With HL7_TRANSPORT=local, messages are acknowledged
// locally instead (for working without the EMR container).
export class Hl7Service {
  constructor({ prisma, transport = 'mllp', emrHost = 'localhost', emrPort = 2575, tlsOptions = null }) {
    this.prisma = prisma;
    this.transport = transport;
    this.emr = { host: emrHost, port: emrPort, tlsOptions };
  }

  async exchange(rawMessage, controlId) {
    if (this.transport === 'local') {
      return builder.buildAck({ originalControlId: controlId, controlId: builder.newControlId(), at: new Date(), text: 'Acknowledged locally (HL7_TRANSPORT=local)' });
    }
    return sendMllp(rawMessage, this.emr);
  }

  async logReply(reply, { orderId, patientId }) {
    const hl7 = parseHl7(reply);
    const msh = hl7.get('MSH');
    const msa = hl7.get('MSA');
    const ackCode = ['AA', 'AE', 'AR'].includes(msa?.[1]) ? msa[1] : null;
    await this.prisma.hl7Message.create({
      data: {
        messageType: hl7.comp(msh, 9, 1) === 'ACK' ? 'ACK' : `${hl7.comp(msh, 9, 1)}^${hl7.comp(msh, 9, 2)}`.slice(0, 20),
        direction: 'INBOUND',
        status: 'ACKED',
        controlId: (msh?.[10] || builder.newControlId()).slice(0, 50),
        rawMessage: reply,
        ackCode,
        orderId,
        patientId,
        sentAt: new Date(),
      },
    });
    return { hl7, ackCode, text: msa?.[3] ? hl7.unescape(msa[3]) : '' };
  }

  // Sends one message, records the EMR's reply, and marks the message ACKED or FAILED.
  async deliver(message) {
    try {
      const reply = await this.exchange(message.rawMessage, message.controlId);
      const { ackCode, text } = await this.logReply(reply, message);
      const accepted = ackCode === 'AA';
      return this.prisma.hl7Message.update({
        where: { id: message.id },
        data: { status: accepted ? 'ACKED' : 'FAILED', ackCode, sentAt: new Date(), error: accepted ? null : (text || `EMR answered ${ackCode ?? 'without an MSA segment'}`).slice(0, 255) },
      });
    } catch (err) {
      return this.prisma.hl7Message.update({ where: { id: message.id }, data: { status: 'FAILED', error: err.message.slice(0, 255) } });
    }
  }

  async send({ messageType, rawMessage, controlId, orderId = null, patientId = null }) {
    const message = await this.prisma.hl7Message.create({
      data: { messageType, direction: 'OUTBOUND', status: 'QUEUED', controlId, rawMessage, orderId, patientId },
    });
    return this.deliver(message);
  }

  // Sends a failed outbound message again (same control ID, so the EMR can detect duplicates).
  async resend(id) {
    const message = await this.findOne(id);
    if (message.direction !== 'OUTBOUND' || message.status !== 'FAILED') {
      throw new BadRequestException('Only failed outbound messages can be resent.');
    }
    return this.deliver(message);
  }

  async resendFailed() {
    const failed = await this.prisma.hl7Message.findMany({ where: { direction: 'OUTBOUND', status: 'FAILED' }, orderBy: { id: 'asc' }, take: 200 });
    const results = [];
    for (const message of failed) results.push(await this.deliver(message));
    return { attempted: failed.length, acked: results.filter((m) => m.status === 'ACKED').length };
  }

  // Re-sends every clinical message (ADT, SIU, ORM, ORU) in order, e.g. to fill a new or reset EMR.
  async replayAll() {
    const messages = await this.prisma.hl7Message.findMany({
      where: { direction: 'OUTBOUND', messageType: { in: ['ADT^A04', 'SIU^S12', 'ORM^O01', 'ORU^R01'] } },
      orderBy: { id: 'asc' },
    });
    let acked = 0;
    for (const message of messages) if ((await this.deliver(message)).status === 'ACKED') acked++;
    return { attempted: messages.length, acked };
  }

  // Asks the EMR for its copy of a patient's record: QRY^A19 (demographics),
  // QRY^R02 (results) and SQM^S25 (appointments). Every query and reply is logged.
  async queryEmr(patientId) {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { id: true, fullName: true } });
    if (!patient) throw new NotFoundException('Patient not found');
    const out = { patient, demographics: null, results: [], appointments: [], messages: [] };
    for (const kind of ['demographics', 'results', 'appointments']) {
      const controlId = builder.newControlId();
      const rawMessage = builder.buildQuery({ kind, patientId, controlId, at: new Date() });
      const message = await this.prisma.hl7Message.create({
        data: { messageType: builder.QUERY_TYPES[kind].type, direction: 'OUTBOUND', status: 'QUEUED', controlId, rawMessage, patientId },
      });
      let reply;
      try {
        reply = await this.exchange(rawMessage, controlId);
      } catch (err) {
        await this.prisma.hl7Message.update({ where: { id: message.id }, data: { status: 'FAILED', error: err.message.slice(0, 255) } });
        throw new ServiceUnavailableException(`${err.message}. Start it with docker compose up -d emr.`);
      }
      const { hl7, ackCode } = await this.logReply(reply, { orderId: null, patientId });
      await this.prisma.hl7Message.update({ where: { id: message.id }, data: { status: ackCode === 'AA' ? 'ACKED' : 'FAILED', ackCode, sentAt: new Date() } });
      out.messages.push({ query: rawMessage, reply });
      out.found = hl7.get('QAK')?.[2] === 'OK';
      if (kind === 'demographics') out.demographics = readPid(hl7);
      if (kind === 'results') out.results = readResults(hl7);
      if (kind === 'appointments') out.appointments = readAppointments(hl7);
    }
    return out;
  }

  patientRegistered({ patient }) {
    const controlId = builder.newControlId();
    const rawMessage = builder.buildAdtA04({ patient, controlId, at: new Date() });
    return this.send({ messageType: 'ADT^A04', rawMessage, controlId, patientId: patient.id });
  }

  appointmentBooked({ appointment }) {
    const controlId = builder.newControlId();
    const rawMessage = builder.buildSiuS12({ appointment, patient: appointment.patient, service: appointment.service, controlId, at: new Date() });
    return this.send({ messageType: 'SIU^S12', rawMessage, controlId, patientId: appointment.patientId });
  }

  orderPlaced({ order }) {
    const controlId = builder.newControlId();
    const rawMessage = builder.buildOrmO01({ order, patient: order.patient, items: order.items, doctor: order.doctor, controlId, at: new Date() });
    return this.send({ messageType: 'ORM^O01', rawMessage, controlId, orderId: order.id, patientId: order.patientId });
  }

  resultsReady({ order, item, results, report }) {
    const controlId = builder.newControlId();
    const rawMessage = builder.buildOruR01({ order, patient: order.patient, item, results, report, controlId, at: new Date() });
    return this.send({ messageType: 'ORU^R01', rawMessage, controlId, orderId: order.id, patientId: order.patientId });
  }

  async findAll({ page, pageSize, messageType, direction }) {
    const where = { ...(messageType && { messageType }), ...(direction && { direction }) };
    const [items, total] = await Promise.all([
      this.prisma.hl7Message.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { patient: { select: { id: true, fullName: true } } },
      }),
      this.prisma.hl7Message.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async findOne(id) {
    const message = await this.prisma.hl7Message.findUnique({ where: { id }, include: { patient: { select: { id: true, fullName: true } } } });
    if (!message) throw new NotFoundException('HL7 message not found');
    return message;
  }
}

function readPid(hl7) {
  const pid = hl7.get('PID');
  if (!pid) return null;
  const ids = (pid[3] ?? '').split('~').map((r) => r.split('^'));
  return {
    mrn: ids.find((p) => p[4] === 'MR')?.[0] ?? '',
    nationalId: ids.find((p) => p[4] === 'NI')?.[0] ?? '',
    name: `${hl7.comp(pid, 5, 2)} ${hl7.comp(pid, 5, 1)}`.trim(),
    birthDate: (pid[7] ?? '').replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3'),
    sex: pid[8] ?? '',
    address: hl7.comp(pid, 11),
    phone: hl7.comp(pid, 13),
  };
}

function readResults(hl7) {
  const results = [];
  for (const seg of hl7.segments) {
    if (seg[0] === 'OBR') results.push({ placer: hl7.comp(seg, 2), service: hl7.comp(seg, 4, 2), status: seg[25] ?? '', observations: [] });
    if (seg[0] === 'OBX' && results.length) {
      results.at(-1).observations.push({ type: seg[2], name: hl7.comp(seg, 3), value: hl7.unescape(seg[5]), unit: hl7.comp(seg, 6), range: hl7.unescape(seg[7]), flag: seg[8] ?? '' });
    }
  }
  return results;
}

function readAppointments(hl7) {
  const list = [];
  for (const seg of hl7.segments) {
    if (seg[0] === 'SCH') list.push({ id: hl7.comp(seg, 1), start: hl7.comp(seg, 11, 4), notes: hl7.comp(seg, 7), status: seg[25] ?? '', service: '' });
    if (seg[0] === 'AIS' && list.length) list.at(-1).service = hl7.comp(seg, 3);
  }
  return list;
}

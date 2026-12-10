// A small DICOM Part 10 reader for uncompressed images.
//
// The backend asks Orthanc to transcode every file to Explicit VR Little
// Endian, so only uncompressed little-endian syntaxes are needed here. Only the
// top-level attributes the viewer uses are decoded; sequences are skipped.

const IMPLICIT_LE = '1.2.840.10008.1.2';
const EXPLICIT_LE = '1.2.840.10008.1.2.1';
const LONG_VRS = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT', 'SV', 'UV']);
const UNDEFINED = 0xffffffff;

// tag (gggg,eeee as one hex string) -> [name, kind]
const TAGS = {
  '00080016': ['sopClassUid', 'str'],
  '00080018': ['sopInstanceUid', 'str'],
  '00080060': ['modality', 'str'],
  '0008103e': ['seriesDescription', 'str'],
  '00100010': ['patientName', 'str'],
  '00100020': ['patientId', 'str'],
  '00180015': ['bodyPart', 'str'],
  '00180050': ['sliceThickness', 'num'],
  '00181164': ['imagerPixelSpacing', 'nums'],
  '0020000d': ['studyInstanceUid', 'str'],
  '0020000e': ['seriesInstanceUid', 'str'],
  '00200011': ['seriesNumber', 'num'],
  '00200013': ['instanceNumber', 'num'],
  '00200032': ['imagePosition', 'nums'],
  '00200037': ['imageOrientation', 'nums'],
  '00280002': ['samplesPerPixel', 'us'],
  '00280004': ['photometric', 'str'],
  '00280006': ['planarConfiguration', 'us'],
  '00280008': ['numberOfFrames', 'num'],
  '00280010': ['rows', 'us'],
  '00280011': ['columns', 'us'],
  '00280030': ['pixelSpacing', 'nums'],
  '00280100': ['bitsAllocated', 'us'],
  '00280101': ['bitsStored', 'us'],
  '00280103': ['pixelRepresentation', 'us'],
  '00281050': ['windowCenter', 'nums'],
  '00281051': ['windowWidth', 'nums'],
  '00281052': ['rescaleIntercept', 'num'],
  '00281053': ['rescaleSlope', 'num'],
};

const hex = (g, e) => g.toString(16).padStart(4, '0') + e.toString(16).padStart(4, '0');
const text = (bytes) => new TextDecoder('latin1').decode(bytes).replace(/[\0\s]+$/, '').trim();

class Reader {
  constructor(buffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
    this.pos = 0;
  }
  u16() {
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32() {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  vr() {
    const v = String.fromCharCode(this.bytes[this.pos], this.bytes[this.pos + 1]);
    this.pos += 2;
    return v;
  }
  get done() {
    return this.pos + 8 > this.bytes.length;
  }
}

// Skips the items of an undefined-length sequence (or encapsulated pixel data).
function skipUndefined(r, explicit) {
  while (!r.done) {
    const g = r.u16();
    const e = r.u16();
    const len = r.u32();
    if (g === 0xfffe && e === 0xe0dd) return; // sequence delimiter
    if (g === 0xfffe && e === 0xe000) {
      if (len === UNDEFINED) skipItem(r, explicit);
      else r.pos += len;
    }
  }
}

function skipItem(r, explicit) {
  while (!r.done) {
    const at = r.pos;
    const g = r.u16();
    const e = r.u16();
    if (g === 0xfffe && e === 0xe00d) {
      r.u32();
      return;
    }
    r.pos = at;
    readElement(r, explicit);
  }
}

function readElement(r, explicit) {
  const group = r.u16();
  const element = r.u16();
  let vr = null;
  let len;
  if (explicit && group !== 0xfffe) {
    vr = r.vr();
    if (LONG_VRS.has(vr)) {
      r.pos += 2;
      len = r.u32();
    } else len = r.u16();
  } else len = r.u32();
  const start = r.pos;
  if (len === UNDEFINED) {
    skipUndefined(r, explicit);
    return { group, element, vr, start, len: 0, undefinedLength: true };
  }
  r.pos += len;
  return { group, element, vr, start, len };
}

function decodeValue(r, el, kind) {
  const bytes = r.bytes.subarray(el.start, el.start + el.len);
  if (kind === 'us') return el.len >= 2 ? r.view.getUint16(el.start, true) : undefined;
  const s = text(bytes);
  if (kind === 'str') return s;
  const nums = s.split('\\').map(Number).filter((n) => Number.isFinite(n));
  return kind === 'num' ? nums[0] : nums;
}

export function parseDicom(buffer) {
  const r = new Reader(buffer);
  if (r.bytes.length < 132 || text(r.bytes.subarray(128, 132)) !== 'DICM') throw new Error('Not a DICOM Part 10 file');
  r.pos = 132;

  // File meta (group 0002) is always Explicit VR Little Endian.
  let syntax = IMPLICIT_LE;
  while (!r.done) {
    const at = r.pos;
    if (r.view.getUint16(at, true) !== 0x0002) break;
    const el = readElement(r, true);
    if (el.element === 0x0010) syntax = text(r.bytes.subarray(el.start, el.start + el.len));
  }
  if (syntax !== IMPLICIT_LE && syntax !== EXPLICIT_LE) {
    throw new Error(`Transfer syntax ${syntax} is compressed or big-endian; the server should transcode it`);
  }
  const explicit = syntax === EXPLICIT_LE;

  const tags = { transferSyntax: syntax };
  let pixel = null;
  while (!r.done) {
    const el = readElement(r, explicit);
    const key = hex(el.group, el.element);
    if (key === '7fe00010') {
      if (el.undefinedLength) throw new Error('Encapsulated (compressed) pixel data is not supported');
      pixel = { offset: el.start, length: el.len };
      break;
    }
    const def = TAGS[key];
    if (def && !el.undefinedLength) tags[def[0]] = decodeValue(r, el, def[1]);
  }
  if (!pixel) throw new Error('The file has no image');
  return { tags, frames: decodeFrames(buffer, tags, pixel) };
}

// Returns one Float32Array per frame, in modality units (HU for CT).
function decodeFrames(buffer, t, { offset, length }) {
  const rows = t.rows;
  const cols = t.columns;
  const spp = t.samplesPerPixel ?? 1;
  const bits = t.bitsAllocated ?? 16;
  const stored = t.bitsStored ?? bits;
  const signed = t.pixelRepresentation === 1;
  const slope = t.rescaleSlope ?? 1;
  const intercept = t.rescaleIntercept ?? 0;
  const nFrames = Math.max(1, t.numberOfFrames ?? 1);
  const perFrame = rows * cols * spp;
  const bytesPer = bits / 8;
  if (length < perFrame * nFrames * bytesPer) throw new Error('Pixel data is shorter than the image size');

  let raw;
  const aligned = offset % bytesPer === 0;
  const src = aligned ? buffer : buffer.slice(offset, offset + length);
  const base = aligned ? offset : 0;
  if (bits === 8) raw = signed ? new Int8Array(src, base, perFrame * nFrames) : new Uint8Array(src, base, perFrame * nFrames);
  else if (bits === 16) raw = signed ? new Int16Array(src, base, perFrame * nFrames) : new Uint16Array(src, base, perFrame * nFrames);
  else if (bits === 32) raw = signed ? new Int32Array(src, base, perFrame * nFrames) : new Uint32Array(src, base, perFrame * nFrames);
  else throw new Error(`BitsAllocated ${bits} is not supported`);

  // Sign-extend values stored in fewer bits than allocated (e.g. 12 of 16).
  const shift = signed && stored < bits ? 32 - stored : 0;
  const mask = !signed && stored < bits ? (1 << stored) - 1 : 0;
  const planar = t.planarConfiguration === 1;
  const frames = [];
  for (let f = 0; f < nFrames; f++) {
    const out = new Float32Array(rows * cols);
    const o = f * perFrame;
    if (spp === 3) {
      // RGB ultrasound and similar: show luminance
      for (let i = 0; i < rows * cols; i++) {
        const [rr, gg, bb] = planar ? [raw[o + i], raw[o + i + rows * cols], raw[o + i + 2 * rows * cols]] : [raw[o + 3 * i], raw[o + 3 * i + 1], raw[o + 3 * i + 2]];
        out[i] = 0.299 * rr + 0.587 * gg + 0.114 * bb;
      }
    } else {
      for (let i = 0; i < rows * cols; i++) {
        let v = raw[o + i];
        if (shift) v = (v << shift) >> shift;
        else if (mask) v &= mask;
        out[i] = v * slope + intercept;
      }
    }
    frames.push(out);
  }
  return frames;
}

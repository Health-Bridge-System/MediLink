// GPU ray casting of a DICOM volume with WebGL2 (no external libraries).
//
// The volume is uploaded once as an 8-bit 3D texture. Each screen pixel casts
// a ray through it; three modes:
//   mip       maximum intensity projection (vessels, bone, contrast)
//   vr        composited volume rendering with a transfer function and lighting
//   iso       first-hit surface at a threshold, shaded (bone / skin surfaces)

const MAX_DIM = 256;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vNdc;
out vec4 outColor;
uniform sampler3D uVol;
uniform sampler2D uTf;
uniform mat3 uWorldToTex;   // world direction -> texture direction
uniform vec3 uCamPos;       // camera position in texture space
uniform vec3 uRight, uUp, uFwd; // camera basis in world space
uniform float uTanHalfFov, uAspect;
uniform int uMode;          // 0 mip, 1 vr, 2 iso
uniform float uLow, uHigh;  // normalised window for MIP / iso threshold
uniform float uOpacity;
uniform vec3 uTexel;
const int STEPS = 512;

vec2 hitBox(vec3 o, vec3 d) {
  vec3 inv = 1.0 / d;
  vec3 t0 = (vec3(0.0) - o) * inv;
  vec3 t1 = (vec3(1.0) - o) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

vec3 gradient(vec3 p) {
  return vec3(
    texture(uVol, p + vec3(uTexel.x, 0, 0)).r - texture(uVol, p - vec3(uTexel.x, 0, 0)).r,
    texture(uVol, p + vec3(0, uTexel.y, 0)).r - texture(uVol, p - vec3(0, uTexel.y, 0)).r,
    texture(uVol, p + vec3(0, 0, uTexel.z)).r - texture(uVol, p - vec3(0, 0, uTexel.z)).r);
}

float shade(vec3 p, vec3 dirTex) {
  vec3 g = gradient(p);
  float len = length(g);
  if (len < 1e-4) return 0.6;
  vec3 n = -g / len;
  vec3 l = -normalize(dirTex);
  float diff = abs(dot(n, l));
  float spec = pow(max(dot(reflect(-l, n), l), 0.0), 24.0);
  return 0.25 + 0.75 * diff + 0.25 * spec;
}

void main() {
  vec3 dirWorld = normalize(uFwd + vNdc.x * uTanHalfFov * uAspect * uRight + vNdc.y * uTanHalfFov * uUp);
  vec3 d = uWorldToTex * dirWorld;
  vec2 t = hitBox(uCamPos, d);
  if (t.x > t.y || t.y < 0.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  t.x = max(t.x, 0.0);
  float dt = (t.y - t.x) / float(STEPS);
  vec3 p = uCamPos + d * t.x;
  vec3 step = d * dt;
  // jitter the start to hide sampling rings
  p += step * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);

  if (uMode == 0) {
    float m = 0.0;
    for (int i = 0; i < STEPS; i++) { m = max(m, texture(uVol, p).r); p += step; }
    float g = clamp((m - uLow) / max(uHigh - uLow, 1e-3), 0.0, 1.0);
    outColor = vec4(vec3(g), 1.0);
    return;
  }
  if (uMode == 2) {
    for (int i = 0; i < STEPS; i++) {
      if (texture(uVol, p).r >= uLow) {
        float s = shade(p, d);
        vec3 base = texture(uTf, vec2(texture(uVol, p).r, 0.5)).rgb;
        outColor = vec4(base * s, 1.0);
        return;
      }
      p += step;
    }
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec4 acc = vec4(0.0);
  float ref = 1.0 / 256.0;
  for (int i = 0; i < STEPS; i++) {
    float v = texture(uVol, p).r;
    vec4 c = texture(uTf, vec2(v, 0.5));
    c.a = 1.0 - pow(1.0 - clamp(c.a * uOpacity, 0.0, 1.0), length(step) / ref);
    if (c.a > 0.004) {
      c.rgb *= shade(p, d);
      acc.rgb += (1.0 - acc.a) * c.a * c.rgb;
      acc.a += (1.0 - acc.a) * c.a;
      if (acc.a > 0.97) break;
    }
    p += step;
  }
  outColor = vec4(acc.rgb, 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

// Transfer functions: value (0..1 of the normalised range) -> RGBA
export const TRANSFER = {
  bone: (v, lo) => {
    const a = smooth(lo, lo + 0.08, v);
    return [235, 225, 200, a * 0.9];
  },
  tissue: (v, lo) => {
    const skin = smooth(lo, lo + 0.05, v) * (1 - smooth(lo + 0.12, lo + 0.2, v)) * 0.18;
    const bone = smooth(lo + 0.28, lo + 0.36, v) * 0.9;
    return v > lo + 0.25 ? [240, 230, 210, Math.max(skin, bone)] : [205, 120, 100, skin];
  },
  grey: (v, lo) => [v * 255, v * 255, v * 255, smooth(lo, 1, v) * 0.6],
};

function smooth(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / Math.max(e1 - e0, 1e-6)));
  return t * t * (3 - 2 * t);
}

export class VolumeRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    this.canvas = canvas;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    this.prog = prog;
    this.loc = Object.fromEntries(
      ['uVol', 'uTf', 'uWorldToTex', 'uCamPos', 'uRight', 'uUp', 'uFwd', 'uTanHalfFov', 'uAspect', 'uMode', 'uLow', 'uHigh', 'uOpacity', 'uTexel'].map((n) => [n, gl.getUniformLocation(prog, n)]),
    );
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
    this.volTex = gl.createTexture();
    this.tfTex = gl.createTexture();
  }

  /** Uploads a series (see dicom/series.js), resampled to at most 256 voxels per axis. */
  setVolume(series, range) {
    const { gl } = this;
    const { width: W, height: H, depth: D, data, sliceSize, spacing } = series;
    const f = [W, H, D].map((n) => Math.max(1, Math.ceil(n / MAX_DIM)));
    const [w, h, d] = [Math.ceil(W / f[0]), Math.ceil(H / f[1]), Math.ceil(D / f[2])];
    const [lo, hi] = range;
    const scale = 255 / Math.max(hi - lo, 1e-6);
    const out = new Uint8Array(w * h * d);
    let o = 0;
    for (let z = 0; z < d; z++) {
      const zz = Math.min(D - 1, z * f[2]);
      for (let y = 0; y < h; y++) {
        const base = zz * sliceSize + Math.min(H - 1, y * f[1]) * W;
        for (let x = 0; x < w; x++) {
          const v = (data[base + Math.min(W - 1, x * f[0])] - lo) * scale;
          out[o++] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    gl.bindTexture(gl.TEXTURE_3D, this.volTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, w, h, d, 0, gl.RED, gl.UNSIGNED_BYTE, out);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texel = [1 / w, 1 / h, 1 / d];

    // Texture axes in world (patient) space, scaled to physical size.
    const ext = [W * spacing[0], H * spacing[1], D * spacing[2]];
    const axes = [series.rowDir, series.colDir, series.normal].map((a, i) => a.map((v) => v * ext[i]));
    this.size = Math.max(...ext);
    this.axes = axes; // columns of the tex -> world matrix
    this.worldToTex = invert3(axes);
  }

  setTransfer(kind, low) {
    const { gl } = this;
    const fn = TRANSFER[kind] ?? TRANSFER.grey;
    const px = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const [r, g, b, a] = fn(i / 255, low);
      px.set([r, g, b, Math.round(Math.min(1, a) * 255)], i * 4);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tfTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  }

  /** cam: { yaw, pitch, zoom } in degrees; mode 'mip' | 'vr' | 'iso'. */
  render({ yaw, pitch, zoom }, { mode, low, high, opacity }) {
    const { gl, canvas } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);

    // Default view: from the front (anterior, -y in LPS) with superior up.
    const cy = Math.cos((yaw * Math.PI) / 180);
    const sy = Math.sin((yaw * Math.PI) / 180);
    const cp = Math.cos((pitch * Math.PI) / 180);
    const sp = Math.sin((pitch * Math.PI) / 180);
    const fwd = [sy * cp, cy * cp, -sp]; // yaw 0 -> looking +y (towards posterior)
    const right = [cy, -sy, 0];
    const up = cross(right, fwd);
    const dist = (this.size * 1.9) / zoom;
    const camWorld = fwd.map((v) => -v * dist); // volume centre is the world origin
    const camTex = add(mulMat(this.worldToTex, camWorld), [0.5, 0.5, 0.5]);

    const L = this.loc;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.volTex);
    gl.uniform1i(L.uVol, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tfTex);
    gl.uniform1i(L.uTf, 1);
    gl.uniformMatrix3fv(L.uWorldToTex, false, colMajor(this.worldToTex));
    gl.uniform3fv(L.uCamPos, camTex);
    gl.uniform3fv(L.uRight, right);
    gl.uniform3fv(L.uUp, up);
    gl.uniform3fv(L.uFwd, fwd);
    gl.uniform1f(L.uTanHalfFov, Math.tan((30 * Math.PI) / 360));
    gl.uniform1f(L.uAspect, canvas.width / canvas.height);
    gl.uniform1i(L.uMode, { mip: 0, vr: 1, iso: 2 }[mode] ?? 1);
    gl.uniform1f(L.uLow, low);
    gl.uniform1f(L.uHigh, high);
    gl.uniform1f(L.uOpacity, opacity);
    gl.uniform3fv(L.uTexel, this.texel);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const { gl } = this;
    gl.deleteTexture(this.volTex);
    gl.deleteTexture(this.tfTex);
    gl.deleteProgram(this.prog);
  }
}

// --- small 3x3 helpers (matrices as arrays of rows) ---
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b) => a.map((v, i) => v + b[i]);
const mulMat = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const colMajor = (m) => new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);

// axes: the three texture axes (columns) in world space -> inverse matrix (rows)
function invert3(axes) {
  const m = [0, 1, 2].map((r) => axes.map((col) => col[r])); // rows of the tex->world matrix
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-9;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

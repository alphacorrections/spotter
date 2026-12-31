// The body model's drawing code. No libraries: one WebGL2 canvas, a few draw calls.
// The model file is built by tools/body/build-atlas.mjs from BodyParts3D (credit shown on the Body screen).
// Space: metres, Y up, the body faces +Z, its right side is -X.

export const LAYER = { skin: 0, muscle: 1, bone: 2, organ: 3 };

/** Fetch and unpack the model. Returns plain typed arrays, with the stored right half mirrored to make the left. */
export async function loadAtlas(url) {
  const res = await fetch(url, { signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined });
  if (!res.ok) throw new Error("The body model could not be loaded.");
  let buf = await res.arrayBuffer();
  const sig = new Uint8Array(buf, 0, 2);
  if (sig[0] === 0x1f && sig[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser is too old to open the body model.");
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }
  return parseAtlas(buf);
}

export function parseAtlas(buf) {
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "SPB1") throw new Error("The body model file is not the kind this version expects.");
  const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), base = 8 + hl;
  const read = (sec) => {
    const n = sec.verts, at = sec.at.map((o) => base + o);
    const pos = new Float32Array(n * 3);
    for (let k = 0; k < 3; k++) { const s = new Uint16Array(buf, at[k], n); let v = 0; for (let i = 0; i < n; i++) { v = (v + s[i]) & 0xffff; pos[i * 3 + k] = head.lo[k] + (v / 65535) * head.size; } }
    const na = new Int8Array(buf.slice(at[3], at[3] + n * 4)), gid = new Uint8Array(buf.slice(at[4], at[4] + n)), chain = new Uint8Array(buf.slice(at[5], at[5] + n));
    const zz = new Uint32Array(buf, at[6], sec.indices), idx = new Uint32Array(sec.indices);
    let prev = 0; for (let i = 0; i < idx.length; i++) { const z = zz[i]; prev += (z >>> 1) ^ -(z & 1); idx[i] = prev; }
    return { n, pos, na, gid, chain, idx, layers: sec.layers };
  };
  const W = read(head.whole), H = read(head.half), nv = W.n + H.n * 2;
  const pos = new Float32Array(nv * 3), na = new Int8Array(nv * 4), gid = new Uint8Array(nv), chain = new Uint8Array(nv);
  pos.set(W.pos); pos.set(H.pos, W.n * 3); na.set(W.na); na.set(H.na, W.n * 4); gid.set(W.gid); gid.set(H.gid, W.n); chain.set(W.chain); chain.set(H.chain, W.n);
  const m0 = W.n + H.n;
  for (let i = 0; i < H.n; i++) {
    pos[(m0 + i) * 3] = -H.pos[i * 3]; pos[(m0 + i) * 3 + 1] = H.pos[i * 3 + 1]; pos[(m0 + i) * 3 + 2] = H.pos[i * 3 + 2];
    na[(m0 + i) * 4] = -H.na[i * 4]; na[(m0 + i) * 4 + 1] = H.na[i * 4 + 1]; na[(m0 + i) * 4 + 2] = H.na[i * 4 + 2]; na[(m0 + i) * 4 + 3] = H.na[i * 4 + 3];
    gid[m0 + i] = H.gid[i]; chain[m0 + i] = H.chain[i];
  }
  // one index list, layer by layer, so each layer is a single draw
  const idx = new Uint32Array(W.idx.length + H.idx.length * 2), ranges = {};
  let k = 0;
  for (const layer of [0, 1, 2, 3]) {
    const start = k;
    for (const [l, s, c] of W.layers) if (l === layer) { idx.set(W.idx.subarray(s, s + c), k); k += c; }
    for (const [l, s, c] of H.layers) if (l === layer) {
      for (let i = 0; i < c; i++) idx[k + i] = H.idx[s + i] + W.n;
      k += c;
      for (let i = 0; i < c; i += 3) { idx[k + i] = H.idx[s + i] + m0; idx[k + i + 1] = H.idx[s + i + 2] + m0; idx[k + i + 2] = H.idx[s + i + 1] + m0; }
      k += c;
    }
    ranges[layer] = [start, k - start];
  }
  return { head, pos, na, gid, chain, idx, ranges, groups: head.groups, verts: nv };
}

// ------------------------------------------------------------------ matrices (column-major, like WebGL)
const persp = (fovy, aspect, near, far) => { const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far); return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lookAt(eye, at, up) {
  const z = unit(sub(eye, at)), x = unit(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNrmAo;
layout(location=2) in uint aGid;
uniform mat4 uVP;
uniform highp sampler2D uPal;
out vec3 vN; out vec3 vP; out vec4 vCol; out vec4 vFx; out float vAo;
void main() {
  vCol = texelFetch(uPal, ivec2(int(aGid), 0), 0);
  vFx = texelFetch(uPal, ivec2(int(aGid), 1), 0);
  vN = aNrmAo.xyz; vAo = aNrmAo.w * 0.498 + 0.502; vP = aPos;
  gl_Position = vFx.a < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : uVP * vec4(aPos, 1.0);
}`;
// uMode 0: solid parts · 1: see-through skin · 2: solid skin (shape view)
const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vP; in vec4 vCol; in vec4 vFx; in float vAo;
uniform vec3 uEye; uniform vec3 uKey; uniform vec3 uFill; uniform int uMode; uniform float uTime; uniform float uDim; uniform float uGhost; uniform vec3 uSkin;
out vec4 o;
void main() {
  vec3 N = normalize(vN), V = normalize(uEye - vP);
  if (!gl_FrontFacing) N = -N;
  float ndv = max(dot(N, V), 0.0), rim = pow(1.0 - ndv, 3.0);
  if (uMode == 1) {
    float f = pow(1.0 - ndv, 2.4);
    o = vec4(vec3(0.55, 0.78, 1.0) * (0.03 + 0.55 * f) * uGhost, 1.0);
    return;
  }
  float ao = vAo * vAo;
  float key = max(dot(N, uKey), 0.0), fill = max(dot(N, uFill), 0.0), sky = 0.5 + 0.5 * N.y;
  vec3 base = vCol.rgb;
  float sel = vFx.g, dim = max(vFx.b, uDim * (1.0 - sel));
  base = mix(base, vec3(dot(base, vec3(0.3, 0.5, 0.2))) * 0.55, dim);
  vec3 c = base * (0.30 * mix(0.6, 1.0, sky) * mix(0.25, 1.0, ao) + 0.72 * key * mix(0.5, 1.0, ao) + 0.16 * fill);
  vec3 H = normalize(uKey + V);
  c += vec3(1.0, 0.96, 0.9) * pow(max(dot(N, H), 0.0), 40.0) * 0.16 * ao * (1.0 - dim);
  c += base * rim * 0.35 * (1.0 - dim);
  float pulse = 0.5 + 0.5 * sin(uTime * 3.2);
  c += vCol.rgb * vFx.r * (0.10 + 0.22 * pulse);                 // a status that wants attention breathes a little
  c = mix(c, c * 1.10 + vec3(0.03, 0.03, 0.04) + rim * vec3(0.32), sel);   // the one you tapped
  if (uMode == 2) c = uSkin * (0.34 * mix(0.6, 1.0, sky) * mix(0.3, 1.0, ao) + 0.70 * key * mix(0.55, 1.0, ao) + 0.14 * fill) + rim * uSkin * 0.3;
  o = vec4(c, 1.0);
}`;
const PICK_FS = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vP; in vec4 vCol; in vec4 vFx; in float vAo;
uniform float uId;
out vec4 o;
void main() { o = vec4(uId, vFx.a, 0.0, 1.0); }`;
const PICK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=2) in uint aGid;
uniform mat4 uVP;
uniform highp sampler2D uPal;
flat out uint vG;
void main() { vG = aGid; vec4 fx = texelFetch(uPal, ivec2(int(aGid), 1), 0); gl_Position = fx.a < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : uVP * vec4(aPos, 1.0); }`;
const PICK_FS2 = `#version 300 es
precision highp float;
flat in uint vG;
out vec4 o;
void main() { o = vec4(float(vG) / 255.0, 0.0, 0.0, 1.0); }`;
const BG_VS = `#version 300 es
out vec2 vU;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vU = p; gl_Position = vec4(p * 2.0 - 1.0, 0.999, 1.0); }`;
const BG_FS = `#version 300 es
precision highp float;
in vec2 vU; uniform vec3 uA; uniform vec3 uB; uniform float uAspect;
out vec4 o;
void main() { vec2 d = (vU - vec2(0.5, 0.56)) * vec2(uAspect, 1.0); float r = clamp(length(d) * 1.35, 0.0, 1.0); o = vec4(mix(uA, uB, r * r * (3.0 - 2.0 * r)), 1.0); }`;
const FLOOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aXZ;
uniform mat4 uVP; uniform float uR;
out vec2 vQ;
void main() { vQ = aXZ; gl_Position = uVP * vec4(aXZ.x * uR, 0.0, aXZ.y * uR, 1.0); }`;
const FLOOR_FS = `#version 300 es
precision highp float;
in vec2 vQ; out vec4 o;
void main() { float r = length(vQ); float ring = smoothstep(0.012, 0.0, abs(r - 0.62)) * 0.55 + smoothstep(0.008, 0.0, abs(r - 0.92)) * 0.22; float glow = (1.0 - smoothstep(0.0, 0.62, r)) * 0.20; float a = (ring + glow) * (1.0 - smoothstep(0.9, 1.0, r)); o = vec4(vec3(0.45, 0.72, 1.0) * a, 1.0); }`;

function program(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("program: " + gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

// Asked once and remembered. Each ask makes a WebGL context; browsers keep about 16 and then drop the oldest,
// which would be the model's own. The probe's context is handed back straight away.
let webgl2 = null;
export function supported() {
  if (webgl2 !== null) return webgl2;
  try { const gl = document.createElement("canvas").getContext("webgl2"); webgl2 = !!gl; const x = gl && gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
  catch (e) { webgl2 = false; }
  return webgl2;
}

export class BodyView {
  /** opts.onPick(groupId | -1), opts.onMove() */
  constructor(canvas, atlas, opts = {}) {
    this.canvas = canvas; this.atlas = atlas; this.opts = opts;
    this.pos = new Float32Array(atlas.pos); this.na = new Int8Array(atlas.na);
    this.pal = new Uint8Array(256 * 2 * 4);
    for (let i = 0; i < 256; i++) { this.pal.set([120, 126, 138, 255], i * 4); this.pal.set([0, 0, 0, 255], (256 + i) * 4); }
    this.show = { skin: "ghost", muscle: true, bone: true, organ: false };
    this.dim = 0; this.time = 0; this.anim = false; this.pad = { top: 0, bottom: 0 };
    this.look = { bgA: [0.105, 0.135, 0.19], bgB: [0.024, 0.031, 0.05], skin: [0.60, 0.66, 0.74], floor: true };
    const h = atlas.head.ref.height;
    this.home = { yaw: -0.42, pitch: 0.06, dist: 1, tx: 0, ty: h * 0.52, tz: 0 };
    this.cam = Object.assign({}, this.home);
    this.fov = 0.48; this.height = h;
    this._raf = 0; this._dirty = true; this._lost = false;
    this._init();
    this._events();
    this.resize();
  }

  _init() {
    const gl = this.gl = this.canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    if (!gl) throw new Error("no webgl2");
    const a = this.atlas;
    this.pMain = program(gl, VS, FS); this.pPick = program(gl, PICK_VS, PICK_FS2); this.pBg = program(gl, BG_VS, BG_FS); this.pFloor = program(gl, FLOOR_VS, FLOOR_FS);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.bPos = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bPos); gl.bufferData(gl.ARRAY_BUFFER, this.pos, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.bNa = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bNa); gl.bufferData(gl.ARRAY_BUFFER, this.na, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0);
    this.bGid = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bGid); gl.bufferData(gl.ARRAY_BUFFER, a.gid, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2); gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 0, 0);
    this.bIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, a.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.vaoFloor = gl.createVertexArray(); gl.bindVertexArray(this.vaoFloor);
    const fb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.pal);
    this.fbo = null; this._palDirty = false;
  }

  _events() {
    const c = this.canvas, pts = new Map();
    let moved = 0, downAt = 0, lastTap = 0, pinch = 0, mid = null;
    const xy = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this._on = [];
    const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); this._on.push([el, ev, fn, o]); };
    on(c, "pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button > 1) return;
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
      pts.set(e.pointerId, xy(e));
      if (pts.size === 1) { moved = 0; downAt = performance.now(); }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; moved = 99; }
      this._stopSpin();
    });
    on(c, "pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = xy(e), q = pts.get(e.pointerId), dx = p[0] - q[0], dy = p[1] - q[1];
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (e.shiftKey || e.buttons === 4) this._pan(dx, dy);
        else { this.cam.yaw -= dx * 0.0085; this.cam.pitch = Math.max(-1.25, Math.min(1.25, this.cam.pitch + dy * (this.freeTilt || e.pointerType === "mouse" ? 0.0085 : 0))); }
        this._touched();
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (pinch > 0 && d > 0) this._zoom(pinch / d, m);
        this._pan(m[0] - mid[0], m[1] - mid[1]);
        pinch = d; mid = m; this._touched();
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId); pts.delete(e.pointerId);
      if (e.type === "pointerup" && pts.size === 0 && moved < 8 && performance.now() - downAt < 450) {
        const now = performance.now();
        if (now - lastTap < 320) { this.reset(); lastTap = 0; return; }
        lastTap = now;
        const g = this.pick(p[0], p[1]);
        if (this.opts.onPick) this.opts.onPick(g);
      }
    };
    on(c, "pointerup", up); on(c, "pointercancel", up); on(c, "lostpointercapture", up);
    on(c, "wheel", (e) => { e.preventDefault(); this._zoom(Math.exp(e.deltaY * 0.0015), xy(e)); this._touched(); }, { passive: false });
    on(c, "webglcontextlost", (e) => { e.preventDefault(); this._lost = true; cancelAnimationFrame(this._raf); clearTimeout(this._tick); this._raf = 0; });
    on(c, "webglcontextrestored", () => { this._lost = false; this._init(); this._palDirty = true; this.resize(); });
    // iOS: stop the page from zooming when two fingers land on the model
    on(c, "gesturestart", (e) => e.preventDefault());
  }
  _touched() { this.invalidate(); if (this.opts.onMove) this.opts.onMove(); }
  _basis() {
    const { yaw, pitch } = this.cam, cp = Math.cos(pitch), f = [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];   // from target to eye
    const right = unit(cross([0, 1, 0], f)), upv = cross(f, right);
    return { f, right, up: upv };
  }
  // Controls sit over the top and bottom of the canvas: `pad` (CSS px) keeps the model clear of them.
  _usable() { const h = this.canvas.clientHeight || 1; return Math.max(0.4, (h - this.pad.top - this.pad.bottom) / h); }
  _dist() { const aspect = this.canvas.width / Math.max(1, this.canvas.height), fit = (this.height * 0.54) / Math.tan(this.fov / 2) / this._usable(), wide = (0.42 / Math.tan(this.fov / 2)) / aspect; return Math.max(fit, wide) * this.cam.dist; }
  _pan(dx, dy) {
    const { right, up } = this._basis(), k = (2 * this._dist() * Math.tan(this.fov / 2)) / Math.max(1, this.canvas.clientHeight);
    this.cam.tx -= right[0] * dx * k; this.cam.tz -= right[2] * dx * k; this.cam.ty += dy * k;
    this._clamp();
  }
  _zoom(factor, at) {
    const before = this.cam.dist, next = Math.max(0.16, Math.min(1.25, before * factor));
    if (at && next !== before) {
      // keep the point under the fingers where it is
      const { right, up } = this._basis(), h = this.canvas.clientHeight, w = this.canvas.clientWidth, k = (2 * this._dist() * Math.tan(this.fov / 2)) / Math.max(1, h);
      const ox = (at[0] - w / 2) * k, oy = (h / 2 - at[1]) * k, s = 1 - next / before;
      this.cam.tx += right[0] * ox * s; this.cam.tz += right[2] * ox * s; this.cam.ty += (up[1] * oy) * s;
    }
    this.cam.dist = next; this._clamp();
  }
  _clamp() { const c = this.cam; c.ty = Math.max(0.05, Math.min(this.height, c.ty)); c.tx = Math.max(-0.4, Math.min(0.4, c.tx)); c.tz = Math.max(-0.4, Math.min(0.4, c.tz)); }
  _stopSpin() { if (this._spin) { this._spin = null; } }

  /** Turn to a named view: front, back, left, right. */
  view(name) { const yaw = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }[name] ?? 0; this.glide({ yaw, pitch: 0.04 }); }
  reset() { this.glide(this.home); }
  /** Zoom to part of the body. box = [lo, hi] in metres. */
  focus(box, yaw) {
    const cy = (box[0][1] + box[1][1]) / 2, size = Math.max(box[1][1] - box[0][1], (box[1][0] - box[0][0]) * 1.1, 0.22);
    this.glide({ ty: cy, tx: 0, tz: 0, dist: Math.max(0.2, Math.min(1, (size * 1.9) / this.height)), ...(yaw == null ? {} : { yaw }) });
  }
  glide(to, ms = 420) {
    const from = Object.assign({}, this.cam), goal = Object.assign({}, this.cam, to);
    // take the short way round
    let dy = goal.yaw - from.yaw; dy = ((dy + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; goal.yaw = from.yaw + dy;
    if (this.still) { Object.assign(this.cam, goal); this.invalidate(); return; }
    const t0 = performance.now();
    this._spin = { from, goal, t0, ms }; this.invalidate();
  }

  setPalette(rows) {   // rows: [[groupId, r, g, b, glow 0..1, dim 0..1, visible bool]]
    for (const [g, r, gg, b, glow = 0, dim = 0, vis = true] of rows) {
      this.pal.set([r, gg, b, 255], g * 4);
      this.pal[(256 + g) * 4] = Math.round(glow * 255); this.pal[(256 + g) * 4 + 2] = Math.round(dim * 255); this.pal[(256 + g) * 4 + 3] = vis ? 255 : 0;
    }
    this._palDirty = true; this.invalidate();
  }
  /** Light up one group, or several, and quieten the rest. Pass null to clear. */
  select(ids) {
    const on = new Set(ids == null ? [] : [].concat(ids).filter((g) => g >= 0));
    for (let i = 0; i < 256; i++) this.pal[(256 + i) * 4 + 1] = on.has(i) ? 255 : 0;
    this.dim = on.size ? 0.62 : 0; this.selected = [...on]; this._palDirty = true; this.invalidate();
  }
  layers(show) { Object.assign(this.show, show); this.invalidate(); }

  /** Where a group sits: [lo, hi] over its vertices, as currently fitted. */
  boxOf(g) {
    const lo = [9, 9, 9], hi = [-9, -9, -9], gid = this.atlas.gid, p = this.pos;
    for (let i = 0; i < gid.length; i++) if (gid[i] === g) for (let k = 0; k < 3; k++) { const v = p[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    return [lo, hi];
  }

  resize() {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.max(2, Math.round(c.clientWidth * dpr)), h = Math.max(2, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.fbo = null; }
    this.invalidate();
  }
  invalidate() {
    this._dirty = true;
    if (this._lost || this.manual) return;
    if (this._raf === -1) { clearTimeout(this._tick); this._raf = 0; }
    if (!this._raf) this._raf = requestAnimationFrame((t) => this._frame(t));
  }
  _frame(t) {
    this._raf = 0;
    if (this._spin) {
      const s = this._spin, k = Math.min(1, (t - s.t0) / s.ms), e = 1 - Math.pow(1 - Math.max(0, k), 3);
      for (const key of Object.keys(s.goal)) this.cam[key] = s.from[key] + (s.goal[key] - s.from[key]) * e;
      if (k >= 1) this._spin = null;
      this._dirty = true;
    }
    if (this.anim) { this.time = t / 1000; this._dirty = true; }
    if (this._dirty) { this._dirty = false; this.draw(); }
    if (this._spin) this._raf = requestAnimationFrame((tt) => this._frame(tt));
    else if (this.anim && this.onScreen !== false && !document.hidden) { this._raf = -1; this._tick = setTimeout(() => { this._raf = requestAnimationFrame((tt) => this._frame(tt)); }, 60); }   // a slow pulse does not need every frame
  }
  _vp() {
    const { f, right, up } = this._basis(), d = this._dist(), c = this.cam, at = [c.tx, c.ty, c.tz], eye = [at[0] + f[0] * d, at[1] + f[1] * d, at[2] + f[2] * d];
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const vp = mul(persp(this.fov, aspect, Math.max(0.05, d - 1.2), d + 1.6), lookAt(eye, at, [0, 1, 0]));
    const lift = (this.pad.bottom - this.pad.top) / (this.canvas.clientHeight || 1);   // slide the picture up or down, in screen space
    for (let c = 0; c < 4; c++) vp[c * 4 + 1] += lift * vp[c * 4 + 3];
    return { vp, eye, f, right, up, aspect };
  }
  draw() {
    const gl = this.gl; if (!gl || this._lost) return;
    const { vp, eye, f, right, up, aspect } = this._vp(), a = this.atlas, s = this.show;
    if (this._palDirty) { gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 2, gl.RGBA, gl.UNSIGNED_BYTE, this.pal); this._palDirty = false; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.pBg.p); gl.uniform3fv(this.pBg.u.uA, this.look.bgA); gl.uniform3fv(this.pBg.u.uB, this.look.bgB); gl.uniform1f(this.pBg.u.uAspect, aspect);
    gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true);
    // floor ring
    if (this.look.floor) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      gl.useProgram(this.pFloor.p); gl.uniformMatrix4fv(this.pFloor.u.uVP, false, vp); gl.uniform1f(this.pFloor.u.uR, 0.62);
      gl.bindVertexArray(this.vaoFloor); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }

    const m = this.pMain; gl.useProgram(m.p);
    gl.uniformMatrix4fv(m.u.uVP, false, vp); gl.uniform3fv(m.u.uEye, eye);
    const key = unit([f[0] * 0.62 - right[0] * 0.5 + up[0] * 0.6, f[1] * 0.62 - right[1] * 0.5 + up[1] * 0.6, f[2] * 0.62 - right[2] * 0.5 + up[2] * 0.6]);
    const fill = unit([f[0] * 0.4 + right[0] * 0.85 - up[0] * 0.2, f[1] * 0.4 + right[1] * 0.85 - up[1] * 0.2, f[2] * 0.4 + right[2] * 0.85 - up[2] * 0.2]);
    gl.uniform3fv(m.u.uKey, key); gl.uniform3fv(m.u.uFill, fill); gl.uniform1f(m.u.uTime, this.time); gl.uniform1f(m.u.uDim, this.dim); gl.uniform1f(m.u.uGhost, 1); gl.uniform3fv(m.u.uSkin, this.look.skin);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(m.u.uPal, 0);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const drawLayer = (l) => { const [st, n] = a.ranges[l]; if (n) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, st * 4); };
    gl.uniform1i(m.u.uMode, 0);
    if (s.bone) drawLayer(2);
    if (s.organ) drawLayer(3);
    if (s.muscle) drawLayer(1);
    if (s.skin === "solid") { gl.uniform1i(m.u.uMode, 2); drawLayer(0); }
    else if (s.skin === "ghost") {
      gl.uniform1i(m.u.uMode, 1); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      drawLayer(0);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  /** Which group is under this point of the canvas (CSS pixels)? -1 for none. */
  pick(x, y) {
    const gl = this.gl; if (!gl || this._lost) return -1;
    const W = Math.max(2, this.canvas.width >> 1), H = Math.max(2, this.canvas.height >> 1), s = this.show, a = this.atlas;
    if (!this.fbo) {
      this.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const p = this.pPick; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.uVP, false, this._vp().vp);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(p.u.uPal, 0);
    gl.bindVertexArray(this.vao); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const drawLayer = (l) => { const [st, n] = a.ranges[l]; if (n) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, st * 4); };
    if (s.bone) drawLayer(2); if (s.organ) drawLayer(3); if (s.muscle) drawLayer(1); if (s.skin === "solid") drawLayer(0);
    gl.disable(gl.CULL_FACE); gl.bindVertexArray(null);
    const dpr = this.canvas.width / Math.max(1, this.canvas.clientWidth), px = new Uint8Array(4);
    gl.readPixels(Math.max(0, Math.min(W - 1, Math.round((x * dpr) / 2))), Math.max(0, Math.min(H - 1, H - 1 - Math.round((y * dpr) / 2))), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.invalidate();
    return px[0] === 255 ? -1 : px[0];
  }

  /** Push new vertex positions (after fitting the model to a person). */
  setShape(pos, na) {
    const gl = this.gl; this.pos = pos; if (na) this.na = na;
    if (!gl || this._lost) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    if (na) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bNa); gl.bufferSubData(gl.ARRAY_BUFFER, 0, na); }
    this.invalidate();
  }
  pulse(on) { this.anim = !!on && !this.still; this.invalidate(); }
  destroy() {
    cancelAnimationFrame(this._raf); clearTimeout(this._tick); this._raf = 0; this.anim = false;
    for (const [el, ev, fn, o] of this._on || []) el.removeEventListener(ev, fn, o);
    const ext = this.gl && this.gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext();
    this.gl = null;
  }
}

/* Pomi's stage, drawn: a small diorama for the home screen. Loaded only when a stage is mounted (app/pomi-stage.js).
 *
 * One orthographic camera a little above Pomi, following her steps. A furnished room replaces
 * the soft oval floor and the two layers of floating marks, sharing her projection and context.
 * It draws app/model/pomi.glb (design/model/build-app-model.mjs) with plain WebGL 1: unlit textured parts on pivots, three
 * clips, one morph target (her eyes' Blink) and skins (her tail's spine; and her body, head, paws and ears, which bend
 * where they meet, so her neck and shoulders never open as she turns her head or lifts a paw) need a few hundred lines,
 * where a general renderer is several hundred kilobytes.
 * The Idle and Asking clips play as authored. The Working clip gives the walk its body, head, tail and paws, a cycle of
 * it to every two steps; where she goes, which way she faces, her steps, hops, wave and blinks are worked out here, so
 * her feet stay planted at any pace.
 *
 * How she moves is the animator's principles put as numbers:
 *  - anticipation: she crouches before a hop, sinks and leans back before she walks off, winds up the other way before
 *    a twirl, and her paw dips before it waves;
 *  - squash and stretch: short and wide as she gathers herself and as she lands, long and thin while she flies, her
 *    volume kept (her width is 1 over the square root of her height);
 *  - slow in, slow out and arcs: her turn, her pace, her lean and her small poses are springs, so nothing starts or
 *    stops at once, and a hop is the curve of a thrown ball;
 *  - follow through and overlapping action: the six joints of her tail, her ears, her paws and her head hang on
 *    springs of their own (hang(), below), worked out 240 times a second whatever the screen's rate and damped so each
 *    swings past and settles in two or three wobbles; her head turns before her body does;
 *  - timing: a move is followed by a hold long enough for all that to settle before the next one starts.
 * On home and profile the bond's level (options.bond, 1 to 5) sets how she carries herself while idle: shy and half turned away
 * at 1, a little bolder at 2, wagging at 3, livelier at 4, and at 5 she stays close, waves, bounces twice and twirls.
 * While she waits she also does small things where she stands (a tilt of the head, a look to each side, a nod, a flick of
 * her ears, a wag of her tail, both paws up, a doze) and takes poses (POSES: a bow, shy, thinking, a stretch, a little
 * dance, a fist pump, surprise): a few turns of her own parts over the clip, no new clip or picture. A tap can name any
 * of them. Left alone long enough (sooner at night) she nods off and sleeps, her tail curled over her and "z"s over her
 * head, until a press or something new to do wakes her.
 * Colours come from the design tokens at run time (the floor is --a-tint, the shadow --scrim), in both themes. */
window.PomiStageGL = (() => {
  'use strict';

  // ---------- the scene, in the model's units (Pomi is about 1.8 tall to the tips of her ears, 2.6 to her tail) ----------
  const VIEW_H = 3.3;            // world units from the bottom of the stage to its top
  const GROUND = 0.09;           // the floor's line, as a share of the stage's height from its bottom
  const PITCH = 0.2;             // the camera looks down by this many radians
  const WALK_YAW = 0.6;          // how far she turns towards where she walks: a three-quarter view, so her face and her
                                 // tail both stay in the picture (from the side her parts read as flat, her tail over her head)
  const STRIDE = 0.085;          // half a step, along the way she goes
  const FOLLOW = 0.3;            // the camera goes this share of the way with her
  const BACK = 0.4, FRONT = 1.5; // how far the far and near prop layers slide, against the floor's 1
  const CYCLE = 0.8;             // the Working clip's walk cycle, in seconds: two steps
  const GRAVITY = 11;            // what brings a hop down, in units a second squared: a hop 0.18 high is a third of a second in the air
  const TICK = 1 / 240;          // the springs' own step, in seconds
  const FELT = { x: 1.5, step: 0.35, yaw: 0.5 };   // how much of her going sideways, of the bob of her steps, and of her turning, what hangs on her feels (a hop it feels whole)

  // ---------- small maths: column-major 4x4, quaternions as x y z w ----------
  function compose(out, T, t, R, r, S, s) {
    const x = R[r], y = R[r + 1], z = R[r + 2], w = R[r + 3], sx = S[s], sy = S[s + 1], sz = S[s + 2];
    const xx = x * (x + x), xy = x * (y + y), xz = x * (z + z), yy = y * (y + y), yz = y * (z + z), zz = z * (z + z), wx = w * (x + x), wy = w * (y + y), wz = w * (z + z);
    out[0] = (1 - yy - zz) * sx; out[1] = (xy + wz) * sx; out[2] = (xz - wy) * sx; out[3] = 0;
    out[4] = (xy - wz) * sy; out[5] = (1 - xx - zz) * sy; out[6] = (yz + wx) * sy; out[7] = 0;
    out[8] = (xz + wy) * sz; out[9] = (yz - wx) * sz; out[10] = (1 - xx - yy) * sz; out[11] = 0;
    out[12] = T[t]; out[13] = T[t + 1]; out[14] = T[t + 2]; out[15] = 1;
    return out;
  }
  function multiply(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }
  /** q = a * b, written at `at` of `out`. */
  function turn(out, at, ax, ay, az, aw, bx, by, bz, bw) {
    out[at] = aw * bx + ax * bw + ay * bz - az * by; out[at + 1] = aw * by - ax * bz + ay * bw + az * bx;
    out[at + 2] = aw * bz + ax * by - ay * bx + az * bw; out[at + 3] = aw * bw - ax * bx - ay * by - az * bz;
  }
  /** v turned by the quaternion at `q` of Q, written at `at` of `out`. */
  function spin(out, at, Q, q, vx, vy, vz) {
    const x = Q[q], y = Q[q + 1], z = Q[q + 2], w = Q[q + 3], cx = y * vz - z * vy, cy = z * vx - x * vz, cz = x * vy - y * vx;
    out[at] = vx + 2 * (w * cx + y * cz - z * cy); out[at + 1] = vy + 2 * (w * cy + z * cx - x * cz); out[at + 2] = vz + 2 * (w * cz + x * cy - y * cx);
  }
  const damp = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
  /** A spring, one step on: s.x goes to `to` at `rate` radians a second. `settle` is its damping ratio: at 1 it arrives
   * without passing, at 0.2 it swings past and settles in two or three wobbles. s.v is how fast s.x is changing. */
  const spring = (s, to, rate, settle, h) => { s.v += ((to - s.x) * rate * rate - 2 * settle * rate * s.v) * h; s.x += s.v * h; };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const ease = (u) => u * u * (3 - 2 * u);
  const between = (lo, hi) => lo + Math.random() * (hi - lo);

  // ---------- the model file: the part of glTF 2.0 that app/model/pomi.glb uses ----------
  const KNOWN = new Set(['KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_materials_unlit']);
  const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function parse(bytes) {
    const data = new DataView(bytes);
    if (data.getUint32(0, true) !== 0x46546c67 || data.getUint32(4, true) !== 2) throw new Error('not a glb');
    const jsonLength = data.getUint32(12, true), gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
    const binAt = 20 + jsonLength + 8;
    for (const name of gltf.extensionsRequired || []) if (!KNOWN.has(name)) throw new Error(`model needs ${name}`);
    const viewBytes = (index) => { const v = gltf.bufferViews[index]; return new Uint8Array(bytes, binAt + (v.byteOffset || 0), v.byteLength); };
    const floats = (index) => {
      const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView];
      if (a.componentType !== 5126 || v.byteStride) throw new Error('clip data must be packed floats');
      return new Float32Array(bytes.slice(binAt + (v.byteOffset || 0) + (a.byteOffset || 0), binAt + (v.byteOffset || 0) + (a.byteOffset || 0) + a.count * WIDTH[a.type] * 4));
    };
    const attribute = (index) => { const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView]; return { view: a.bufferView, type: a.componentType, normalized: !!a.normalized, stride: v.byteStride || 0, offset: a.byteOffset || 0, count: a.count }; };
    const count = gltf.nodes.length;
    const nodes = gltf.nodes.map((n) => ({ name: n.name || '', children: n.children || [], mesh: n.mesh === undefined ? -1 : n.mesh, skin: n.skin === undefined ? -1 : n.skin, t: n.translation || [0, 0, 0], r: n.rotation || [0, 0, 0, 1], s: n.scale || [1, 1, 1] }));
    // A skin: the joints a mesh bends by, and for each the matrix that takes a vertex to it (her tail's spine, lowest first).
    const skins = (gltf.skins || []).map((s) => ({ joints: s.joints, bind: floats(s.inverseBindMatrices) }));
    if (skins.some((s) => s.joints.length > 8)) throw new Error('too many joints');
    const meshes = gltf.meshes.map((m) => {
      const p = m.primitives[0], material = gltf.materials[p.material], texture = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
      const image = texture.extensions && texture.extensions.EXT_texture_webp ? texture.extensions.EXT_texture_webp.source : texture.source;
      const index = attribute(p.indices);
      if (index.type !== 5123 && index.type !== 5121) throw new Error('indices must be 8 or 16 bit');
      const bent = p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined;
      return { position: attribute(p.attributes.POSITION), uv: attribute(p.attributes.TEXCOORD_0), morph: p.targets && p.targets[0] ? attribute(p.targets[0].POSITION) : null, joints: bent ? attribute(p.attributes.JOINTS_0) : null, weights: bent ? attribute(p.attributes.WEIGHTS_0) : null, index, image };
    });
    const clips = {};
    for (const clip of gltf.animations || []) {
      const channels = clip.channels.map((c) => { const s = clip.samplers[c.sampler]; return { node: c.target.node, path: c.target.path, times: floats(s.input), values: floats(s.output) }; }).filter((c) => c.path !== 'weights');
      clips[clip.name] = { channels, duration: Math.max(...channels.map((c) => c.times[c.times.length - 1])) };
    }
    const images = gltf.images.map((image) => ({ type: image.mimeType, bytes: viewBytes(image.bufferView) }));
    const used = new Set(); for (const m of meshes) for (const a of [m.position, m.uv, m.morph, m.joints, m.weights, m.index]) if (a) used.add(a.view);
    const views = new Map([...used].map((index) => [index, viewBytes(index)]));
    const scene = gltf.scenes[gltf.scene || 0];
    const named = (name) => nodes.findIndex((n) => n.name === name);
    const under = (index, what) => index < 0 ? -1 : [index, ...nodes[index].children].map((i) => nodes[i][what]).find((it) => it >= 0) ?? -1;
    const parts = { root: named('YUI'), leftFoot: named('Left foot'), rightFoot: named('Right foot'), rightPaw: named('Right forepaw'), leftPaw: named('Left forepaw'), head: named('Head'), body: named('Body'), tail: named('Tail'), leftEar: named('Left ear'), rightEar: named('Right ear') };
    if (parts.root < 0 || !clips.Idle || !clips.Asking || !clips.Working) throw new Error('not YUI');
    // spine: the joints her tail bends at ([] in a model whose tail is one stiff piece, which bends by a morph target instead)
    return { count, nodes, meshes, skins, clips, images, views, roots: scene.nodes, parts, tailMesh: under(parts.tail, 'mesh'), spine: (skins[under(parts.tail, 'skin')] || { joints: [] }).joints.slice(1) };
  }
  async function bitmap(image) {
    const blob = new Blob([image.bytes], { type: image.type });
    try { return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
    catch { return await createImageBitmap(blob); }
  }
  /** The parsed model with its pictures decoded, once per downloaded file however many times home is drawn. */
  const models = new WeakMap();
  function modelOf(bytes) {
    if (!models.has(bytes)) models.set(bytes, (async () => { const model = parse(bytes); model.bitmaps = await Promise.all(model.images.map(bitmap)); return model; })());
    return models.get(bytes);
  }

  // ---------- colours from the tokens ----------
  let ink = null;
  /** A CSS colour as premultiplied r g b a (0..1), whatever notation the token uses. */
  function colour(el, token, strength) {
    const value = getComputedStyle(el).getPropertyValue(token).trim();
    if (!ink) { const c = document.createElement('canvas'); c.width = c.height = 1; ink = c.getContext('2d', { willReadFrequently: true }); }
    if (!value || !ink) return [0, 0, 0, 0];
    ink.clearRect(0, 0, 1, 1); ink.fillStyle = 'transparent'; ink.fillStyle = value; ink.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data, alpha = a / 255 * strength;
    return [r / 255 * alpha, g / 255 * alpha, b / 255 * alpha, alpha];
  }

  // ---------- drawing ----------
  const PART_VS = 'attribute vec3 p;attribute vec3 m;attribute vec2 t;uniform mat4 u;uniform float w;varying vec2 v;void main(){v=t;gl_Position=u*vec4(p+m*w,1.);}';
  const PART_FS = 'precision mediump float;varying vec2 v;uniform sampler2D s;void main(){gl_FragColor=vec4(texture2D(s,v).rgb,1.);}';
  // A part that bends: each vertex goes with up to four joints (j), by their weights (k): her tail along its spine, and
  // her head, body, paws and ears where they meet, so a seam bends and never opens. Her eyes' Blink (m, by w) comes first.
  const SKIN_VS = 'attribute vec3 p;attribute vec4 j;attribute vec2 t;attribute vec4 k;attribute vec3 m;uniform mat4 u;uniform mat4 b[8];uniform float w;varying vec2 v;void main(){v=t;gl_Position=u*((b[int(j.x)]*k.x+b[int(j.y)]*k.y+b[int(j.z)]*k.z+b[int(j.w)]*k.w)*vec4(p+m*w,1.));}';
  // A soft oval lying on the floor: the floor itself, and the shadow where Pomi touches it.
  const OVAL_VS = 'attribute vec2 p;uniform mat4 u;uniform vec4 o;varying vec2 v;void main(){v=p;gl_Position=u*vec4(o.x+p.x*o.z,0.,o.y+p.y*o.w,1.);}';
  const OVAL_FS = 'precision mediump float;varying vec2 v;uniform vec4 c;uniform float e;void main(){gl_FragColor=c*(1.-smoothstep(e,1.,length(v)));}';
  function program(gl, vs, fs, attributes) {
    const p = gl.createProgram(), shaders = [];
    try {
      for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(kind);
        shaders.push(s);
        gl.shaderSource(s, text);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader');
        gl.attachShader(p, s);
      }
      attributes.forEach((name, i) => gl.bindAttribLocation(p, i, name));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('program');
      return { p, shaders };
    } catch (error) {
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteProgram(p);
      throw error;
    }
  }
  /** Everything the graphics card holds for one canvas. */
  function upload(gl, model, el, propKind) {
    const part = program(gl, PART_VS, PART_FS, ['p', 'm', 't']), oval = program(gl, OVAL_VS, OVAL_FS, ['p']);
    let skin = null; try { skin = program(gl, SKIN_VS, PART_FS, ['p', 'j', 't', 'k', 'm']); } catch { /* a graphics card that cannot bend her draws each part stiff, on its pivot */ }
    const buffers = new Map();
    const indexViews = new Set(model.meshes.map((m) => m.index.view));
    for (const [index, bytes] of model.views) {
      const kind = indexViews.has(index) ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER, buffer = gl.createBuffer();
      gl.bindBuffer(kind, buffer); gl.bufferData(kind, bytes, gl.STATIC_DRAW); buffers.set(index, buffer);
    }
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    const power = (n) => (n & (n - 1)) === 0;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const textures = model.bitmaps.map((picture) => {
      const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (power(picture.width) && power(picture.height)) {
        gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        // A part's picture is wrapped round it like a map round a globe, and her nose sits at her head's front pole: there
        // a pixel covers many columns of the picture and few rows. Read as if it covered as much both ways, her nose and
        // what is round it come out of a small, blurred copy of the picture; sixteen samples along the columns keep it sharp.
        if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return texture;
    });
    const at = (prog, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(prog.p, name)]));
    const item = propKind && uploadItem(gl, el, propKind);
    return { part, skin, oval, buffers, quad, textures, item, partAt: at(part, ['u', 'w', 's']), skinAt: skin && at(skin, ['u', 'b', 's', 'w']), ovalAt: at(oval, ['u', 'o', 'c', 'e']),
      free() {
        for (const b of buffers.values()) gl.deleteBuffer(b);
        gl.deleteBuffer(quad); for (const t of textures) gl.deleteTexture(t);
        if (item) item.free();
        for (const prog of [part, skin, oval]) if (prog) { for (const s of prog.shaders) gl.deleteShader(s); gl.deleteProgram(prog.p); }
      } };
  }

  // Envelope texture: front on the left, back and edges on the right.
  function stationery() {
    const [w, h, d] = [0.34, 0.24, 0.022];
    // Front face (z=+d), back face (z=-d), and 4 thin edges
    const pos = new Float32Array([
      // Front (0..3)
      -w, -h,  d,   w, -h,  d,   w,  h,  d,  -w,  h,  d,
      // Back (4..7)
       w, -h, -d,  -w, -h, -d,  -w,  h, -d,   w,  h, -d,
      // Top (8..11)
      -w,  h,  d,   w,  h,  d,   w,  h, -d,  -w,  h, -d,
      // Bottom (12..15)
      -w, -h, -d,   w, -h, -d,   w, -h,  d,  -w, -h,  d,
      // Right (16..19)
       w, -h,  d,   w, -h, -d,   w,  h, -d,   w,  h,  d,
      // Left (20..23)
      -w, -h, -d,  -w, -h,  d,  -w,  h,  d,  -w,  h, -d,
    ]);
    const uv = new Float32Array([
      0.01, 0.99,  0.49, 0.99,  0.49, 0.01,  0.01, 0.01,
      0.52, 0.98,  0.98, 0.98,  0.98, 0.02,  0.52, 0.02,
      0.60, 0.20,  0.90, 0.20,  0.90, 0.10,  0.60, 0.10,
      0.60, 0.90,  0.90, 0.90,  0.90, 0.80,  0.60, 0.80,
      0.85, 0.80,  0.95, 0.80,  0.95, 0.20,  0.85, 0.20,
      0.55, 0.80,  0.65, 0.80,  0.65, 0.20,  0.55, 0.20,
    ]);
    const idx = new Uint16Array([
      0, 1, 2, 0, 2, 3,    4, 5, 6, 4, 6, 7,
      8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15,
      16, 17, 18, 16, 18, 19, 20, 21, 22, 20, 22, 23,
    ]);
    return { pos, uv, idx };
  }

  function envelope(ctx, token) {
    const paper = ctx.createLinearGradient(0, 0, 0, 256);
    paper.addColorStop(0, token('--on-fill'));
    paper.addColorStop(1, token('--butter'));
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = token('--scrim');
    ctx.lineWidth = 3;
    ctx.strokeRect(268, 12, 232, 232);
    ctx.beginPath();
    ctx.moveTo(0, 256); ctx.lineTo(128, 120); ctx.lineTo(256, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(128, 144); ctx.lineTo(256, 0);
    ctx.fill(); ctx.stroke();
    const seal = ctx.createRadialGradient(118, 128, 4, 128, 140, 34);
    seal.addColorStop(0, token('--butter'));
    seal.addColorStop(0.65, token('--star'));
    seal.addColorStop(1, token('--butter-ink'));
    ctx.fillStyle = seal;
    ctx.beginPath(); ctx.arc(128, 140, 32, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = token('--on-fill');
    ctx.beginPath(); ctx.arc(128, 140, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = token('--on-fill');
    ctx.translate(110, 122);
    ctx.scale(1.5, 1.5);
    ctx.fill(new Path2D(SPARK));
  }

  // The keepsakes are single meshes with a soft key light, warm bounce and a fine nap in object space.
  // The seams, turn of the spine, veins and the lip of the pot keep their depth throughout the hand-off.
  const TOY_VS = `
    attribute vec3 p, normal, tint;
    uniform mat4 u, model;
    varying vec3 n, pigment, local;
    void main() {
      gl_Position = u * vec4(p, 1.);
      n = normalize(mat3(model) * normal);
      pigment = tint;
      local = p;
    }`;
  const TOY_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec3 n, pigment, local;
    uniform vec2 grip;
    void main() {
      vec3 face = normalize(n);
      float light = dot(face, vec3(-.48, .73, .48));
      float gloss = pow(max(0., dot(face, vec3(-.28, .50, .82))), 21.);
      float edge = pow(1. - abs(face.z), 3.);
      vec3 grain = fract(floor(local * 255.) * vec3(.1031, .1030, .0973));
      grain += dot(grain, grain.yxz + 33.33);
      float fibre = fract((grain.x + grain.y) * grain.z) - .5;
      vec3 shade = mix(vec3(.68, .59, .62), vec3(1.06, 1.055, 1.04), smoothstep(-.70, .87, light));
      float paw = length(vec2(abs(local.x) - .235, local.y - grip.y));
      shade *= 1. - .23 * grip.x * (1. - smoothstep(.035, .13, paw));
      gl_FragColor = vec4(pigment * shade + .10 * gloss + .065 * edge + .042 * fibre, 1.);
    }`;

  // One indexed mesh per gift or furnished room. A closed surface wraps at 2π, an open
  // patch spans [0, 1]. Rooms also carry a fourth pigment component for the material.
  function sculpture(materials = false) {
    const vertices = [], indices = [];
    const stride = materials ? 10 : 9;

    // Join successive rings and derive smooth normals across the seam. The optional fourth
    // coordinate is how much skylight reaches a point, e.g. under the rim or at a leaf's root.
    function surface(tint, point, columns = 32, rows = 16, open = false) {
      const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const width = open ? columns + 1 : columns;
      if (vertices.length / stride + width * (rows + 1) > 65535) throw new RangeError('mesh');
      for (let j = 0; j <= rows; j++) {
        const t = clamp(j / rows, 0.0001, 0.9999);
        const start = vertices.length / stride;
        for (let i = 0; i < width; i++) {
          const angle = open ? i / columns : 2 * Math.PI * i / columns;
          const [x, y, z, shade = 1] = point(angle, t);
          const [ax, ay, az] = delta(point(angle + 0.001, t), point(angle - 0.001, t));
          const [bx, by, bz] = delta(point(angle, t + 0.00005), point(angle, t - 0.00005));
          vertices.push(x, y, z, ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx,
            tint[0] * shade, tint[1] * shade, tint[2] * shade);
          if (materials) vertices.push(tint[3] || 0);
          if (j && i < columns) {
            const here = start + i, next = start + (i + 1) % width;
            indices.push(here - width, next - width, next, here - width, next, here);
          }
        }
      }
    }

    // A stuffed oval becomes a padded rectangle as its squareness increases.
    const pillow = (tone, x, y, z, w, h, d, square = 2, count = 20) => {
      const radius = (a) => (Math.abs(Math.sin(a)) ** square + Math.abs(Math.cos(a)) ** square) ** (-1 / square);
      surface(tone, (a, t) => {
        const latitude = Math.PI * (t - 0.5);
        const r = radius(a) * Math.cos(latitude) * radius(latitude);
        return [x + w * r * Math.cos(a), y + h * r * Math.sin(a), z + d * radius(latitude) * Math.sin(latitude)];
      }, count, count / 2);
    };
    function finish() {
      return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
    }
    return { surface, pillow, finish };
  }

  function keepsakeMesh(el, book) {
    const { surface, pillow, finish } = sculpture();
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const dye = (name) => colour(el, name, 1).slice(0, 3);
    const milk = dye('--on-fill'), honey = dye('--star'), berry = dye('--danger');
    const cocoa = mix(dye('--butter-ink'), berry, 0.24);
    const cream = mix(milk, mix(honey, berry, 0.27), 0.21);
    const gold = mix(honey, cream, 0.36);
    const violet = mix(dye('--a'), mix(milk, cream, 0.44), 0.59);
    const sage = mix(mix(dye('--ok'), violet, 0.23), cream, 0.34);
    if (book) {
      const plum = mix(violet, cocoa, 0.23);
      // Cream paper between two overhanging covers, a cylindrical binding and a silk bookmark.
      pillow(cream, 0, 0, 0, 0.212, 0.242, 0.058, 9, 40);
      for (const z of [-0.024, 0.012]) pillow(mix(gold, cream, 0.38), 0, 0, z, 0.214, 0.244, 0.004, 9);
      for (const z of [-0.069, 0.069]) pillow(violet, 0, 0, z, 0.238, 0.27, 0.029, 7, 48);
      pillow(plum, -0.186, 0, 0, 0.056, 0.273, 0.108, 4, 32);
      for (const y of [-0.183, 0.183]) pillow(gold, -0.186, y, 0, 0.056, 0.012, 0.11, 3);
      pillow(mix(berry, cream, 0.43), 0.103, -0.255, 0.039, 0.034, 0.068, 0.009, 5);
      const thread = mix(gold, milk, 0.48);
      for (let i = 0; i < 8; i++) {
        for (const y of [-0.223, 0.223]) pillow(thread, -0.105 + i * 0.039, y, 0.097, 0.013, 0.005, 0.004, 2, 8);
      }
      for (let i = -5; i <= 5; i++) pillow(thread, 0.193, 0.039 * i, 0.097, 0.005, 0.013, 0.004, 2, 8);
      // A plump four-point clasp echoing the star on Pomi's chest.
      pillow(plum, 0.039, -0.003, 0.098, 0.114, 0.114, 0.013);
      pillow(cream, 0.039, 0, 0.104, 0.106, 0.106, 0.019);
      surface(gold, (a, t) => {
        const r = (0.068 + 0.020 * Math.cos(4 * a) + 0.005 * Math.cos(8 * a)) * Math.sin(Math.PI * t);
        return [0.039 + r * Math.cos(a), r * Math.sin(a), 0.124 - 0.034 * Math.cos(Math.PI * t)];
      }, 40);
    } else {
      // A turned clay pot. Each ring gives height, radius, ambient light.
      const turnClay = (tone, profile) => surface(tone, (a, t) => {
        const at = t * (profile.length - 1), index = Math.floor(at);
        const [y, r, shade] = mix(profile[index], profile[index + 1], at - index);
        return [Math.sin(a) * r, y, Math.cos(a) * r, shade];
      }, 40, profile.length - 1);
      turnClay(cream, [
        [-0.29, 0, 0.6], [-0.29, 0.114, 0.68], [-0.283, 0.154, 0.84],
        [-0.262, 0.187, 0.94], [-0.218, 0.213, 1], [-0.161, 0.223, 1],
        [-0.104, 0.223, 0.98], [-0.074, 0.216, 0.78], [-0.058, 0.21, 0.64],
      ]);
      turnClay(gold, [[-0.09, 0.214, 0.7], [-0.083, 0.226, 1], [-0.065, 0.228, 0.94], [-0.057, 0.209, 0.76]]);
      turnClay(cream, [
        [-0.067, 0.208, 0.7], [-0.063, 0.232, 0.96], [-0.05, 0.243, 1],
        [-0.034, 0.243, 1], [-0.019, 0.23, 1], [-0.014, 0.205, 1],
        [-0.018, 0.19, 0.87], [-0.038, 0.183, 0.59],
      ]);
      pillow(mix(cocoa, gold, 0.28), 0, -0.045, 0, 0.192, 0.032, 0.192);
      // A little gilded acorn pressed into the side.
      pillow(gold, 0, -0.18, 0.218, 0.047, 0.056, 0.023);
      pillow(mix(cocoa, gold, 0.67), 0, -0.144, 0.22, 0.058, 0.025, 0.031, 2.7);
      pillow(gold, 0, -0.12, 0.223, 0.011, 0.021, 0.014);
      pillow(milk, -0.018, -0.184, 0.24, 0.008, 0.013, 0.004);
      // Leaves taper along an arch and cup around a folded centre vein.
      const leaf = (color, dx, dy, dz, width, arch) => surface(color, (a, t) => {
        const u = 0.5 - 0.5 * Math.cos(Math.PI * t);
        const r = width * Math.sin(Math.PI * t) * (0.7 + 0.5 * u);
        const across = Math.sin(a) * r / Math.hypot(dx, dy);
        const fold = 0.5 * Math.cos(a) - 0.13 * Math.exp(-32 * Math.sin(a) ** 2);
        return [dx * u + dy * across, -0.02 + dy * u + arch * Math.sin(Math.PI * u) - dx * across,
          dz * u + r * fold, 0.66 + 0.37 * ease(u)];
      }, 28, 20);
      leaf(mix(sage, gold, 0.12), -0.062, 0.323, 0.034, 0.095, 0.013);
      leaf(sage, 0.249, 0.226, 0.079, 0.108, 0.033);
      leaf(mix(sage, cream, 0.15), -0.246, 0.154, 0.081, 0.093, 0.041);
      leaf(mix(sage, gold, 0.18), 0.106, 0.115, 0.176, 0.066, 0.025);
      pillow(cream, -0.124, 0.01, 0.066, 0.036, 0.035, 0.034);
      pillow(gold, -0.079, -0.002, 0.122, 0.021, 0.025, 0.021);
    }
    return finish();
  }

  function uploadKeepsake(gl, el, kind) {
    const mesh = keepsakeMesh(el, kind === 'diary_book');
    const count = mesh.indices.length;
    const { p, shaders } = program(gl, TOY_VS, TOY_FS, ['p', 'normal', 'tint']);
    const u = gl.getUniformLocation(p, 'u'), model = gl.getUniformLocation(p, 'model');
    const contact = gl.getUniformLocation(p, 'grip');
    const vertex = gl.createBuffer(), index = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    return {
      draw(mvp, transform, grip) {
        gl.useProgram(p);
        gl.uniformMatrix4fv(u, false, mvp);
        gl.uniformMatrix4fv(model, false, transform);
        gl.uniform2f(contact, grip, kind === 'diary_book' ? -0.08 : -0.12);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
        for (let i = 0; i < 3; i++) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, 12 * i);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      },
      free() {
        gl.deleteBuffer(vertex); gl.deleteBuffer(index);
        for (const shader of shaders) gl.deleteShader(shader);
        gl.deleteProgram(p);
      },
    };
  }

  function uploadItem(gl, el, kind) {
    if (kind !== 'letter') return uploadKeepsake(gl, el, kind);
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 512; texCanvas.height = 256;
    const ctx = texCanvas.getContext('2d');
    if (!ctx) throw new Error('texture');
    const style = getComputedStyle(el);
    const token = (name) => style.getPropertyValue(name).trim();
    const { pos, uv, idx } = stationery();
    envelope(ctx, token);
    const posBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    const uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    const idxBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return {
      posBuf, uvBuf, idxBuf, tex, count: idx.length,
      free() {
        gl.deleteBuffer(posBuf); gl.deleteBuffer(uvBuf); gl.deleteBuffer(idxBuf); gl.deleteTexture(tex);
      },
    };
  }

  // ---------- the flat props: tokens in CSS (yx-pomi-prop, yx-pomi-mark in app/system.css), placed here ----------
  const SPARK = 'M12 0C12.9 7.2 16.8 11.1 24 12C16.8 12.9 12.9 16.8 12 24C11.1 16.8 7.2 12.9 0 12C7.2 11.1 11.1 7.2 12 0Z';
  function layer(kind, marks) {
    const box = document.createElement('div');
    box.className = 'yx-pomi-prop'; box.setAttribute('data-prop', kind); box.setAttribute('aria-hidden', 'true');
    for (const [name, x, y, size] of marks) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'yx-pomi-mark'); svg.setAttribute('data-mark', name); path.setAttribute('d', SPARK);
      svg.style.setProperty('--mark-x', `${x}%`); svg.style.setProperty('--mark-y', `${y}%`); svg.style.setProperty('--mark-size', `${size}px`);
      svg.append(path); box.append(svg);
    }
    return box;
  }

  /**
   * The stage in `el`, drawing the model in `bytes`. Resolves once the first frame is on screen; rejects when this
   * browser cannot draw it, with `el` left as it was.
   */
  async function start(el, bytes, options = {}) {
    const model = await modelOf(bytes);
    if (options.disposed?.()) return null;
    const canvas = document.createElement('canvas');
    canvas.className = 'yx-pomi-gl'; canvas.setAttribute('aria-hidden', 'true');
    const settings = { alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' };
    const gl = canvas.getContext('webgl', settings) || canvas.getContext('experimental-webgl', settings);
    if (!gl) throw new Error('no webgl');
    const deliverMode = options.mode === 'deliver';
    const book = options.prop === 'diary_book';
    const keepsake = book || options.prop === 'founder_plant';
    const ornament = !deliverMode && options.founder === true;
    const propKind = deliverMode ? (keepsake ? options.prop : 'letter') : (ornament ? 'founder_plant' : null);
    let gpu = upload(gl, model, el, propKind);
    let room = null, layout = null, roomRenderer = null;
    function setRoom(scene, renderer) {
      if (gone || deliverMode) return;
      layout = scene;
      roomRenderer = renderer;
      if (lost) return;
      room?.free();
      room = null;
      if (scene) {
        try { room = renderer.create(gl, scene, program, (token) => colour(el, token, 1), sculpture(true)); }
        catch { /* The original portrait stage stays live on smaller GPUs. */ }
      }
      el.toggleAttribute('data-furnished', !!room);
      measure();
      if (!running()) draw();
      return !!room;
    }
    const back = layer('back', [['star', 16, 14, 14], ['star', 79, 9, 20], ['dot', 68, 36, 10], ['dot', 26, 40, 8]]);
    const front = layer('front', [['star', 12, 80, 18], ['dot', 86, ornament ? 57 : 86, 10]]);
    // the "z"s over her head while she sleeps (shown by data-asleep on the stage; draw() keeps them at her head)
    const zzz = document.createElement('div');
    zzz.className = 'yx-pomi-prop'; zzz.setAttribute('data-prop', 'zzz'); zzz.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) { const z = document.createElement('span'); z.className = 'yx-pomi-z'; z.textContent = 'z'; zzz.append(z); }

    // ---- pose: where each part is now, where the clips and the walk want it, and what is drawn (now, and what the springs add) ----
    const n = model.count, { root, leftFoot, rightFoot, rightPaw, leftPaw, head, body, tail, leftEar, rightEar } = model.parts, spine = model.spine;
    const rest = { T: new Float32Array(n * 3), R: new Float32Array(n * 4), S: new Float32Array(n * 3) };
    model.nodes.forEach((node, i) => { rest.T.set(node.t, i * 3); rest.R.set(node.r, i * 4); rest.S.set(node.s, i * 3); });
    const pose3 = () => ({ T: new Float32Array(rest.T), R: new Float32Array(rest.R), S: new Float32Array(rest.S) });
    const want = pose3(), now = pose3(), out = pose3();
    const world = model.nodes.map(() => new Float32Array(16)), local = new Float32Array(16), mvp = new Float32Array(16), camera = new Float32Array(16), bent = new Float32Array(16 * 8);
    const walkOnly = new Set([root, leftFoot, rightFoot]);   // the Working clip's own steps are replaced by ours
    const order = []; (function down(i) { for (const child of model.nodes[i].children) { order.push(child, i); down(child); } })(root);   // each part of her after the part it hangs on

    function sample(clip, time, skip) {
      for (const channel of clip.channels) {
        if (skip && skip.has(channel.node)) continue;
        const times = channel.times, last = times.length - 1;
        let lo = 0, hi = last;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= time) lo = mid; else hi = mid - 1; }
        const next = Math.min(lo + 1, last), span = times[next] - times[lo], f = span > 0 ? clamp((time - times[lo]) / span, 0, 1) : 0;
        const width = channel.path === 'rotation' ? 4 : 3, to = channel.path === 'rotation' ? want.R : channel.path === 'scale' ? want.S : want.T;
        const values = channel.values, a = lo * width, b = next * width, o = channel.node * width;
        if (width === 4) {
          const sign = values[a] * values[b] + values[a + 1] * values[b + 1] + values[a + 2] * values[b + 2] + values[a + 3] * values[b + 3] < 0 ? -1 : 1;
          let x = values[a] + (values[b] * sign - values[a]) * f, y = values[a + 1] + (values[b + 1] * sign - values[a + 1]) * f, z = values[a + 2] + (values[b + 2] * sign - values[a + 2]) * f, w = values[a + 3] + (values[b + 3] * sign - values[a + 3]) * f;
          const length = Math.hypot(x, y, z, w) || 1;
          to[o] = x / length; to[o + 1] = y / length; to[o + 2] = z / length; to[o + 3] = w / length;
        } else for (let k = 0; k < 3; k++) to[o + k] = values[a + k] + (values[b + k] - values[a + k]) * f;
      }
    }

    // ---- what hangs on a spring: a weight a little way from a part's pivot, which the part points at ----
    // hang(part, where the weight is from the pivot, how fast it swings (radians a second), how soon it settles (damping
    // ratio), how far it may swing from where the clip has the part (radians)). The weight is carried in the room, so
    // it is left behind when she starts, hops or turns, and goes on when she stops. An ear's and a paw's weight is out
    // to its side, so a hop moves it too.
    const hung = []; let hangs = 0;
    const hang = (part, x, y, z, rate, settle, cone, kind) => { if (part >= 0) hung[part] = { at: hangs++ * 3, x, y, z, length: Math.hypot(x, y, z), rate, settle, cos: Math.cos(cone), sin: Math.sin(cone), kind }; };
    hang(head, 0, 0, 0, 24, 0.5, 0, 'bob');                 // her head only sinks and rises a little on her body (0.05 down, 0.03 up)
    hang(tail, 0, 0, 0, 13, 0.25, 0, 'long');                // and her tail only gets shorter and longer: left behind as she leaves the floor, still coming down after she lands
    hang(leftEar, -0.17, 0.21, 0, 40, 0.45, 0.3); hang(rightEar, 0.17, 0.21, 0, 40, 0.45, 0.3);
    hang(leftPaw, -0.42, -0.04, 0.03, 22, 0.4, 0.35); hang(rightPaw, 0.42, -0.04, 0.03, 22, 0.4, 0.35);
    // Her tail has one weight, well up it, hung from its lowest joint. How far that weight is out to her side and to her
    // back (swayed, kept for the last half second) is handed up the spine: each joint takes it LAG steps after the one
    // below and bends a little more by it, so a swing runs up her tail as a wave and its tip is the last to arrive.
    // (One weight and a delay, not a weight a joint: a chain of loose springs feeds on itself and never comes to rest.)
    if (spine.length > 2) { const up = [0, 0, 0]; for (const joint of spine.slice(1, 3)) for (let k = 0; k < 3; k++) up[k] += rest.T[joint * 3 + k]; hang(spine[0], up[0], up[1], up[2], 9, 0.2, 0.35, 'tail'); }
    const LAG = 11, swayed = new Float32Array(256); let swayAt = 0;
    const mass = new Float32Array(hangs * 3), going = new Float32Array(hangs * 3), aim = new Float32Array(hangs * 3);   // each weight in the room, how fast it goes, and where the clip had it a step ago
    const place = new Float32Array(n * 3), facing = new Float32Array(n * 4);     // each part's pivot and the way it faces, in her own frame
    const at3 = new Float32Array(3), to3 = new Float32Array(3), rootQ = new Float32Array([0, 0, 0, 1]), backQ = new Float32Array(4), rootP = new Float32Array(3);
    // her hips: what her body bows, twists and sways about, a little above and in front of its pivot (low in her belly),
    // so a bow keeps her belly off the floor
    const HIP = body >= 0 ? [rest.T[body * 3], rest.T[body * 3 + 1] + 0.08, rest.T[body * 3 + 2] + 0.1] : [0, 0, 0], hipQ = new Float32Array(4);

    // ---- what she is doing ----
    const hideFloor = options.hideFloor === true || deliverMode;
    const hideProps = options.hideProps === true || deliverMode;
    const onDeliverEvent = typeof options.onDeliverEvent === 'function' ? options.onDeliverEvent : null;
    let deliverSide = options.fromSide === 1 ? 1 : -1;
    const prop = { show: ornament, x: 0, y: 0.29 * 1.25, z: -0.25, rx: 0, ry: -0.15, rz: 0, s: 1.25 };
    const holdHeight = book ? 0.342 : 0.325;
    let grip = 0;
    const propMat = new Float32Array(16), propLocal = new Float32Array(16), propQ = new Float32Array(4), propT = new Float32Array(3), propS = new Float32Array([1, 1, 1]);
    let deliverWaiting = false;
    let state = options.state === 'working' || options.state === 'asking' ? options.state : 'idle';
    const liveliness = [1, 0.5, 0.75, 1, 1.5, 2.1];
    const level = (value) => value >= 1 && value <= 5 ? Math.round(value) : 0;
    let bond = level(options.bond), knot = options.knot;
    let stay = options.stay === true;       // she keeps to the middle, facing the person (the profile's memories stand around her)
    let x = 0, speedWanted = 0, heading = 1, yawWanted = 0, walking = false, walk = 0, phase = 0, spinning = false;
    let hop = 0, rise = 0, squashWanted = 1, leanWanted = 0, waveWanted = 0, waveAt = 0;
    // her pace, the way she faces, how tall she is (1: as she is), how far she leans the way she goes, her wave, and how far her head is turned ahead of her
    const speed = { x: 0, v: 0 }, yaw = { x: 0, v: 0 }, squash = { x: 1, v: 0 }, lean = { x: 0, v: 0 }, wave = { x: 0, v: 0 }, ahead = { x: 0, v: 0 };
    let gazeOn = false, gazeX = 0, gazeY = 0, petting = false, petAt = 0;
    const gazeYaw = { x: 0, v: 0 }, gazePitch = { x: 0, v: 0 }, petBlend = { x: 0, v: 0 };
    let blink = 0, blinkIn = between(1.2, 2.6), blinkAt = -1, blinkAgain = false;
    // Small things she does where she stands, each 0 at rest and sprung to what a step asks for: her head tilts, turns and
    // nods, her tail wags, her ears flick, both paws go up, she dozes; her body bows, twists and sways from her hips; each
    // paw goes up (lUp, rUp) and round to her front (lFwd, rFwd) on its own; her eyes shut; her tail curls over her as she
    // sleeps. They are added over whichever clip plays, and her poses (POSES, below) are made of them.
    // (each with how fast it is taken and how soon it settles: a tilt swings a little past, a doze only sinks, eyes shut at once)
    const FIDGETS = { tilt: [14, 0.5], peer: [13, 0.55], nod: [16, 0.5], wag: [9, 1], perk: [28, 0.4], cheer: [17, 0.6], doze: [3, 1],
      bow: [10, 0.6], twist: [9, 0.55], sway: [10, 0.5], lUp: [17, 0.55], rUp: [17, 0.55], lFwd: [15, 0.6], rFwd: [15, 0.6], shut: [30, 1], curl: [4, 1] };
    const fid = {}, fidWanted = {}; for (const k in FIDGETS) { fid[k] = { x: 0, v: 0 }; fidWanted[k] = 0; }
    let fidAt = 0, bend = 0, long = 0, owed = 0, calm = 0, fresh = true;
    // Left alone she falls asleep: `quiet` is how long she has been idle with nobody pressing her or anything new to do;
    // at night (22:00 to 6:00 by the device's clock) she is sleepy sooner.
    let asleep = false, quiet = 0;
    const CURL = [0, 0.06, 0.16, 0.3, 0.38, 0.42];      // how far each joint of her tail bends forward as it curls over her (radians)
    const sleepy = () => { const hour = new Date().getHours(); return hour >= 22 || hour < 6 ? 25 : 75; };
    const was = { x: 0, y: 0, lift: 0, yaw: 0, felt: 0, roll: 0, lean: 0, tall: 1 }, is = { ...was };     // the whole of her, a frame ago and now (lift, felt: her height and her turn as her weights feel them)
    let idleAt = 0, askAt = 0, look = 0, asked = false, strolled = false, side = Math.random() < 0.5 ? -1 : 1;
    let width = 0, height = 0, reach = 1.2, floorWide = 2.4, firstPose = true, warm = 0, slid = '', stood = NaN;
    const moved = typeof options.onMove === 'function' ? options.onMove : null;
    const still = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
    let tints = null;

    // A short script: each step runs until it says it is done. A new state, or a tap, starts a new script.
    let steps = [];
    const wait = (seconds) => ({ run(dt) { return (seconds -= dt) <= 0; } });
    /** She turns to face `to`: her eyes shut for an instant on a wide turn, as eyes do. */
    const turnTo = (to) => { if (Math.abs(to - yaw.x) > 0.4 && blinkAt < 0) blinkAt = 0; yawWanted = to; };
    const face = (to) => ({ run() { turnTo(to); return true; } });
    const go = (to, pace) => { let t = 0; return {
      begin() { heading = to < x ? -1 : 1; turnTo(heading * WALK_YAW); },
      run(dt) {
        if ((t += dt) < 0.16) { const u = ease(t / 0.16); squashWanted = 1 - 0.07 * u; leanWanted = -heading * 0.06 * u; return false; }   // first she sinks and leans back from where she means to go
        const left = (clamp(to, -reach, reach) - x) * heading;
        squashWanted = 1; leanWanted = 0;
        if (left <= 0.015) { speedWanted = 0; walking = false; return true; }      // her pace is a spring: she eases to a stop, and her weight goes on a little
        walking = true; speedWanted = Math.min(pace, 0.14 + left * 3.2); return false;
      },
    }; };
    /** A hop `high`: a crouch, off the floor (how she flies and lands is worked out with the springs), and a hold.
     * `quick` is a tap's hop, which must not keep the person waiting. `arms` are small poses to take as she leaves the
     * floor, the other way first while she crouches ({ cheer: 1 }: paws down, then up). */
    const jump = (high, quick, arms) => { let t = 0, off = false; const crouch = quick ? 0.1 : 0.18; return { run(dt) {
      t += dt;
      if (t < crouch) { const u = ease(t / crouch); squashWanted = 1 - (quick ? 0.12 : 0.16) * u; for (const k in arms) fidWanted[k] = -0.25 * arms[k] * u; return false; }
      if (!off) { off = true; rise = Math.sqrt(2 * GRAVITY * high); squashWanted = 1; Object.assign(fidWanted, arms); }
      return hop <= 0 && rise <= 0 && t - crouch > 2 * Math.sqrt(2 * high / GRAVITY) + (quick ? 0.1 : 0.3);
    } }; };
    /** Hello: her paw dips, goes up beside her cheek and waves, her head leaning to it, and comes down. */
    const hello = () => { let t = 0; return { begin() { waveAt = 0; }, run(dt) {
      t += dt; waveWanted = t < 0.1 ? -0.2 : t < 1 ? 1 : 0; fidWanted.tilt = t > 0.1 && t < 1 ? -0.1 : 0;
      return t >= 1.3;
    } }; };
    /** Once round on the spot, ending the way she started: she winds up the other way and sinks, spins long and thin,
     * swings a little past and comes back. */
    const twirl = () => { let t = 0, from = 0, a = NaN; return { begin() { from = yawWanted; }, run(dt) {
      if ((t += dt) < 0.22) { yawWanted = from - 0.55; squashWanted = 1 - 0.13 * ease(t / 0.22); return false; }
      const u = (t - 0.22) / 0.46, b = from + 2 * Math.PI;
      if (a !== a) { a = yaw.x; if (blinkAt < 0) blinkAt = 0; }
      if (u < 1) {       // from where she wound up to, all the way round, still turning as she arrives: her turn's own spring takes it from there
        spinning = true; squashWanted = 1.07; yawWanted = b;
        yaw.x = a * (2 * u * u * u - 3 * u * u + 1) + b * (3 * u * u - 2 * u * u * u) + 2.6 * (u * u * u - u * u);
        yaw.v = ((b - a) * 6 * u * (1 - u) + 2.6 * (3 * u * u - 2 * u)) / 0.46; return false;
      }
      spinning = false; squashWanted = 1;
      if (u < 1.8) return false;
      yaw.x -= 2 * Math.PI; was.yaw -= 2 * Math.PI; yawWanted = from; return true;
    } }; };
    /** Hold a small pose for a while, then let it go: fidget({ tilt: 0.3 }, 1.4). */
    const fidget = (to, seconds) => ({ begin() { Object.assign(fidWanted, to); }, run(dt) { if ((seconds -= dt) > 0) return false; for (const k in to) fidWanted[k] = 0; return true; } });
    /** A pose in beats: each [seconds, { what: how far }] is taken up as its beat starts and kept until a later beat
     * changes it (`tall` is her height over 1); when the last beat ends, everything it named goes back to rest. Its
     * first beat is the move the other way that readies the pose. `also(t)` runs on every frame between (a bounce, a
     * tap of a paw). */
    const beats = (list, also) => {
      let t = 0, at = -1;
      const total = list.reduce((s, [d]) => s + d, 0), named = new Set(list.flatMap(([, to]) => Object.keys(to)));
      const take = (to) => { for (const k in to) if (k === 'tall') squashWanted = 1 + to[k]; else fidWanted[k] = to[k]; };
      return { run(dt) {
        t += dt; let i = 0, end = list[0][0];
        while (i < list.length - 1 && t >= end) end += list[++i][0];
        while (at < i) take(list[++at][1]);           // every beat on the way, in order, however long a frame was
        if (t >= total) { for (const k of named) if (k === 'tall') squashWanted = 1; else fidWanted[k] = 0; return true; }
        if (also) also(t);
        return false;
      } };
    };
    const either = () => (Math.random() < 0.5 ? -1 : 1);
    /** Her poses, each a short script (the profile's lines and a tap name them; the idle fidgets and her work use them).
     * Signs: tilt and sway lean her to the viewer's left; lUp and rUp raise the paw on the viewer's left and right. */
    const POSES = {
      // a bow (꾸벅): up a little first, then forward from her hips, head down and eyes shut, paws in front; held; up, a little past
      bow: () => [beats([
        [0.16, { tall: 0.03, nod: -0.06 }],
        [0.75, { tall: 0, bow: 0.3, nod: 0.22, lFwd: 0.5, rFwd: 0.5, lUp: -0.3, rUp: -0.3, shut: 1 }],
        [0.45, { bow: -0.03, nod: -0.04, lFwd: 0, rFwd: 0, lUp: 0, rUp: 0, shut: 0 }],
      ])],
      // shy (부끄): her paws come up by her cheeks, eyes shut, head down and to one side, and she sways, half turned away
      shy: () => { const w = either(); return [beats([
        [0.14, { tall: -0.03, lUp: -0.12, rUp: -0.12 }],
        [0.55, { tall: 0, lUp: 0.6, rUp: 0.6, lFwd: 0.95, rFwd: 0.95, nod: 0.16, tilt: 0.14 * w, twist: 0.16 * w, shut: 1 }],
        [0.5, { twist: -0.1 * w, tilt: 0.06 * w }],
        [0.5, { twist: 0.14 * w, tilt: 0.16 * w }],
        [0.45, { twist: 0, tilt: 0.08 * w, shut: 0 }],
      ])]; },
      // thinking (음…): a paw up at her cheek, her head to that side, leaning back a little; the paw taps twice
      think: () => [beats([
        [0.15, { rUp: -0.15, nod: 0.05 }],
        [2, { rUp: 0.72, rFwd: 0.85, tilt: -0.17, nod: -0.1, sway: 0.04 }],
        [0.3, {}],
      ], (t) => { if (t > 0.9 && t < 1.6) fidWanted.rUp = 0.72 + 0.08 * Math.sin((t - 0.9) * 18); })],
      // a stretch (기지개): down first, then tall, leaning back with her head back and eyes shut, both paws up and out
      // (her paws are short: higher than this they go behind her cheeks); a shake of her ears after
      stretch: () => [beats([
        [0.24, { tall: -0.08, lUp: -0.2, rUp: -0.2, nod: 0.06 }],
        [0.85, { tall: 0.1, lUp: 0.9, rUp: 0.9, lFwd: -0.3, rFwd: -0.3, nod: -0.24, bow: -0.1, shut: 1, perk: 0.6 }],
        [0.35, { tall: 0, lUp: 0, rUp: 0, lFwd: 0, rFwd: 0, nod: 0.04, bow: 0, shut: 0, perk: 0 }],
      ]), fidget({ perk: 1 }, 0.18), wait(0.08), fidget({ perk: 1 }, 0.18)],
      // a little dance (룰루): she sways side to side, the paw on the side she leans to goes up, a bounce on every beat, her tail wagging
      dance: () => {
        const w = either(), list = [];
        for (let i = 0; i < 6; i++) { const s = i % 2 ? -w : w; list.push([0.38, { sway: 0.11 * s, tilt: 0.08 * s, lUp: s > 0 ? 0.95 : 0.05, rUp: s < 0 ? 0.95 : 0.05, wag: 1 }]); }
        list.push([0.3, { sway: 0, tilt: 0, lUp: 0, rUp: 0, wag: 0 }]);
        return [beats(list, (t) => { squashWanted = t < 6 * 0.38 ? 1 - 0.05 * Math.abs(Math.sin(Math.PI * t / 0.38)) : 1; })];
      },
      // a fist pump (파이팅): a crouch, the paw down first, then punched up with a hop, ears up; held a moment
      // (up and round to her front, where it shows: straight up it would be behind her cheek)
      pump: () => [jump(0.1, false, { rUp: 0.85, rFwd: 0.8, perk: 1, nod: -0.12, tilt: 0.08 }), fidget({ rUp: 0.85, rFwd: 0.8, perk: 1, nod: -0.12, tilt: 0.08 }, 0.5)],
      // asleep (쿨쿨): she nods off twice and catches herself, then sinks with her head dropped to one side, eyes shut,
      // paws in, ears slack and her tail curled over her like a blanket, and breathes slowly while "z"s rise over her
      // head (data-asleep on the stage). She sleeps until a press or something new to do wakes her (clear(), tap()), or
      // after a few minutes wakes by herself and stretches.
      sleep: () => {
        const w = either(); let t = 0, enough = between(120, 240);
        const nap = { begin() { asleep = true; el.setAttribute('data-asleep', '');
            Object.assign(fidWanted, { doze: 1, tilt: 0.16 * w, nod: 0.06, lFwd: 0.55, rFwd: 0.55, lUp: -0.28, rUp: -0.28, bow: 0.1, perk: -0.4, curl: 1, shut: 1 }); },
          run(dt) {
            t += dt; squashWanted = 0.985 - 0.015 * Math.cos(2 * Math.PI * t / 3.4);         // a slow breath every three and a half seconds
            if (t < enough) return false;
            rouse(); quiet = 0; return true;
          } };
        return [fidget({ doze: 1 }, 1.3), fidget({ perk: 1 }, 0.2), wait(0.5), fidget({ doze: 1 }, 1.5), nap, ...POSES.stretch()];
      },
      // surprise (깜짝): a flinch up and back, paws out, ears up; then she settles
      surprise: () => { let off = false; return [beats([
        [0.07, { tall: -0.05 }],
        [0.75, { tall: 0.12, lUp: 0.65, rUp: 0.65, lFwd: -0.15, rFwd: -0.15, perk: 1, nod: -0.15, bow: -0.08 }],
        [0.35, { tall: 0, lUp: 0, rUp: 0, lFwd: 0, rFwd: 0, perk: 0, nod: 0, bow: 0 }],
      ], (t) => { if (!off && t >= 0.07) { off = true; if (hop <= 0) rise = 1.2; } })]; },
    };
    // Each third of the way to a new phase earns a pose. Keep earlier poses in the idle rotation.
    const rewards = [
      POSES.bow, POSES.stretch,
      POSES.surprise, POSES.pump,
      () => [hello()], () => [twirl()],
      POSES.dance, () => [...POSES.pump(), ...POSES.dance()],
    ];
    function rewardCount() {
      if (!bond || !Number.isInteger(knot)) return 0;
      return Math.min(rewards.length, (bond - 1) * 2 + clamp(knot, 0, 2));
    }
    function fidgets() {
      const earned = rewardCount();
      if (earned && Math.random() < 0.3) return rewards[Math.floor(Math.random() * earned)]();
      const way = Math.random() < 0.5 ? -1 : 1, all = [
        () => [fidget({ tilt: way * 0.3 }, between(1.2, 2))],                                                     // a tilt of the head
        () => [fidget({ peer: way * 0.5 }, 0.9), fidget({ peer: -way * 0.5 }, 0.9)],                                // a look to each side
        () => [fidget({ perk: 1 }, 0.3), wait(0.15), fidget({ perk: 1 }, 0.3)],                                     // her ears flick twice
        () => [fidget({ wag: 1 }, between(1.2, 1.8))],                                                             // her tail wags
        () => [fidget({ nod: 0.25 }, 0.3), fidget({ nod: -0.08 }, 0.25), fidget({ nod: 0.25 }, 0.3)],               // a nod
        () => [jump(0.12, false, { cheer: 1 }), fidget({ cheer: 1 }, 0.3)],                                         // both paws up with a bounce
        () => [fidget({ doze: 1 }, between(3.5, 5)), fidget({ perk: 1 }, 0.25)],                                    // she dozes off, then starts awake
        POSES.think, POSES.stretch, POSES.shy, POSES.dance,                                                         // 7 … 10
      ];
      const can = bond === 1 ? [1, 2, 7, 9, 9] : bond === 2 ? [0, 1, 2, 7, 8, 9] : bond === 4 ? [0, 1, 2, 3, 4, 5, 7, 8, 10] : bond === 5 ? [0, 2, 3, 3, 4, 5, 6, 8, 10, 10] : [0, 1, 2, 3, 4, 7, 8];
      return all[can[Math.floor(Math.random() * can.length)]]();
    }
    const then = (fn, must) => ({ must, fn, run() { fn(); return true; } });
    /** She wakes: her sleep's pose lets go (each part on its own spring, her tail uncurling last) and the "z"s fade. */
    function rouse() {
      if (!asleep) return;
      asleep = false; el.removeAttribute('data-asleep'); squashWanted = 1;
      for (const k of ['doze', 'tilt', 'nod', 'lFwd', 'rFwd', 'lUp', 'rUp', 'bow', 'perk', 'curl', 'shut']) fidWanted[k] = 0;
    }
    function clear() {
      rouse(); quiet = 0;
      const kept = steps; steps = [];
      walking = false; spinning = false; speedWanted = 0; squashWanted = 1; leanWanted = 0; waveWanted = 0;
      for (const k in fidWanted) fidWanted[k] = 0;
      yaw.x = was.yaw = Math.atan2(Math.sin(yaw.x), Math.cos(yaw.x));       // a twirl cut short is not unwound
      for (const step of kept) if (step.must) step.fn();   // a tap's answer is never dropped
    }
    /** Project a world-space point (wx, wy, wz) into CSS pixels inside `el`. */
    function projectWorld(wx, wy, wz) {
      const halfH = VIEW_H / 2, halfW = halfH * Math.max(1, width) / Math.max(1, height), c = Math.cos(PITCH), s = Math.sin(PITCH);
      const lift = (0.5 - GROUND) * VIEW_H;
      const cx = (wx - look) / halfW;
      const cy = (c * wy - s * wz - lift) / halfH;
      return { x: (cx * 0.5 + 0.5) * width, y: (0.5 - cy * 0.5) * height };
    }
    function propAnchorPx() {
      const m = body >= 0 ? world[body] : world[root];
      const lx = prop.show ? prop.x : 0;
      const ly = prop.show ? prop.y : 0.48;
      const lz = prop.show ? prop.z : 0.72;
      if (m && (m[0] || m[5] || m[10])) {
        const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
        const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
        const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
        return projectWorld(wx, wy, wz);
      }
      return projectWorld(x, 0.72, 0.65);
    }
    const emitDeliver = (type, extra = {}) => {
      if (!onDeliverEvent || gone) return;
      try { onDeliverEvent({ type, ...extra }); } catch {}
    };
    // The envelope hands off to its button. The book and plant stay in Pomi's paws.
    function holdProp(progress = 1) {
      prop.show = true;
      prop.x = 0;
      if (keepsake) {
        grip = 1;
        prop.y = holdHeight - 0.032 * (1 - progress);
        prop.z = (book ? 0.56 : 0.618) + 0.035 * progress;
        prop.rx = -0.05;
        prop.ry = book ? -0.22 : -0.10;
        prop.rz = book ? -0.065 : -0.018;
        prop.s = 1.15;
        return;
      }
      prop.y = 0.50 + 0.05 * progress;
      prop.z = 0.68 + 0.18 * progress;
      prop.rx = -0.22 - 0.12 * progress;
      prop.ry = prop.rz = 0;
      prop.s = 1.2 + 0.16 * progress;
    }
    function startDeliver(sideArg) {
      if (sideArg === 1 || sideArg === -1) deliverSide = sideArg;
      clear();
      deliverWaiting = false;
      grip = 0;
      const s = deliverSide; // -1 = from left edge, +1 = from right edge
      const halfW = VIEW_H / 2 * (Math.max(1, width) / Math.max(1, height));
      const hiddenX = s * (halfW + 0.92);
      const peekX = s * Math.max(0.55, halfW - 0.36);
      // Start just outside the viewport.
      x = hiddenX; look = 0; walking = false; speedWanted = 0; speed.x = speed.v = 0;
      yaw.x = yawWanted = -s * 0.62;
      was.x = is.x = x; was.yaw = is.yaw = yaw.x;
      fresh = true;
      prop.show = true; prop.x = 0; prop.y = 0.42; prop.z = -0.56; prop.rx = 0.1; prop.ry = Math.PI; prop.rz = 0.14 * s; prop.s = 0.86;

      // Step 1: Peek in from the screen edge (curious head lean, ear perk, blink)
      const peekIn = (() => {
        let t = 0;
        const dur = 0.38;
        return {
          begin() {
            emitDeliver('peek', { side: s });
            fidWanted.peer = -s * 0.42;
            fidWanted.tilt = s * 0.26;
            fidWanted.sway = s * 0.16;
            fidWanted.perk = 0.9;
          },
          run(dt) {
            t += dt;
            const u = clamp(t / dur, 0, 1);
            // Springy ease-out overshoot so her cheek pops around the bezel
            const over = 1 - Math.pow(1 - u, 3) * Math.cos(u * Math.PI * 1.15);
            x = hiddenX + (peekX - hiddenX) * clamp(over, 0, 1.04);
            squashWanted = 1 + 0.04 * Math.sin(u * Math.PI);
            if (u >= 1) {
              x = peekX; squashWanted = 1;
              if (blinkAt < 0) blinkAt = 0;
              return true;
            }
            return false;
          },
        };
      })();

      // Hold the peek briefly with a tiny curious double-tilt
      const peekHold = (() => {
        let t = 0;
        return {
          run(dt) {
            t += dt;
            fidWanted.tilt = s * (0.26 + 0.08 * Math.sin(t * 8));
            fidWanted.wag = 0.7;
            if (t >= 0.30) {
              fidWanted.peer = 0; fidWanted.tilt = 0; fidWanted.sway = 0; fidWanted.perk = 0.35;
              return true;
            }
            return false;
          },
        };
      })();

      // Step 2: Little pop-out hop from the edge, then brisk joyful waddle straight to center
      const hopOut = (() => {
        let t = 0, off = false;
        const fromX = peekX, toX = peekX - s * Math.min(1.05, Math.abs(peekX) * 0.42);
        return {
          begin() { emitDeliver('walk', { side: s }); turnTo(-s * WALK_YAW); },
          run(dt) {
            t += dt;
            if (t < 0.08) { squashWanted = 1 - 0.12 * ease(t / 0.08); return false; }
            if (!off) { off = true; rise = Math.sqrt(2 * GRAVITY * 0.16); squashWanted = 1; fidWanted.perk = 1; }
            const u = clamp((t - 0.08) / 0.24, 0, 1);
            x = fromX + (toX - fromX) * ease(u);
            return u >= 1 && hop <= 0 && rise <= 0;
          },
        };
      })();

      const waddleCenter = (() => {
        return {
          begin() { heading = x < 0 ? 1 : -1; turnTo(heading * WALK_YAW); },
          run() {
            const left = (0 - x) * heading;
            squashWanted = 1; leanWanted = 0;
            if (left <= 0.04) { speedWanted = 0; speed.x *= 0.2; walking = false; return true; }
            walking = true;
            speedWanted = Math.min(4.6, 1.85 + left * 4.5);
            return false;
          },
        };
      })();

      // Twist and sweep the gift forward.
      const pullAndOffer = (() => {
        let t = 0, hopped = false, offered = false;
        const reachDur = 0.20, sweepDur = keepsake ? 0.62 : 0.42, holdDur = keepsake ? 0.38 : 0.24;
        const carrying = s < 0 ? 'rFwd' : 'lFwd';
        return {
          begin() {
            turnTo(-0.34 * s);
            fidWanted.twist = -0.3 * s;
            fidWanted.tilt = -0.1 * s;
            fidWanted.rFwd = -0.25; fidWanted.lFwd = -0.15;
            if (keepsake) fidWanted[carrying] = -1.35;
            fidWanted.wag = 1;
            squashWanted = 0.94;
          },
          run(dt) {
            t += dt;
            if (t < reachDur) {
              const u = ease(t / reachDur);
              prop.show = true;
              prop.x = -(keepsake ? 0.18 : 0.34) * s * u;
              prop.y = 0.42 + (keepsake ? -0.11 : 0.04) * u;
              prop.z = -0.56 + (keepsake ? -0.08 : 0.14) * u;
              prop.ry = keepsake ? -s * (Math.PI - 0.26 * u) : Math.PI - 0.6 * s * u;
              prop.rz = 0.14 * s * (1 - u);
              prop.s = 0.88 + 0.08 * u;
              return false;
            }
            if (!hopped) {
              hopped = true;
              turnTo(0);
              rise = Math.sqrt(2 * GRAVITY * 0.1);
              squashWanted = 1.02;
              fidWanted.twist = 0; fidWanted.tilt = 0.05; fidWanted.bow = keepsake ? 0.08 : 0.15;
              fidWanted.lFwd = 1.08; fidWanted.rFwd = 1.08;
              fidWanted.lUp = 0.45; fidWanted.rUp = 0.45;
              fidWanted.perk = 1; fidWanted.wag = 1;
            }
            if (t < reachDur + sweepDur) {
              const u = ease((t - reachDur) / sweepDur);
              if (keepsake) {
                // Keep the gift upright, tuck it below her chin, then close her paws against its sides.
                const angle = (1 - u) * (Math.PI - 0.26);
                holdProp(0);
                prop.x = -s * 0.8 * Math.sin(angle);
                prop.z = prop.z * Math.cos(angle) + 0.18 * Math.sin(Math.PI * u);
                prop.y += 0.014 * (1 - u) + 0.033 * Math.sin(u * Math.PI);
                prop.rx += 0.15 * (1 - u);
                prop.ry = prop.ry * u - s * angle;
                prop.rz *= u;
                prop.s -= 0.19 * (1 - u);
                grip = ease(clamp((u - 0.68) / 0.32, 0, 1));
                // Lead the arm spring by a fraction of the arc so the outer paw carries the object.
                fidWanted.lFwd = fidWanted.rFwd = 1.08 + 0.64 * grip;
                fidWanted[carrying] = -1.35 + 3.07 * clamp(u + 0.19, 0, 1);
                fidWanted.lUp = fidWanted.rUp = -0.08;
                return false;
              }
              const angle = (1 - u) * (Math.PI * 0.92);
              prop.show = true;
              prop.x = -s * Math.sin(angle) * 0.68;
              prop.z = 0.68 * Math.cos(angle);
              prop.y = 0.46 + 0.12 * Math.sin(u * Math.PI * 0.7) + 0.04 * u;
              prop.rx = -0.22 * u;
              prop.ry = (1 - u) * Math.PI * 0.85 * (-s);
              prop.rz = 0.08 * Math.sin(u * Math.PI);
              prop.s = 0.96 + 0.24 * u;
              return false;
            }
            if (!offered) {
              offered = true;
              squashWanted = 1;
              const anchor = propAnchorPx();
              emitDeliver('offer', anchor);
            }
            // Settle the keepsake between her paws, or lift the envelope to its button.
            const progress = clamp((t - reachDur - sweepDur) / holdDur, 0, 1);
            holdProp(ease(progress));
            if (progress === 1) {
              const anchor = propAnchorPx();
              prop.show = keepsake;
              deliverWaiting = true;
              fidWanted.bow = 0.04;
              fidWanted.lFwd = fidWanted.rFwd = keepsake ? 1.72 : 0.45;
              fidWanted.lUp = fidWanted.rUp = keepsake ? -0.08 : 0.2;
              fidWanted.wag = 0.75;
              fidWanted.perk = 0.4;
              emitDeliver('present', anchor);
              return true;
            }
            return false;
          },
        };
      })();

      steps.push(wait(0.18), peekIn, peekHold, hopOut, waddleCenter, face(0), pullAndOffer);
    }

    function think() {
      if (deliverMode) {
        if (deliverWaiting) {
          if (keepsake) {
            steps.push(wait(between(2.2, 3.6)), fidget({ tilt: 0.09 * either(), perk: 0.6, wag: 0.48 }, 1.3));
            return;
          }
          // Eagerly waiting for the user to tap the floating sparkling letter
          steps.push(face(0), wait(between(2.2, 3.6)), Math.random() < 0.55
            ? fidget({ tilt: 0.22 * either(), wag: 0.95, perk: 0.75 }, 1.1)
            : jump(0.09, true, { cheer: 0.45, wag: 1 }));
        } else {
          steps.push(wait(0.4));
        }
        return;
      }
      if (state === 'asking') {
        if (Math.abs(x) > 0.3) steps.push(go(0, 0.62));
        steps.push(face(0));
        if (!asked) { asked = true; steps.push(wait(0.25), jump(0.14)); }
        // now and then a small bounce or a cock of her head: she is waiting for an answer
        steps.push(wait(between(3.2, 4.6)), Math.random() < 0.6 ? jump(0.09) : fidget({ tilt: 0.22 * either(), perk: 1 }, 0.9));
      } else if (state === 'working') {
        side = -side;
        steps.push(go(side * reach, 0.78), face(side * 0.25), wait(between(0.5, 1.1)));
        const chance = Math.random();         // and at the end of a walk, now and then she stops to think, or gives herself a fist pump
        if (chance < 0.22) steps.push(...POSES.think()); else if (chance < 0.34) steps.push(...POSES.pump());
      } else {
        if (quiet > sleepy()) { steps.push(face(0), ...POSES.sleep()); return; }      // left alone long enough, she falls asleep where she is
        const pause = (strolled ? between(4.5, 9) : between(2.2, 3.4)) / liveliness[bond];
        if (stay) { if (Math.abs(x) > 0.05) steps.push(go(0, 0.62)); steps.push(face(0), wait(pause * 0.45), ...fidgets(), wait(pause * 0.3)); return; }
        steps.push(wait(pause * 0.45), ...fidgets(), wait(pause * 0.3), then(() => {
          strolled = true;
          const room = bond === 5 ? reach * 0.6 : reach;        // the closest bond keeps her near the middle, by the person
          let to = between(-room, room);
          if (Math.abs(to - x) < 0.5) to = x > 0 ? x - between(0.5, 0.9) : x + between(0.5, 0.9);
          to = clamp(to, -reach, reach);
          const aside = (to > 0 ? -1 : 1) * 0.55, chance = Math.random();
          steps.push(go(to, bond >= 4 ? 0.62 : 0.5), face(bond === 1 ? aside : 0));
          if (bond === 1) steps.push(wait(between(1.2, 2)), face(0), wait(0.9), face(aside));       // shy: a look, then away again
          else if (bond === 2) { if (chance < 0.15) steps.push(wait(0.35), jump(0.08)); }
          else if (bond === 4) { if (chance < 0.5) steps.push(wait(0.3), jump(0.14)); else if (chance < 0.75) steps.push(wait(0.3), hello()); }
          else if (bond === 5) { if (chance < 0.4) steps.push(wait(0.25), jump(0.16), jump(0.12)); else if (chance < 0.7) steps.push(wait(0.25), hello()); else steps.push(wait(0.25), twirl()); }
          else if (chance < 0.3) steps.push(wait(0.35), jump(0.12));
        }));
      }
    }
    function act(dt) {
      for (let guard = 0; guard < 8; guard++) {
        if (!steps.length) { if (petting) return; think(); }
        const step = steps[0];
        if (!step.begun) { step.begun = true; if (step.begin) step.begin(); }
        if (!step.run(dt)) return;
        if (steps[0] === step) steps.shift();
      }
    }

    function pose(dt, settle) {
      // which clip plays under the walk: the walk's own in step with her feet, else the state's
      idleAt = (idleAt + dt) % model.clips.Idle.duration; askAt = (askAt + dt) % model.clips.Asking.duration;
      want.T.set(rest.T); want.R.set(rest.R); want.S.set(rest.S);
      if (settle ? state === 'working' : walk > 0.5) sample(model.clips.Working, settle ? CYCLE / 4 : phase * CYCLE, walkOnly);
      else if (state === 'asking') sample(model.clips.Asking, settle ? 2.3 : askAt, null);
      else if (!settle) sample(model.clips.Idle, idleAt, null);       // (kept still, she stands as her still picture has her)

      // steps: a foot stays where it stands while she passes over it, then swings ahead
      if (walk > 0.001) {
        const alongX = heading * Math.cos(yaw.x), alongZ = heading * Math.sin(yaw.x);   // the way she goes, as her own body sees it
        [leftFoot, rightFoot].forEach((foot, i) => {
          if (foot < 0) return;
          const p = (phase + i * 0.5) % 1, swing = p >= 0.5, u = swing ? (p - 0.5) * 2 : 0;
          const along = (swing ? -1 + 2 * ease(u) : 1 - 4 * p) * STRIDE * walk, lift = swing ? Math.sin(Math.PI * u) * 0.1 * walk : 0;
          want.T[foot * 3] += alongX * along; want.T[foot * 3 + 1] += lift; want.T[foot * 3 + 2] += alongZ * along;
        });
      }
      const add = (node, ax, ay, az, angle) => {
        if (node < 0 || !angle) return;
        const o = node * 4, s = Math.sin(angle / 2);
        turn(want.R, o, want.R[o], want.R[o + 1], want.R[o + 2], want.R[o + 3], ax * s, ay * s, az * s, Math.cos(angle / 2));
      };
      // her paws on their own: round to her front (Fwd) and up at her side (Up), the raise first and then brought round
      // (added before the rest, so whatever lifts a paw below is turned round with it)
      add(rightPaw, 0, 1, 0, -fid.rFwd.x); add(leftPaw, 0, 1, 0, fid.lFwd.x);
      add(rightPaw, 0, 0, 1, fid.rUp.x); add(leftPaw, 0, 0, 1, -fid.lUp.x);
      if (grip) {
        const bob = deliverWaiting && !settle ? 0.012 * Math.sin(fidAt * 2.6) : 0;
        if (deliverWaiting) prop.y = holdHeight + bob;
        for (const paw of [leftPaw, rightPaw]) {
          want.T[paw * 3 + 1] += bob - (book ? 0.01 : 0.045) * grip;
          const reach = book ? 0.237 : 0.31;
          const turn = paw === rightPaw ? (book ? 0.075 : 0.045) : 0;
          want.T[paw * 3 + 2] += (reach + turn) * grip;
        }
      }
      // her body's own turns, about her hips: a bow (forward), a twist (round) and a sway (to the viewer's left). Her head
      // and paws hang on her body and go with it; her tail is sewn to her rump, so it is carried round the same point;
      // her feet stay where they stand.
      if (body >= 0 && Math.abs(fid.bow.x) + Math.abs(fid.twist.x) + Math.abs(fid.sway.x) > 1e-4) {
        const b = fid.bow.x / 2, w = fid.twist.x / 2, s = fid.sway.x / 2;
        turn(hipQ, 0, 0, Math.sin(w), 0, Math.cos(w), 0, 0, Math.sin(s), Math.cos(s));
        turn(hipQ, 0, hipQ[0], hipQ[1], hipQ[2], hipQ[3], Math.sin(b), 0, 0, Math.cos(b));
        for (const part of [body, tail]) {
          if (part < 0) continue;
          const o3 = part * 3, o4 = part * 4;
          spin(at3, 0, hipQ, 0, want.T[o3] - HIP[0], want.T[o3 + 1] - HIP[1], want.T[o3 + 2] - HIP[2]);
          want.T[o3] = HIP[0] + at3[0]; want.T[o3 + 1] = HIP[1] + at3[1]; want.T[o3 + 2] = HIP[2] + at3[2];
          turn(want.R, o4, hipQ[0], hipQ[1], hipQ[2], hipQ[3], want.R[o4], want.R[o4 + 1], want.R[o4 + 2], want.R[o4 + 3]);
        }
      }
      // hello: her right paw, held out at her side, dips, goes up beside her cheek and waves
      add(rightPaw, 0, 0, 1, 0.8 * wave.x + 0.22 * Math.sin(waveAt * 13) * clamp(wave.x, 0, 1) ** 2);
      // the small things she does where she stands, over the clip; her head also turns ahead of her body, follows gaze, and nuzzles when petted
      const gz = 1 - petBlend.x * 0.7, wagAmt = Math.max(fid.wag.x, petBlend.x * 0.95);
      add(head, 0, 0, 1, fid.tilt.x - gazeYaw.x * 0.18 * gz + petBlend.x * (0.14 + 0.09 * Math.sin(petAt * 5.2)));
      add(head, 0, 1, 0, fid.peer.x + ahead.x + gazeYaw.x * gz);
      add(head, 1, 0, 0, fid.nod.x + fid.doze.x * 0.3 + gazePitch.x * gz - 0.1 * petBlend.x);
      // her tail's own muscles, joint by joint: a wag runs up it as a wave, each joint later and wider than the one below;
      // it is never quite still; it droops to one side as she dozes. The springs make the rest of how it moves.
      spine.forEach((joint, k) => add(joint, 0, 0, 1, wagAmt * (0.06 + 0.017 * k) * Math.sin(fidAt * 11 - 0.55 * k) + (0.012 + 0.003 * k) * Math.sin(fidAt * 0.71 - 0.3 * k) + fid.doze.x * 0.03 * (k + 1)));
      // asleep, her tail curls forward over her like a blanket: the joints bend towards her front, more towards the tip
      if (fid.curl.x > 0.001) spine.forEach((joint, k) => add(joint, 1, 0, 0, fid.curl.x * (CURL[k] || 0)));
      if (!spine.length) {       // a model whose tail is one stiff piece: it turns about its foot a little and bends by its morph target
        add(tail, 0, 0, 1, Math.sin(fidAt * 11) * wagAmt * 0.07);
        bend = settle ? 0 : clamp(-(Math.sin(fidAt * 11 - 0.9) * wagAmt * 0.9 + Math.sin(fidAt * 1.3 - 0.8) * 0.2), -1, 1);
      }
      add(leftEar, 0, 0, 1, 0.3 * fid.perk.x - 0.18 * petBlend.x); add(rightEar, 0, 0, 1, -0.3 * fid.perk.x + 0.18 * petBlend.x);
      add(rightPaw, 0, 0, 1, 0.85 * fid.cheer.x); add(leftPaw, 0, 0, 1, -0.85 * fid.cheer.x);     // both paws up, as the wave lifts one
      if (body >= 0 && fid.doze.x > 0.001) { want.T[body * 3 + 1] -= 0.06 * fid.doze.x; want.S[body * 3 + 1] *= 1 - 0.05 * fid.doze.x; }
      if (body >= 0 && petBlend.x > 0.01 && !steps.length && !hop) want.S[body * 3 + 1] *= 1 - 0.03 * petBlend.x * (0.5 + 0.5 * Math.sin(petAt * 6.5));
      // ease every part towards where it should be, so one clip melts into the next; slowly at first, when she has
      // just taken her still picture's place and stands as it has her
      if (firstPose) warm = 0;
      const k = settle ? 1 : 1 - Math.exp(-(2 + 14 * warm) * dt);
      warm = Math.min(1, warm + dt / 0.7);
      for (let i = 0; i < n * 3; i++) { now.T[i] += (want.T[i] - now.T[i]) * k; now.S[i] += (want.S[i] - now.S[i]) * k; }
      for (let i = 0; i < n * 4; i += 4) {
        const sign = now.R[i] * want.R[i] + now.R[i + 1] * want.R[i + 1] + now.R[i + 2] * want.R[i + 2] + now.R[i + 3] * want.R[i + 3] < 0 ? -1 : 1;
        const qx = now.R[i] + (want.R[i] * sign - now.R[i]) * k, qy = now.R[i + 1] + (want.R[i + 1] * sign - now.R[i + 1]) * k, qz = now.R[i + 2] + (want.R[i + 2] * sign - now.R[i + 2]) * k, qw = now.R[i + 3] + (want.R[i + 3] * sign - now.R[i + 3]) * k;
        const length = Math.hypot(qx, qy, qz, qw) || 1;
        now.R[i] = qx / length; now.R[i + 1] = qy / length; now.R[i + 2] = qz / length; now.R[i + 3] = qw / length;
      }
      firstPose = false;
      // the whole of her: place, hop, the way she faces, a waddle, her lean, and how tall and wide she is
      const bob = Math.abs(Math.sin(phase * 2 * Math.PI)) * 0.035 * walk;
      is.x = x; is.y = hop + bob; is.lift = hop + bob * FELT.step; is.yaw = yaw.x; is.felt += (is.yaw - was.yaw) * FELT.yaw; is.roll = Math.sin(phase * 2 * Math.PI) * 0.045 * walk; is.lean = lean.x; is.tall = squash.x;
    }

    /** The room as her weights feel it, `f` of the way from the frame before to this one: where she is in it (rootP) and
     * the way she is turned (rootQ; backQ undoes it). It is the room itself, but for FELT: a turn swings them less than
     * it turns her and her steps jolt them less, so they answer a move without being thrown about by it. Her squash is
     * not in it at all: it is drawn over everything, weights and all. */
    function stand(f) {
      const mix = (k) => was[k] + (is[k] - was[k]) * f, turned = mix('felt'), roll = mix('roll'), over = mix('lean');
      turn(rootQ, 0, 0, Math.sin(turned / 2), 0, Math.cos(turned / 2), 0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      turn(rootQ, 0, 0, 0, Math.sin(-over / 2), Math.cos(over / 2), rootQ[0], rootQ[1], rootQ[2], rootQ[3]);     // her lean is towards +x in the room, whichever way she faces
      backQ[0] = -rootQ[0]; backQ[1] = -rootQ[1]; backQ[2] = -rootQ[2]; backQ[3] = rootQ[3];
      rootP[0] = mix('x') * FELT.x; rootP[1] = mix('lift');
    }
    /** What hangs on a spring, `ticks` steps on (`snap`: everything where the clip has it, at rest), and `out`: the pose to draw. */
    function swing(ticks, snap) {
      out.T.set(now.T); out.R.set(now.R); out.S.set(now.S);
      const r3 = root * 3, r4 = root * 4, h = TICK;
      place[r3] = place[r3 + 1] = place[r3 + 2] = facing[r4] = facing[r4 + 1] = facing[r4 + 2] = 0; facing[r4 + 3] = 1;
      for (let step = snap ? ticks : 1; step <= ticks; step++) {
        stand(step / ticks);
        for (let e = 0; e < order.length; e += 2) {
          const i = order[e], p = order[e + 1], i3 = i * 3, i4 = i * 4, p3 = p * 3, p4 = p * 4, b = hung[i], own = p === root ? 1 : 0;
          // its pivot, and the way the clip alone would have it face
          spin(place, i3, facing, p4, now.T[i3] * (own || now.S[p3]), now.T[i3 + 1] * (own || now.S[p3 + 1]), now.T[i3 + 2] * (own || now.S[p3 + 2]));
          place[i3] += place[p3]; place[i3 + 1] += place[p3 + 1]; place[i3 + 2] += place[p3 + 2];
          turn(facing, i4, facing[p4], facing[p4 + 1], facing[p4 + 2], facing[p4 + 3], now.R[i4], now.R[i4 + 1], now.R[i4 + 2], now.R[i4 + 3]);
          if (!b) continue;
          const o = b.at;
          spin(at3, 0, facing, i4, b.x, b.y, b.z);            // from its pivot to where the clip would have its weight, in her frame
          const tx = at3[0], ty = at3[1], tz = at3[2], cx = place[i3], cy = place[i3 + 1], cz = place[i3 + 2];
          spin(to3, 0, rootQ, 0, cx + tx, cy + ty, cz + tz);     // and that place in the room
          const gx = to3[0] + rootP[0], gy = to3[1] + rootP[1], gz = to3[2];
          if (snap) { mass[o] = aim[o] = gx; mass[o + 1] = aim[o + 1] = gy; mass[o + 2] = aim[o + 2] = gz; going[o] = going[o + 1] = going[o + 2] = 0; swayed.fill(0); long = 0; }
          else {
            // pulled to where the clip has it, and slowed by how fast it moves against that place: so it lags a start and overruns a stop, then settles
            const pull = b.rate * b.rate * h, drag = 2 * b.settle * b.rate * h, mx = mass[o], my = mass[o + 1], mz = mass[o + 2];
            going[o] += (gx - mx) * pull - (going[o] - (gx - aim[o]) / h) * drag; going[o + 1] += (gy - my) * pull - (going[o + 1] - (gy - aim[o + 1]) / h) * drag; going[o + 2] += (gz - mz) * pull - (going[o + 2] - (gz - aim[o + 2]) / h) * drag;
            aim[o] = gx; aim[o + 1] = gy; aim[o + 2] = gz;
            // where that takes it, seen in her own frame again: there it keeps its distance from its pivot and its limits
            spin(to3, 0, backQ, 0, mx + going[o] * h - rootP[0], my + going[o + 1] * h - rootP[1], mz + going[o + 2] * h);
            let dx = to3[0] - cx, dy = to3[1] - cy, dz = to3[2] - cz;
            if (b.kind === 'bob') { dx = dz = 0; dy = clamp(dy, -0.05, 0.03); }
            else if (b.kind === 'long') { dx = dz = 0; dy = clamp(dy, -0.3, 0.2); long = dy; }
            else {
              if (b.kind === 'tail' && dz > tz) dz = tz + (dz - tz) * 0.3;      // her tail stands close behind her head: it gives backwards freely, forwards hardly
              let far = b.length / (Math.hypot(dx, dy, dz) || 1); dx *= far; dy *= far; dz *= far;
              const cos = (dx * tx + dy * ty + dz * tz) / (b.length * b.length);
              if (cos < b.cos) {       // no further round than its cone lets it
                let px = dx - tx * cos, py = dy - ty * cos, pz = dz - tz * cos; far = b.sin / (Math.hypot(px, py, pz) || 1);
                dx = tx * b.cos + px * far * b.length; dy = ty * b.cos + py * far * b.length; dz = tz * b.cos + pz * far * b.length;
              }
            }
            spin(to3, 0, rootQ, 0, cx + dx, cy + dy, cz + dz);
            to3[0] += rootP[0]; to3[1] += rootP[1];
            going[o] = (to3[0] - mx) / h; going[o + 1] = (to3[1] - my) / h; going[o + 2] = (to3[2] - mz) / h;
            mass[o] = to3[0]; mass[o + 1] = to3[1]; mass[o + 2] = to3[2];
            if (b.kind === 'bob') { place[i3 + 1] += dy; out.T[i3 + 1] = now.T[i3 + 1] + dy; }
            else if (b.kind === 'long') { /* drawn below, with her squash */ }
            else if (b.kind === 'tail') { swayAt = (swayAt + 1) & 127; swayed[swayAt * 2] = (dx - tx) / b.length; swayed[swayAt * 2 + 1] = (tz - dz) / b.length; }
            else {
              // the part turns, the shortest way, from where the clip points it to where its weight is
              let qx = ty * dz - tz * dy, qy = tz * dx - tx * dz, qz = tx * dy - ty * dx, qw = b.length * b.length + tx * dx + ty * dy + tz * dz;
              const size = Math.hypot(qx, qy, qz, qw) || 1; qx /= size; qy /= size; qz /= size; qw /= size;
              turn(facing, i4, qx, qy, qz, qw, facing[i4], facing[i4 + 1], facing[i4 + 2], facing[i4 + 3]);
              turn(out.R, i4, -facing[p4], -facing[p4 + 1], -facing[p4 + 2], facing[p4 + 3], facing[i4], facing[i4 + 1], facing[i4 + 2], facing[i4 + 3]);
            }
          }
        }
      }
      // her tail's joints, lowest first: each bends by where its weight was a little longer ago, and the higher ones more (to her side about z, to her back about x)
      spine.forEach((joint, k) => {
        const from = ((swayAt - k * LAG) & 127) * 2, share = (3 + k) / 33 * 1.6, side = -swayed[from] * share / 2, away = -swayed[from + 1] * share / 2, o = joint * 4;
        turn(out.R, o, now.R[o], now.R[o + 1], now.R[o + 2], now.R[o + 3], 0, 0, Math.sin(side), Math.cos(side));
        turn(out.R, o, out.R[o], out.R[o + 1], out.R[o + 2], out.R[o + 3], Math.sin(away), 0, 0, Math.cos(away));
      });
      // the whole of her, as she is: place, hop, the way she faces, a waddle, her lean, and her squash (her height, and a width that keeps her volume)
      turn(out.R, r4, 0, Math.sin(is.yaw / 2), 0, Math.cos(is.yaw / 2), 0, 0, Math.sin(is.roll / 2), Math.cos(is.roll / 2));
      turn(out.R, r4, 0, 0, Math.sin(-is.lean / 2), Math.cos(is.lean / 2), out.R[r4], out.R[r4 + 1], out.R[r4 + 2], out.R[r4 + 3]);
      const wide = 1 / Math.sqrt(is.tall);
      out.T[r3] = is.x; out.T[r3 + 1] = is.y; out.T[r3 + 2] = 0; out.S[r3] = out.S[r3 + 2] = wide; out.S[r3 + 1] = is.tall;
      // her head squashes half as far as her body, so her face stays her own; her tail not at all: it keeps its own
      // length, but for what its weight does to it (a tenth or so, a beat after her)
      if (head >= 0) { const h3 = head * 3, half = Math.sqrt(wide); out.S[h3] = now.S[h3] / half; out.S[h3 + 1] = now.S[h3 + 1] * half * half; out.S[h3 + 2] = now.S[h3 + 2] / half; }
      if (tail >= 0) { const t3 = tail * 3, by = 1 + long / 2.2, thin = 1 / Math.sqrt(by); out.S[t3] = now.S[t3] * thin / wide; out.S[t3 + 1] = now.S[t3 + 1] * by / is.tall; out.S[t3 + 2] = now.S[t3 + 2] * thin / wide; }
      Object.assign(was, is);
    }

    const stirred = () => (deliverMode && !deliverWaiting) || walking || Math.abs(speed.x) > 0.01 || Math.abs(yaw.x - yawWanted) > 0.01 || hop > 0 || rise > 0 || Math.abs(squash.x - 1) > 0.004 || Math.abs(wave.x) > 0.01 || fid.wag.x > 0.01 || petting || petBlend.x > 0.01 || (gazeOn && !asleep) || Math.abs(gazeYaw.x) > 0.01 || Math.abs(gazePitch.x) > 0.01 || Object.keys(fid).some((k) => Math.abs(fid[k].x - fidWanted[k]) > 0.01);
    function advance(dt) {
      if (state === 'idle' && !asleep && !petting) quiet += dt;
      act(dt);
      // every spring at its own fixed step, whatever the screen's rate
      owed += dt; const ticks = clamp(Math.floor(owed / TICK), 1, 16); owed = Math.max(0, owed - ticks * TICK);
      for (let i = 0; i < ticks; i++) {
        const h = TICK;
        spring(speed, speedWanted * heading, 11, 1, h); x += speed.x * h; phase = (phase + Math.abs(speed.x) / (4 * STRIDE) * h) % 1;
        if (!spinning) spring(yaw, yawWanted, 11, 0.72, h);
        spring(ahead, clamp((yawWanted - yaw.x) * 0.4, -0.35, 0.35), 22, 0.8, h);
        // off the floor she is a thrown ball; when she comes down the floor takes her speed, and she squashes by it
        if (rise > 0 || hop > 0) { rise -= GRAVITY * h; hop += rise * h; if (hop <= 0) { squash.v += rise * 6.5; hop = rise = 0; } }
        spring(squash, squashWanted + (hop > 0 ? 0.13 * Math.min(1, Math.abs(rise) / 2) : 0), 32, 0.33, h);       // long and thin while she is fast in the air
        spring(lean, clamp(leanWanted + speed.x * 0.1 - speed.v * 0.03, -0.12, 0.12), 12, 0.4, h);      // into the way she goes, back as she starts, on as she stops
        spring(wave, waveWanted, 16, 0.5, h);
        spring(gazeYaw, gazeOn && !asleep ? gazeX * 0.42 : 0, 14, 0.78, h);
        spring(gazePitch, gazeOn && !asleep ? gazeY * 0.22 : 0, 14, 0.78, h);
        spring(petBlend, petting ? 1 : 0, 12, 0.85, h);
        for (const k in FIDGETS) spring(fid[k], fidWanted[k], k === 'doze' && !fidWanted.doze ? 9 : FIDGETS[k][0], FIDGETS[k][1], h);
      }
      walk = damp(walk, walking ? 1 : 0, 9, dt);
      waveAt += dt; fidAt += dt; petAt += dt;
      look = deliverMode ? 0 : damp(look, x * FOLLOW, 3, dt);
      // blinks, now and then two in a row
      if (blinkAt < 0 && (blinkIn -= dt) <= 0) { blinkAt = 0; blinkAgain = Math.random() < 0.2; }
      if (blinkAt >= 0) {
        blinkAt += dt; blink = blinkAt < 0.07 ? blinkAt / 0.07 : Math.max(0, 1 - (blinkAt - 0.07) / 0.11);
        if (blinkAt >= 0.18) { blink = 0; blinkAt = -1; blinkIn = blinkAgain ? 0.12 : between(2.2, 5.4); blinkAgain = false; }
      } else blink = 0;       // (open, but for a doze or a pose that shuts them, below: they open again as it lets go)
      if (fid.doze.x > 0.5) blink = Math.max(blink, Math.min(1, (fid.doze.x - 0.5) * 2.5));   // her eyes close as she dozes
      if (fid.shut.x > 0.02) blink = Math.max(blink, Math.min(1, fid.shut.x));                // and as a pose shuts them (a bow, a stretch)
      if (petBlend.x > 0.02) blink = Math.max(blink, Math.min(1, petBlend.x * 1.15));         // and blissfully while petted
      calm = stirred() ? 1.2 : calm - dt;       // a little longer than she moves herself: what follows her is still settling
      pose(dt, false);
      swing(ticks, fresh || Math.abs(is.x - was.x) > 0.4); fresh = false;       // (moved all at once, as when the stage is resized: nothing is flung)
    }
    /** Reduced motion: one still pose for the state, centred and facing the person. */
    function settle() {
      asleep = false; quiet = 0; el.removeAttribute('data-asleep');
      gazeOn = false; gazeX = gazeY = 0; petting = false; petAt = 0;
      steps = []; walking = spinning = false; x = 0; yawWanted = 0; walk = 0; hop = rise = 0; blink = 0; look = 0; heading = 1; fidAt = 0; speedWanted = 0; squashWanted = 1; leanWanted = waveWanted = 0;
      for (const s of [speed, yaw, lean, wave, ahead, gazeYaw, gazePitch, petBlend, ...Object.values(fid)]) s.x = s.v = 0;
      squash.x = 1; squash.v = 0;
      for (const k in fidWanted) fidWanted[k] = 0;
      if (deliverMode) {
        if (keepsake) holdProp();
        fid.lFwd.x = fidWanted.lFwd = fid.rFwd.x = fidWanted.rFwd = keepsake ? 1.72 : 0.7;
        fid.lUp.x = fidWanted.lUp = fid.rUp.x = fidWanted.rUp = keepsake ? -0.08 : 0.3;
      }
      pose(0, true); swing(1, true);
    }

    const shadowCol = new Float32Array(4);
    function draw() {
      if (!gpu || !width || !height) return;
      // as many pixels as the screen has, up to three to a CSS pixel (a phone's): drawn at two and stretched to three she is blurred
      const ratio = Math.min(3, window.devicePixelRatio || 1), w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (!tints) tints = { floor: colour(el, '--a-tint', 1), shadow: colour(el, '--scrim', 0.5) };
      // camera: a flat projection, tilted down, following her a little
      const viewHeight = room ? 3.42 : VIEW_H; // a little headroom for her tail on the rug
      const halfH = viewHeight / 2, halfW = halfH * width / height, c = Math.cos(PITCH), s = Math.sin(PITCH);
      const lift = (0.5 - GROUND) * viewHeight;
      camera.set([1 / halfW, 0, 0, 0, 0, c / halfH, -s / 12, 0, 0, -s / halfH, -c / 12, 0, -look / halfW, -lift / halfH, 0, 1]);
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (room) room.draw(camera, still.matches ? 0 : last / 1000);

      gl.useProgram(gpu.oval.p); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3); gl.disableVertexAttribArray(4);
      gl.uniformMatrix4fv(gpu.ovalAt.u, false, camera);
      if (!hideFloor && !room) {
        gl.uniform4f(gpu.ovalAt.o, 0, 0.12, floorWide, 1.02); gl.uniform4fv(gpu.ovalAt.c, tints.floor); gl.uniform1f(gpu.ovalAt.e, 0.72);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      const near = clamp(1 - hop * 1.6, 0.4, 1), wide = out.S[root * 3];  // the shadow tightens and fades as she leaves the floor, and spreads as she squashes
      const contact = near * (room ? 1.6 : 1);
      for (let i = 0; i < 4; i++) shadowCol[i] = tints.shadow[i] * contact;
      gl.uniform4f(gpu.ovalAt.o, x - 0.02, 0.04, 0.95 * near * wide, 0.5 * near * wide); gl.uniform4fv(gpu.ovalAt.c, shadowCol); gl.uniform1f(gpu.ovalAt.e, 0.05);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (ornament) {
        prop.x = room ? Math.min(halfW * .767, 2.78) : look + halfW * .68;
        gl.uniform4fv(gpu.ovalAt.c, tints.shadow);
        gl.uniform4f(gpu.ovalAt.o, prop.x + 0.04, prop.z, 0.52, 0.38);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.uniform4f(gpu.ovalAt.o, prop.x, prop.z, 0.31, 0.26);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
      const visit = (index, parent) => {
        const matrix = world[index];
        compose(local, out.T, index * 3, out.R, index * 4, out.S, index * 3);
        if (parent) multiply(matrix, parent, local); else matrix.set(local);
        for (const child of model.nodes[index].children) visit(child, matrix);
      };
      for (const index of model.roots) visit(index, null);
      if (asleep && head >= 0) {      // her "z"s start beside the top of her head, out on the side away from her curled tail, wherever she is
        const m = world[head], lx = 0.78, ly = 0.7, wx = m[0] * lx + m[4] * ly + m[12], wy = m[1] * lx + m[5] * ly + m[13], wz = m[2] * lx + m[6] * ly + m[14];
        const cx = camera[0] * wx + camera[4] * wy + camera[8] * wz + camera[12], cy = camera[1] * wx + camera[5] * wy + camera[9] * wz + camera[13];
        zzz.style.setProperty('--zzz-x', `${((cx * 0.5 + 0.5) * width).toFixed(1)}px`); zzz.style.setProperty('--zzz-y', `${((0.5 - cy * 0.5) * height).toFixed(1)}px`);
      }
      const point = (slot, a, size) => { gl.enableVertexAttribArray(slot); gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffers.get(a.view)); gl.vertexAttribPointer(slot, size, a.type, a.normalized, a.stride, a.offset); };
      model.nodes.forEach((node, index) => {
        if (node.mesh < 0) return;
        const mesh = model.meshes[node.mesh], skin = gpu.skin && mesh.joints && model.skins[node.skin], at = skin ? gpu.skinAt : gpu.partAt;
        gl.useProgram((skin ? gpu.skin : gpu.part).p); gl.uniform1i(at.s, 0);
        gl.bindTexture(gl.TEXTURE_2D, gpu.textures[mesh.image]);
        point(0, mesh.position, 3); point(2, mesh.uv, 2);
        if (skin) {       // placed by its joints alone: each takes a vertex to itself (bind), then to where the joint is now
          skin.joints.forEach((joint, k) => bent.set(multiply(local, world[joint], skin.bind.subarray(k * 16, k * 16 + 16)), k * 16));
          gl.uniformMatrix4fv(at.u, false, camera); gl.uniformMatrix4fv(at.b, false, bent);
          point(1, mesh.joints, 4); point(3, mesh.weights, 4);
          if (mesh.morph) { point(4, mesh.morph, 3); gl.uniform1f(at.w, node.mesh === model.tailMesh ? bend : blink); }
          else { gl.disableVertexAttribArray(4); gl.vertexAttrib3f(4, 0, 0, 0); gl.uniform1f(at.w, 0); }
        } else {
          gl.uniformMatrix4fv(at.u, false, multiply(mvp, camera, world[index])); gl.disableVertexAttribArray(3); gl.disableVertexAttribArray(4);
          if (mesh.morph) { point(1, mesh.morph, 3); gl.uniform1f(at.w, node.mesh === model.tailMesh ? bend : blink); }
          else { gl.disableVertexAttribArray(1); gl.vertexAttrib3f(1, 0, 0, 0); gl.uniform1f(at.w, 0); }
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.buffers.get(mesh.index.view));
        gl.drawElements(gl.TRIANGLES, mesh.index.count, mesh.index.type, mesh.index.offset);
      });

      if (prop.show && gpu.item) {
        const lp = gpu.item;
        const cx = Math.cos(prop.rx / 2), sx = Math.sin(prop.rx / 2);
        const cy = Math.cos(prop.ry / 2), sy = Math.sin(prop.ry / 2);
        const cz = Math.cos(prop.rz / 2), sz = Math.sin(prop.rz / 2);
        // Y * X * Z quaternion
        propQ[0] = cy * sx * cz + sy * cx * sz;
        propQ[1] = sy * cx * cz - cy * sx * sz;
        propQ[2] = cy * cx * sz - sy * sx * cz;
        propQ[3] = cy * cx * cz + sy * sx * sz;
        propT[0] = prop.x; propT[1] = prop.y; propT[2] = prop.z;
        propS[0] = propS[1] = propS[2] = prop.s;
        compose(propLocal, propT, 0, propQ, 0, propS, 0);
        if (ornament) multiply(mvp, camera, propLocal);
        else {
          multiply(propMat, body >= 0 ? world[body] : world[root], propLocal);
          multiply(mvp, camera, propMat);
        }
        if (lp.draw) lp.draw(mvp, ornament ? propLocal : propMat, grip);
        else {
          gl.useProgram(gpu.part.p);
          gl.uniform1i(gpu.partAt.s, 0);
          gl.uniformMatrix4fv(gpu.partAt.u, false, mvp);
          gl.uniform1f(gpu.partAt.w, 0);
          gl.bindTexture(gl.TEXTURE_2D, lp.tex);
          gl.enableVertexAttribArray(0); gl.bindBuffer(gl.ARRAY_BUFFER, lp.posBuf); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
          gl.disableVertexAttribArray(1); gl.vertexAttrib3f(1, 0, 0, 0);
          gl.enableVertexAttribArray(2); gl.bindBuffer(gl.ARRAY_BUFFER, lp.uvBuf); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
          gl.disableVertexAttribArray(3); gl.disableVertexAttribArray(4);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, lp.idxBuf);
          gl.drawElements(gl.TRIANGLES, lp.count, gl.UNSIGNED_SHORT, 0);
        }
      }

      // the far props lag behind the floor and the near ones run ahead of it
      const unit = height / viewHeight, slide = `${(look * unit).toFixed(1)}`;
      // where she stands, in pixels from the middle of the stage, for what follows her on the page (her bubble)
      if (moved) { const at = Math.round((x - look) * unit); if (at !== stood) { stood = at; try { moved(at); } catch { /* the page's own business */ } } }
      if (slide !== slid) { slid = slide; back.style.transform = `translate3d(${(-look * unit * BACK).toFixed(1)}px,0,0)`; front.style.transform = `translate3d(${(-look * unit * FRONT).toFixed(1)}px,0,0)`; }
    }

    // ---- when to draw ----
    let frame = 0, last = 0, shown = !document.hidden, inView = true, paused = false, lost = false, gone = false;
    const running = () => !gone && !lost && !paused && shown && inView && !still.matches;
    function tick(time) {
      frame = 0;
      if (!running()) return;
      frame = requestAnimationFrame(tick);
      const since = time - last;
      if (since < (calm > 0 || blinkAt >= 0 ? 15 : 31)) return;       // 60 a second while she moves or blinks, 30 while she only breathes and her tail sways
      last = time; advance(Math.min(0.05, since / 1000)); draw();
    }
    function wake() {
      el.toggleAttribute('data-paused', !running());
      if (running()) { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } }
      else { if (frame) cancelAnimationFrame(frame); frame = 0; if (still.matches && !gone && !lost) { settle(); draw(); } }
    }
    function measure() {
      const box = el.getBoundingClientRect(); width = box.width; height = box.height;
      const halfW = VIEW_H / 2 * (width / Math.max(1, height));
      reach = room ? clamp(halfW * 0.68 - 1.3, 0.2, 0.75) : clamp(halfW - 1.3, 0.2, 1.3);
      floorWide = clamp(halfW - 0.2, 1.2, 2.5);
      if (!deliverMode && Math.abs(x) > reach && !walking) x = clamp(x, -reach, reach);
    }
    const onHidden = () => { shown = !document.hidden; wake(); };
    const onTheme = () => {
      tints = null;
      if (layout) setRoom(layout, roomRenderer);
      else if (!running()) draw();
    };
    const onStill = () => {
      if (!still.matches) { steps = []; firstPose = fresh = true; }
      const finish = still.matches && deliverMode && !deliverWaiting;
      if (finish) {
        deliverWaiting = true;
        if (keepsake) holdProp();
        else prop.show = false;
      }
      wake();
      if (finish) emitDeliver('present', { ...propAnchorPx(), immediate: true });
    };
    const onLost = (event) => {
      event.preventDefault(); lost = true; gpu = null; room = null;
      el.removeAttribute('data-furnished'); el.removeAttribute('data-live'); wake();
      if (deliverMode && !deliverWaiting) emitDeliver('fallback');
    };
    const onBack = () => {
      if (gone) return;
      try {
        gpu = upload(gl, model, el, propKind);
        lost = false;
        if (layout) setRoom(layout, roomRenderer);
        el.setAttribute('data-live', '');
        wake();
        if (!running()) draw();
      } catch { /* the portrait stays */ }
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { measure(); if (!running()) draw(); }) : null;
    const seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => { inView = entries[entries.length - 1].isIntersecting; wake(); }) : null;
    document.addEventListener('visibilitychange', onHidden);
    dark.addEventListener('change', onTheme); still.addEventListener('change', onStill);
    canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack);

    if (hideProps) el.append(canvas);
    else el.append(back, canvas, front, zzz);
    measure(); if (resize) resize.observe(el); if (seen) seen.observe(el);
    // Arriving: either onboarding letter delivery choreography, or Home/Profile greeting hop & wave.
    if (deliverMode) {
      if (still.matches) {
        settle();
        if (keepsake) holdProp();
        deliverWaiting = true;
        draw();
        emitDeliver('present', { ...propAnchorPx(), immediate: true });
      } else {
        startDeliver(deliverSide);
        pose(0, false); swing(1, true);
      }
    } else if (still.matches) settle(); else {
      if (bond === 1) { yaw.x = yawWanted = 0.55; steps.push(wait(0.9), face(0), wait(1.1), face(0.55)); }
      else if (bond === 2) steps.push(wait(0.3), jump(0.1));
      else if (bond === 5) steps.push(wait(0.3), jump(0.2), jump(0.14), hello(), twirl());
      else steps.push(wait(0.3), jump(0.18), wait(0.1), hello());
      pose(0, false); swing(1, true);
    }
    draw();
    if (gl.isContextLost()) { dispose(); throw new Error('webgl lost'); }
    el.setAttribute('data-live', '');
    wake();

    function dispose() {
      if (gone) return;
      gone = true; steps = []; gazeOn = petting = false; gazeX = gazeY = petAt = 0;
      for (const s of [gazeYaw, gazePitch, petBlend]) s.x = s.v = 0;
      if (frame) cancelAnimationFrame(frame); frame = 0;
      if (resize) resize.disconnect(); if (seen) seen.disconnect();
      document.removeEventListener('visibilitychange', onHidden);
      dark.removeEventListener('change', onTheme); still.removeEventListener('change', onStill);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack);
      room?.free(); room = null;
      el.removeAttribute('data-furnished');
      if (gpu) gpu.free(); gpu = null;
      const release = gl.getExtension('WEBGL_lose_context'); if (release) release.loseContext();
      canvas.width = canvas.height = 1;
      back.remove(); canvas.remove(); front.remove(); zzz.remove();
      el.removeAttribute('data-live'); el.removeAttribute('data-paused'); el.removeAttribute('data-asleep');
    }
    return {
      /** The frame she stands in now, as a WebP (or PNG) data URL ('' when there is none): drawn and read in one go, so the
       * drawing buffer is still there. app.js keeps it in a kept view, so coming back shows her as she was. */
      setRoom,
      pause() {
        if (gone || paused) return;
        paused = true; wake();
      },
      resume() {
        if (gone || !paused) return;
        paused = false; tints = null; measure(); wake();
        if (!running() && !lost) draw();
      },
      still() {
        if (gone || lost) return '';
        // WebP keeps her see-through edges at a fraction of a PNG's size; a browser that cannot write WebP gives a PNG.
        try { draw(); return canvas.toDataURL('image/webp', 0.9); } catch { return ''; }
      },
      update(next) {
        if (gone || deliverMode) return;
        const to = next && (next.state === 'working' || next.state === 'asking') ? next.state : 'idle', stays = next ? next.stay === true : stay;
        const before = rewardCount();
        if (next?.bond !== undefined) bond = level(next.bond);
        if (next?.knot !== undefined) knot = next.knot;
        const earned = rewardCount();
        if (to === state && stays === stay && earned === before) return;
        state = to; stay = stays; asked = false; strolled = false; clear();
        if (earned > before && state === 'idle') steps.push(face(0), ...rewards[earned - 1]());
        if (!running() && !lost) { settle(); draw(); }
      },
      /** A tap: she hops and turns to the person, then `done` runs. It runs at once when she cannot move. */
      tap(done, how) {
        if (gone || (deliverMode && !deliverWaiting) || !running()) { done(); return; }
        const woke = asleep;
        petting = false; clear(); steps.push(face(0));
        if (woke) steps.push(fidget({ perk: 1 }, 0.22));       // woken: a start, ears up and eyes open, before anything else
        // The profile names the move that goes with what she says; a plain press is her hop, by how close the bond is.
        if (how === 'bond') {
          const pose = rewards[rewardCount() - 1] || POSES.shy;
          steps.push(then(done, true), ...pose());
        }
        else if (how === 'tilt') steps.push(then(done, true), fidget({ tilt: 0.32, perk: 1 }, 0.9));
        else if (how === 'nod') steps.push(then(done, true), fidget({ nod: 0.25 }, 0.25), fidget({ nod: -0.06 }, 0.2), fidget({ nod: 0.25 }, 0.25));
        else if (how === 'cheer') steps.push(then(done, true), jump(0.18, false, { cheer: 1 }), fidget({ cheer: 1 }, 0.3));
        else if (how === 'twirl') steps.push(then(done, true), twirl());
        else if (how === 'wag') steps.push(then(done, true), jump(0.08, true), fidget({ wag: 1 }, 1.5));
        else if (Object.prototype.hasOwnProperty.call(POSES, how)) steps.push(then(done, true), ...POSES[how]());
        else {
          steps.push(jump([0.2, 0.1, 0.15, 0.2, 0.2, 0.22][bond], true), then(done, true));
          if (bond === 4) steps.push(wait(0.15), hello()); else if (bond === 5) steps.push(twirl(), jump(0.14));
        }
        return;
      },
      look(nx, ny) {
        if (gone) return;
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) { gazeOn = false; return; }
        if (!running()) return;
        gazeOn = true; gazeX = clamp(nx, -1, 1); gazeY = clamp(ny, -1, 1);
        quiet = 0; calm = Math.max(calm, 0.6);
      },
      pet(on) {
        if (gone || deliverMode) return;
        const next = !!on;
        if (!running()) { if (!next) petting = false; return; }
        if (next === petting) return;
        petting = next; quiet = 0; calm = 1.2;
        if (next) { clear(); steps.push(face(0)); }
        else if (rewardCount()) steps.push(...rewards[rewardCount() - 1]());
        else steps.push(jump(0.08, true), fidget({ wag: 0.7 }, 0.8));
      },
      replayDeliver(sideArg) {
        if (gone || !deliverMode) return;
        if (still.matches) {
          deliverWaiting = true;
          emitDeliver('present', { ...propAnchorPx(), immediate: true });
          return;
        }
        startDeliver(sideArg);
        pose(0, false); swing(1, true);
        draw();
        wake();
      },
      dispose,
    };
  }

  return { start, preload: modelOf };
})();

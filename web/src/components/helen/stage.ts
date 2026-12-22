/** Raw WebGL2 stage for Helen: decodes the sculpted mesh and draws one frame from a pose. */
import { fragment, LAMP, SHADOW_FRAGMENT, VERTEX, type Material } from './shaders.ts';
import { lightsAt } from './light.ts';
import type { Pose } from './performer';

type Vec3 = readonly [number, number, number];
interface PartInfo {
  name: string;
  vertices: number;
  indices: number;
  vertexOffset: number;
  indexOffset: number;
  min: Vec3;
  max: Vec3;
}
interface MeshHeader {
  parts: PartInfo[];
  pencil: { center: Vec3; axis: Vec3; half: number };
}
interface Program {
  handle: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}
interface Part extends PartInfo {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
}

const MAGIC = 0x314e4c48; // "HLN1"
const STRIDE = 12;
const SHADOW_SIZE = 320;
const EYE: Vec3 = [0, 0.02, 9.6];
/**
 * World units that must always fit: height in wide boxes, width in tall ones. The top never moves.
 * The interface counts on it: her whole head stays in the upper 80%, and the pencil clear of a button in each top corner.
 */
export const FRAME = { height: 3.95, width: 2.9, top: 2 } as const;
/** What public/helen/poster.webp covers, from the same top: all of her, for boxes of any shape. */
export const POSTER = { width: FRAME.width, height: 6.8 } as const;
/** Where her eyes fall in a box of this size, and how many pixels one world unit takes. */
export function faceAt(width: number, height: number): { x: number; y: number; unit: number } {
  const unit = Math.min(height / FRAME.height, width / FRAME.width);
  return { x: width / 2, y: (FRAME.top + 0.1) * unit, unit };
}

const MATERIAL: Record<string, Material> = {
  head: 'SKIN',
  neck: 'SKIN',
  hair: 'HAIR',
  bun: 'HAIR',
  collar: 'KNIT',
  body: 'KNIT',
  pencil: 'PROP',
  studs: 'PROP',
};
/** Which group moves each part. "bend" follows the body below and the head above. */
const GROUP: Record<string, { from: 'body' | 'head' | 'top'; to: 'body' | 'head' | 'top'; blend: Vec3; kind: number }> = {
  head: { from: 'head', to: 'head', blend: [0, 1, 0], kind: 1 },
  studs: { from: 'head', to: 'head', blend: [0, 1, 0], kind: 0 },
  hair: { from: 'head', to: 'head', blend: [0, 1, 0], kind: 2 },
  bun: { from: 'top', to: 'top', blend: [0, 1, 0], kind: 0 },
  pencil: { from: 'top', to: 'top', blend: [0, 1, 0], kind: 0 },
  neck: { from: 'body', to: 'head', blend: [-1.3, -0.75, 1], kind: 3 },
  collar: { from: 'body', to: 'head', blend: [-1.35, -0.8, 0.35], kind: 3 },
  body: { from: 'body', to: 'body', blend: [0, 1, 0], kind: 3 },
};

// ------------------------------------------------------------------ small column-major matrix kit
type Mat4 = Float32Array;
const mul = (a: Mat4, b: Mat4): Mat4 => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};
const move = (x: number, y: number, z: number): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
/** Roll, then pitch, then yaw. */
const turn = (yaw: number, pitch: number, roll: number): Mat4 => {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cx = Math.cos(pitch),
    sx = Math.sin(pitch),
    cz = Math.cos(roll),
    sz = Math.sin(roll);
  const ry = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  const rx = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const rz = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return mul(ry, mul(rx, rz));
};
const about = (pivot: Vec3, rotation: Mat4, shift: Vec3): Mat4 =>
  mul(move(pivot[0] + shift[0], pivot[1] + shift[1], pivot[2] + shift[2]), mul(rotation, move(-pivot[0], -pivot[1], -pivot[2])));
const normal = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const NECK: Vec3 = [0, -0.98, -0.12];
const BUN: Vec3 = [0.02, 1.0, -0.3];

/** Where the body, the head and the bun with its pencil stand in a pose. */
export function stand(pose: Pose): Record<'body' | 'head' | 'top', Mat4> {
  const body = about([0, -3.4, 0], turn(pose.bodyYaw, pose.lean, pose.bodyRoll), [0, 0, 0]);
  const shift: Vec3 = [pose.shiftX, pose.lift + pose.breath * 0.03, pose.shiftZ];
  const head = mul(body, about(NECK, turn(pose.yaw, pose.pitch, pose.roll), shift));
  return { body, head, top: mul(head, about(BUN, turn(0, pose.bunPitch, pose.bunRoll), [0, 0, 0])) };
}
/** Window through which the fixed camera looks: the framing changes with the box, the perspective never does. */
export function lens(width: number, height: number): Mat4 {
  const aspect = width / height;
  const high = Math.max(FRAME.height, FRAME.width / aspect),
    half = (high * aspect) / 2;
  const near = 5,
    far = 14,
    k = near / EYE[2];
  const r = half * k,
    t = (FRAME.top - EYE[1]) * k,
    b = (FRAME.top - high - EYE[1]) * k;
  const window = new Float32Array([
    near / r,
    0,
    0,
    0,
    0,
    (2 * near) / (t - b),
    0,
    0,
    0,
    (t + b) / (t - b),
    -(far + near) / (far - near),
    -1,
    0,
    0,
    (-2 * far * near) / (far - near),
    0,
  ]);
  return mul(window, move(-EYE[0], -EYE[1], -EYE[2]));
}

/** The mesh comes from our own origin, but a truncated download must fail here and not inside the driver. */
export function parseMesh(file: ArrayBuffer): { header: MeshHeader; body: Uint8Array } {
  const head = new DataView(file);
  if (file.byteLength < 8 || head.getUint32(0, true) !== MAGIC) throw new Error('Not a Helen mesh');
  const size = head.getUint32(4, true);
  if (8 + size > file.byteLength) throw new Error('Truncated Helen mesh');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size))) as MeshHeader;
  const body = new Uint8Array(file, 8 + size);
  for (const p of header.parts)
    if (p.vertexOffset + p.vertices * STRIDE > body.length || p.indexOffset + p.indices > body.length || p.vertices > 65535)
      throw new Error('Truncated Helen mesh');
  return { header, body };
}
/** Indices are stored as distance to the next unseen vertex, seven bits per byte. */
export function unpackIndices(body: Uint8Array, offset: number, count: number, vertices: number): Uint16Array {
  const out = new Uint16Array(count);
  let next = 0,
    at = offset;
  for (let i = 0; i < count; i++) {
    let code = 0,
      shift = 0,
      byte: number;
    do {
      byte = body[at++] ?? 0;
      code |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    const index = next - code;
    if (index < 0 || index >= vertices) throw new Error('Corrupt Helen mesh');
    out[i] = index;
    if (code === 0) next++;
  }
  return out;
}

export class Stage {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs = {} as Record<Material, Program>;
  private readonly shadowProgram: Program;
  private readonly parts: Part[] = [];
  private readonly pencil: MeshHeader['pencil'];
  private readonly shadowTexture: WebGLTexture;
  private readonly shadowTarget: WebGLFramebuffer;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, file: ArrayBuffer) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    const { header, body } = parseMesh(file);
    this.pencil = header.pencil;
    // Compile everything before asking for results, so drivers that can do it in parallel do.
    const pending = (['SKIN', 'HAIR', 'KNIT', 'PROP'] as const).map((m) => [m, this.build(fragment(m))] as const);
    const shadow = this.build(SHADOW_FRAGMENT);
    for (const [material, handle] of pending) this.programs[material] = this.link(handle);
    this.shadowProgram = this.link(shadow);
    for (const info of header.parts) this.parts.push(this.upload(info, body));

    this.shadowTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    this.shadowTarget = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTexture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private build(fragmentSource: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  }

  private link(handle: WebGLProgram): Program {
    const { gl } = this;
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      const logs = (gl.getAttachedShaders(handle) ?? []).map((s) => gl.getShaderInfoLog(s)).join('\n');
      throw new Error(`Helen shader: ${gl.getProgramInfoLog(handle)}\n${logs}`);
    }
    for (const shader of gl.getAttachedShaders(handle) ?? []) gl.deleteShader(shader);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return {
      handle,
      at: (name) => {
        if (!seen.has(name)) seen.set(name, gl.getUniformLocation(handle, name));
        return seen.get(name)!;
      },
    };
  }

  private upload(info: PartInfo, body: Uint8Array): Part {
    const { gl } = this;
    const vao = gl.createVertexArray()!,
      vertices = gl.createBuffer()!,
      indices = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, body.subarray(info.vertexOffset, info.vertexOffset + info.vertices * STRIDE), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, unpackIndices(body, info.indexOffset, info.indices, info.vertices), gl.STATIC_DRAW);
    const layout = [
      [3, gl.UNSIGNED_SHORT, 0],
      [2, gl.BYTE, 6],
      [2, gl.UNSIGNED_BYTE, 8],
      [2, gl.BYTE, 10],
    ] as const;
    layout.forEach(([size, type, offset], slot) => {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, type, true, STRIDE, offset);
    });
    gl.bindVertexArray(null);
    return { ...info, vao, buffers: [vertices, indices] };
  }

  /** Sets the backing size. Returns true when it changed. */
  resize(width: number, height: number, density: number): boolean {
    const w = Math.max(1, Math.round(width * density)),
      h = Math.max(1, Math.round(height * density));
    if (this.canvas.width === w && this.canvas.height === h) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    return true;
  }

  draw(pose: Pose, hour: number): void {
    const { gl, canvas } = this;
    if (gl.isContextLost()) return;
    const light = lightsAt(hour);

    const groups = stand(pose),
      camera = lens(canvas.width, canvas.height);

    // Orthographic camera on the key light, tight around the bust.
    const kz = normal(light.keyDir),
      kx = normal(cross([0, 1, 0], kz)),
      ky = cross(kz, kx);
    const c: Vec3 = [0, -0.35, 0],
      { span, deep } = LAMP;
    const dot = (a: Vec3) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    const sun = new Float32Array([
      kx[0] / span,
      ky[0] / span,
      -kz[0] / deep,
      0,
      kx[1] / span,
      ky[1] / span,
      -kz[1] / deep,
      0,
      kx[2] / span,
      ky[2] / span,
      -kz[2] / deep,
      0,
      -dot(kx) / span,
      -dot(ky) / span,
      dot(kz) / deep,
      1,
    ]);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE); // the sides nobody sees are not in the mesh, so both faces have to stop the light
    gl.useProgram(this.shadowProgram.handle);
    gl.uniformMatrix4fv(this.shadowProgram.at('uProj'), false, sun);
    for (const part of this.parts) this.drawPart(this.shadowProgram, part, groups, pose);
    gl.enable(gl.CULL_FACE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);

    for (const material of ['SKIN', 'HAIR', 'KNIT', 'PROP'] as const) {
      const program = this.programs[material],
        at = program.at;
      gl.useProgram(program.handle);
      gl.uniformMatrix4fv(at('uProj'), false, camera);
      gl.uniformMatrix4fv(at('uShadowMat'), false, sun);
      gl.uniform1i(at('uShadowTex'), 0);
      gl.uniform3fv(at('uEye'), EYE);
      gl.uniform3fv(at('uKeyDir'), kz);
      gl.uniform3fv(at('uKeyCol'), light.key);
      gl.uniform3fv(at('uFillDir'), normal(light.fillDir));
      gl.uniform3fv(at('uFillCol'), light.fill);
      gl.uniform3fv(at('uRimDir'), normal(light.rimDir));
      gl.uniform3fv(at('uRimCol'), light.rim);
      gl.uniform3fv(at('uSky'), light.sky);
      gl.uniform3fv(at('uGround'), light.ground);
      gl.uniform3fv(at('uBack'), light.back);
      gl.uniform1f(at('uExposure'), light.exposure);
      if (material === 'SKIN') this.setFace(program, pose, groups.head);
      if (material === 'PROP') {
        gl.uniform3fv(at('uPencilC'), this.pencil.center);
        gl.uniform3fv(at('uPencilA'), this.pencil.axis);
        gl.uniform1f(at('uPencilH'), this.pencil.half);
      }
      for (const part of this.parts) {
        if (MATERIAL[part.name] !== material) continue;
        if (material === 'SKIN') gl.uniform1f(at('uFace'), part.name === 'head' ? 1 : 0);
        if (material === 'KNIT') gl.uniform1f(at('uCollar'), part.name === 'collar' ? 1 : 0);
        if (material === 'PROP') gl.uniform1f(at('uPencil'), part.name === 'pencil' ? 1 : 0);
        this.drawPart(program, part, groups, pose);
      }
    }
    gl.bindVertexArray(null);
  }

  private setFace({ at }: Program, pose: Pose, head: Mat4): void {
    const { gl } = this;
    // Inverse of a rotation is its transpose.
    gl.uniformMatrix3fv(at('uHeadInv'), false, [head[0]!, head[4]!, head[8]!, head[1]!, head[5]!, head[9]!, head[2]!, head[6]!, head[10]!]);
    gl.uniform4f(at('uLids'), pose.lidLeft, pose.lidRight, pose.lidLower, pose.eyeSize);
    gl.uniform4f(at('uLook'), pose.lookX, pose.lookY, pose.eyeSmile, pose.pupil);
    gl.uniform4fv(at('uBrow[0]'), [...pose.browLeft, pose.browWeight, ...pose.browRight, pose.browWeight]);
    gl.uniform4f(at('uLips'), pose.mouthUp, pose.mouthDown, pose.mouthWide, pose.smile);
    gl.uniform4f(at('uTeeth'), pose.teeth, pose.tongue, pose.press, pose.mouthShift);
    gl.uniform1f(at('uBlush'), pose.blush);
  }

  private drawPart({ at }: Program, part: Part, groups: Record<'body' | 'head' | 'top', Mat4>, pose: Pose): void {
    const { gl } = this,
      group = GROUP[part.name]!;
    gl.uniform3fv(at('uMin'), part.min);
    gl.uniform3f(at('uSize'), part.max[0] - part.min[0], part.max[1] - part.min[1], part.max[2] - part.min[2]);
    gl.uniformMatrix4fv(at('uFrom'), false, groups[group.from]);
    gl.uniformMatrix4fv(at('uTo'), false, groups[group.to]);
    gl.uniform3fv(at('uBlend'), group.blend);
    gl.uniform4f(at('uShape'), pose.breath, pose.jaw, pose.cheeks, pose.sway);
    gl.uniform1i(at('uKind'), group.kind);
    gl.bindVertexArray(part.vao);
    gl.drawElements(gl.TRIANGLES, part.indices, gl.UNSIGNED_SHORT, 0);
  }

  dispose(): void {
    const { gl } = this;
    for (const part of this.parts) {
      gl.deleteVertexArray(part.vao);
      for (const buffer of part.buffers) gl.deleteBuffer(buffer);
    }
    for (const program of [...Object.values(this.programs), this.shadowProgram]) gl.deleteProgram(program.handle);
    gl.deleteTexture(this.shadowTexture);
    gl.deleteFramebuffer(this.shadowTarget);
  }
}

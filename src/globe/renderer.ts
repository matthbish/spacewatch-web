import { type Mat4, type Projection, type Vec3, fromLatLon, identity, multiply } from './math';
import {
  AIR_FRAGMENT, EARTH_FRAGMENT, EARTH_VERTEX, FLAT_FRAGMENT, LINE_VERTEX, POINT_FRAGMENT, POINT_VERTEX,
} from './shaders';

export type Tint = [r: number, g: number, b: number, a: number];
export interface PointLayer { from: WebGLBuffer; to: WebGLBuffer; count: number; progress: number; seconds: number; tint: Tint; size: number }
export interface LineSet { buffer: WebGLBuffer; count: number; tint: Tint; width: number; turn?: Mat4 }
export interface Scene { projection: Projection; sun: Vec3; stars: Mat4; lines: LineSet[]; points: PointLayer[]; pixelRatio: number }

interface Program { id: WebGLProgram; uniform: (name: string) => WebGLUniformLocation | null; attribute: (name: string) => number }

const COLUMNS = 128;
const ROWS = 64;
const AIR_RADIUS = 1.045;
const STAR_COUNT = 900;
const STAR_DISTANCE = 60;

function sphere() {
  const points: number[] = [];
  const faces: number[] = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) points.push(...fromLatLon(90 - (180 * r) / ROWS, (360 * c) / COLUMNS));
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLUMNS; c++) {
      const i = r * (COLUMNS + 1) + c;
      faces.push(i, i + COLUMNS + 1, i + 1, i + 1, i + COLUMNS + 1, i + COLUMNS + 2);
    }
  }
  return { points: new Float32Array(points), faces: new Uint16Array(faces) };
}

/** Scattered evenly, the same every time. Decoration: these aren't real constellations. */
function stars() {
  const out = new Float32Array(STAR_COUNT * 6);
  let seed = 7;
  const random = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  for (let i = 0; i < STAR_COUNT; i++) {
    out.set(fromLatLon((Math.asin(2 * random() - 1) * 180) / Math.PI, random() * 360, STAR_DISTANCE), i * 6);
  }
  return out;
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private earth: Program;
  private air: Program;
  private dots: Program;
  private line: Program;
  private sphereArray: WebGLVertexArrayObject;
  private sphereFaces: number;
  private starBuffer: WebGLBuffer;
  private day: WebGLTexture;
  private night: WebGLTexture;
  private textured = 0;

  /** Throws when the browser can't do WebGL 2. */
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL 2 is unavailable');
    this.gl = gl;
    this.earth = this.program(EARTH_VERTEX, EARTH_FRAGMENT);
    this.air = this.program(EARTH_VERTEX, AIR_FRAGMENT);
    this.dots = this.program(POINT_VERTEX, POINT_FRAGMENT);
    this.line = this.program(LINE_VERTEX, FLAT_FRAGMENT);
    const { points, faces } = sphere();
    this.sphereFaces = faces.length;
    this.sphereArray = gl.createVertexArray();
    gl.bindVertexArray(this.sphereArray);
    this.upload(points);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.starBuffer = this.upload(stars());
    this.day = this.blank();
    this.night = this.blank();
  }

  private program(vertex: string, fragment: string): Program {
    const { gl } = this;
    const id = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(id, shader);
    }
    if (vertex === EARTH_VERTEX) gl.bindAttribLocation(id, 0, 'position');
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader: ${gl.getProgramInfoLog(id)} ${gl.getAttachedShaders(id)?.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
    }
    const uniforms = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      attribute: (name) => gl.getAttribLocation(id, name),
      uniform: (name) => {
        if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(id, name));
        return uniforms.get(name)!;
      },
    };
  }

  private blank(): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return texture;
  }

  setPhotos(day: ImageBitmap, night: ImageBitmap) {
    const { gl } = this;
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    for (const [texture, image] of [[this.day, day], [this.night, night]] as const) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
    this.textured = 1;
  }

  upload(data: Float32Array): WebGLBuffer {
    const { gl } = this;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  }

  release(buffer: WebGLBuffer) { this.gl.deleteBuffer(buffer); }

  draw({ projection, sun, stars: starTurn, lines, points, pixelRatio }: Scene) {
    const { gl } = this;
    const { matrix, eye } = projection;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.018, 0.02, 0.03, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    gl.useProgram(this.earth.id);
    gl.uniformMatrix4fv(this.earth.uniform('view'), false, matrix);
    gl.uniform1f(this.earth.uniform('radius'), 1);
    gl.uniform3fv(this.earth.uniform('eye'), eye);
    gl.uniform3fv(this.earth.uniform('sun'), sun);
    gl.uniform1f(this.earth.uniform('textured'), this.textured);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.night);
    gl.uniform1i(this.earth.uniform('night'), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.day);
    gl.uniform1i(this.earth.uniform('day'), 0);
    this.drawSphere(gl.BACK);

    // Everything else is see-through: it's hidden by the Earth but never hides anything itself.
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.air.id);
    gl.uniformMatrix4fv(this.air.uniform('view'), false, matrix);
    gl.uniform1f(this.air.uniform('radius'), AIR_RADIUS);
    gl.uniform3fv(this.air.uniform('eye'), eye);
    gl.uniform3fv(this.air.uniform('sun'), sun);
    this.drawSphere(gl.FRONT);
    gl.disable(gl.CULL_FACE);

    this.drawPoints(
      { from: this.starBuffer, to: this.starBuffer, count: STAR_COUNT, progress: 0, seconds: 0, tint: [0.75, 0.78, 0.88, 0.5], size: 1.5 },
      multiply(matrix, starTurn), pixelRatio,
    );
    for (const set of lines) this.drawLines(set, projection, pixelRatio);
    for (const layer of points) this.drawPoints(layer, matrix, pixelRatio);
  }

  private drawSphere(cull: number) {
    const { gl } = this;
    gl.cullFace(cull);
    gl.bindVertexArray(this.sphereArray);
    gl.drawElements(gl.TRIANGLES, this.sphereFaces, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  private bind(program: Program, buffer: WebGLBuffer, fields: [name: string, offset: number][], stride: number, perInstance: number) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [name, offset] of fields) {
      const at = program.attribute(name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 3, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(at, perInstance);
    }
  }

  private drawPoints(p: PointLayer, matrix: Mat4, pixelRatio: number) {
    const { gl, dots } = this;
    if (!p.count) return;
    gl.useProgram(dots.id);
    gl.uniformMatrix4fv(dots.uniform('view'), false, matrix);
    gl.uniform1f(dots.uniform('progress'), p.progress);
    gl.uniform1f(dots.uniform('seconds'), p.seconds);
    gl.uniform1f(dots.uniform('size'), p.size * pixelRatio + 1);
    gl.uniform4fv(dots.uniform('tint'), p.tint);
    this.bind(dots, p.from, [['from', 0], ['fromSpeed', 12]], 24, 0);
    this.bind(dots, p.to, [['to', 0], ['toSpeed', 12]], 24, 0);
    gl.drawArrays(gl.POINTS, 0, p.count);
  }

  private drawLines(set: LineSet, { matrix }: Projection, pixelRatio: number) {
    const { gl, line } = this;
    if (!set.count) return;
    gl.useProgram(line.id);
    gl.uniformMatrix4fv(line.uniform('view'), false, matrix);
    gl.uniformMatrix4fv(line.uniform('turn'), false, set.turn ?? identity());
    gl.uniform2f(line.uniform('screen'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(line.uniform('width'), set.width * pixelRatio);
    gl.uniform4fv(line.uniform('tint'), set.tint);
    this.bind(line, set.buffer, [['a', 0], ['b', 12]], 24, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, set.count);
    this.bind(line, set.buffer, [['a', 0], ['b', 12]], 24, 0);
  }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

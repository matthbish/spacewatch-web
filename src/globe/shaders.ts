const HEAD = '#version 300 es\nprecision highp float;\n';

export const EARTH_VERTEX = `${HEAD}
in vec3 position;
uniform mat4 view;
uniform float radius;
out vec3 at;
void main() {
  at = position;
  gl_Position = view * vec4(position * radius, 1.0);
}`;

/**
 * Daylight, city lights, and the twilight between them. The photo is muted toward the app's slate
 * so the satellites stay the brightest things on screen.
 */
export const EARTH_FRAGMENT = `${HEAD}
in vec3 at;
uniform vec3 eye;
uniform vec3 sun;
uniform sampler2D day;
uniform sampler2D night;
uniform float textured;
out vec4 color;
const float PI = 3.14159265359;
void main() {
  vec3 n = normalize(at);
  vec2 uv = vec2(atan(n.y, n.x) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(n.z, -1.0, 1.0)) / PI);
  // atan jumps at the date line; without explicit gradients the chip would blur a seam there.
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  vec3 ground = textureGrad(day, uv, dx, dy).rgb;
  float gray = dot(ground, vec3(0.3, 0.59, 0.11));
  ground = mix(vec3(gray), ground, 0.78);
  // The photo's oceans are nearly black; lifting the shadows keeps day from looking like night.
  ground = pow(ground, vec3(0.74)) * vec3(0.98, 1.0, 1.06);
  ground = mix(vec3(0.10, 0.12, 0.18), ground, textured);
  float lights = textureGrad(night, uv, dx, dy).r * textured;
  float height = dot(n, sun);
  float light = smoothstep(-0.10, 0.22, height);
  vec3 lit = ground * (0.34 + 0.88 * pow(max(height, 0.0), 0.7));
  vec3 dark = ground * vec3(0.10, 0.12, 0.18) + vec3(0.006, 0.008, 0.016) + lights * vec3(1.25, 0.95, 0.58);
  color.rgb = mix(dark, lit, light);
  color.rgb += vec3(0.16, 0.08, 0.04) * exp(-pow((height - 0.03) * 10.0, 2.0)) * 0.30;
  float edge = 1.0 - max(dot(n, normalize(eye - n)), 0.0);
  color.rgb += vec3(0.30, 0.42, 0.72) * pow(edge, 3.0) * (0.10 + 0.75 * smoothstep(-0.25, 0.35, height));
  color.a = 1.0;
}`;

/** The thin blue shell of air, seen edge-on around the globe. */
export const AIR_FRAGMENT = `${HEAD}
in vec3 at;
uniform vec3 eye;
uniform vec3 sun;
uniform float radius;
out vec4 color;
void main() {
  vec3 p = at * radius;
  vec3 ray = normalize(p - eye);
  float miss = length(eye - ray * dot(eye, ray));
  float glow = pow(clamp((radius - miss) / (radius - 1.0), 0.0, 1.0), 2.6);
  vec3 closest = normalize(eye - ray * dot(eye, ray));
  float day = 0.08 + 0.92 * smoothstep(-0.3, 0.4, dot(closest, sun));
  color = vec4(vec3(0.36, 0.52, 0.92) * glow * day * 0.75, 0.0);
}`;

/** Each dot glides along the curve through two known positions and speeds; mirrors glide() in track.ts. */
export const POINT_VERTEX = `${HEAD}
in vec3 from;
in vec3 fromSpeed;
in vec3 to;
in vec3 toSpeed;
uniform mat4 view;
uniform float progress;
uniform float seconds;
uniform float size;
void main() {
  float s = progress;
  float s2 = s * s;
  float s3 = s2 * s;
  vec3 p = (2.0 * s3 - 3.0 * s2 + 1.0) * from + (s3 - 2.0 * s2 + s) * seconds * fromSpeed
    + (3.0 * s2 - 2.0 * s3) * to + (s3 - s2) * seconds * toSpeed;
  gl_Position = view * vec4(p, 1.0);
  gl_PointSize = size;
  // Either end missing means the orbit couldn't be computed.
  if (dot(from, from) < 0.5 || dot(to, to) < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const POINT_FRAGMENT = `${HEAD}
uniform vec4 tint;
uniform float size;
out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5) * size;
  float a = tint.a * (1.0 - smoothstep(size * 0.5 - 1.2, size * 0.5, r));
  if (a <= 0.0) discard;
  color = vec4(tint.rgb * a, a);
}`;

/** Lines as thin screen-space rectangles, since browsers only draw one-pixel lines themselves. */
export const LINE_VERTEX = `${HEAD}
in vec3 a;
in vec3 b;
uniform mat4 view;
uniform mat4 turn;
uniform vec2 screen;
uniform float width;
const float NEAR = 0.05;
void main() {
  vec4 p = view * turn * vec4(a, 1.0);
  vec4 q = view * turn * vec4(b, 1.0);
  if (p.w < NEAR && q.w < NEAR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (p.w < NEAR) p = mix(p, q, (NEAR - p.w) / (q.w - p.w));
  if (q.w < NEAR) q = mix(q, p, (NEAR - q.w) / (p.w - q.w));
  vec2 along = (q.xy / q.w - p.xy / p.w) * screen;
  float len = length(along);
  vec2 side = len > 0.0001 ? vec2(-along.y, along.x) / len : vec2(0.0);
  vec4 end = (gl_VertexID & 1) == 0 ? p : q;
  float hand = gl_VertexID < 2 ? -1.0 : 1.0;
  end.xy += side * hand * width / screen * end.w;
  gl_Position = end;
}`;

export const FLAT_FRAGMENT = `${HEAD}
uniform vec4 tint;
out vec4 color;
void main() { color = vec4(tint.rgb * tint.a, tint.a); }`;

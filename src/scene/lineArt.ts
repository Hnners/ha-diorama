import { BlendFunction, Effect, EffectAttribute } from 'postprocessing'
import { MOST_LINES, WIDEST_SPACING } from '#/scene/hatch.ts'
import { Color, Uniform, Vector2, type Camera, type Texture, type WebGLRenderer } from 'three'

// The room as a pen drawing on white paper. A line goes wherever a surface
// turns, as where a wall meets the floor or the top of a low wall meets its
// face, wherever one thing stands in front of another, and round everything
// against the empty background. Which way each surface faces is worked out
// from the depth of what was drawn, so the lines follow whatever the walls
// do in their own shaders.
//
// Color is drawn as hatching, the darker the closer: nothing on white, then
// upright lines, closer upright lines, a diagonal over them, and at the
// darkest a close crosshatch. Every line, edge or hatching, is the same one
// pixel of the screen wide. The room is lit evenly for a drawing, see Sky,
// so the hatching follows each thing's own color; a lamp that is on
// lightens what is round it, and what glows is tinted with its light.

const fragment = /* glsl */ `
const float MOST_LINES = ${MOST_LINES.toFixed(1)};
const float WIDEST_SPACING = ${WIDEST_SPACING.toFixed(1)};
uniform vec3 ink;
uniform vec3 paper;
uniform float thickness;
// The camera's projection across and up, to turn a depth into a place.
uniform vec2 projection;
// How far apart two surfaces' facings must be for a line, as one less the
// cosine between them, and how far apart their depths, as a share of how
// far away they are.
uniform float turn;
uniform float gap;
// The screen's pixels to one of the buffer's, so lines and hatching are as
// wide, and as far apart, on any screen.
uniform float scale;
// The hatching set by hand for the color here, if it is: its line
// directions in red and its spacing in green, see hatch.ts.
uniform sampler2D hatchBuffer;
// The color a piece that is on is filled with, behind its hatching, where
// it is; see fill.ts.
uniform sampler2D fillBuffer;

// How strong a hatch line's ink is next to an outline's: a finer pen, so
// the edges still stand out over the hatching.
const float HATCH_INK = 0.75;

// How much of a hatch line covers the pixel at a place on the screen, for a
// family of parallel lines that many pixels apart, turned that way. A hatch
// line is narrower than an outline: one of the screen's own pixels, which on
// a sharp screen is half the outline's width.
float hatch(const in vec2 at, const in vec2 across, const in float apart) {
  float d = abs(fract(dot(at, across) / apart + 0.5) - 0.5) * apart;
  return HATCH_INK * (1.0 - smoothstep(0.15, 0.6, d));
}

// Hatching set by hand: so many directions of line, none, upright, upright
// and a diagonal, a crosshatch, a crosshatch with upright lines too, all so
// far apart.
float setHatching(const in vec2 at, const in float lines, const in float apart) {
  const vec2 upright = vec2(1.0, 0.0);
  const vec2 rising = vec2(0.70710678, 0.70710678);
  const vec2 falling = vec2(0.70710678, -0.70710678);
  if (lines < 0.5) return 0.0;
  if (lines < 1.5) return hatch(at, upright, apart);
  if (lines < 2.5) return max(hatch(at, upright, apart), hatch(at, rising, apart));
  if (lines < 3.5) return max(hatch(at, rising, apart), hatch(at, falling, apart));
  return max(max(hatch(at, rising, apart), hatch(at, falling, apart)), hatch(at, upright, apart));
}

// The hatching for a tone, 0 black to 1 white, in steps, each one the one
// before with more lines: none, upright, closer upright, a diagonal over
// them, a crosshatch, and a close crosshatch.
float hatching(const in vec2 at, const in float tone) {
  const vec2 upright = vec2(1.0, 0.0);
  const vec2 rising = vec2(0.70710678, 0.70710678);
  const vec2 falling = vec2(0.70710678, -0.70710678);
  if (tone > 0.86) return 0.0;
  if (tone > 0.72) return hatch(at, upright, 7.0);
  if (tone > 0.58) return hatch(at, upright, 4.0);
  if (tone > 0.44) return max(hatch(at, upright, 4.0), hatch(at, rising, 6.0));
  if (tone > 0.28) return max(hatch(at, rising, 4.5), hatch(at, falling, 4.5));
  return max(max(hatch(at, rising, 3.0), hatch(at, falling, 3.0)), hatch(at, upright, 4.0));
}

// The ground that only catches shadows is drawn see-through but still has a
// depth. What is mostly see-through counts as nothing, like the empty sky.
const float SOLID = 0.6;

// Where the surface at a point of the screen is, from the camera, or zero
// where there is none.
vec3 placeAt(const in vec2 at) {
  float d = readDepth(at);
  if (d >= 1.0 || texture2D(inputBuffer, at).a < SOLID) return vec3(0.0);
  float z = getViewZ(d);
  return vec3((at * 2.0 - 1.0) / projection * -z, z);
}

// Which way the surface at a point faces, from the places either side of
// it, taking on each axis the side nearer in depth, so the facing of a
// surface is never mixed up with the one behind its edge.
vec3 facingAt(const in vec2 at, const in vec3 here, const in vec2 o) {
  vec3 l = placeAt(at - vec2(o.x, 0.0));
  vec3 r = placeAt(at + vec2(o.x, 0.0));
  vec3 b = placeAt(at - vec2(0.0, o.y));
  vec3 t = placeAt(at + vec2(0.0, o.y));
  bool useLeft = r.z == 0.0 || (l.z != 0.0 && abs(l.z - here.z) < abs(r.z - here.z));
  bool useBelow = t.z == 0.0 || (b.z != 0.0 && abs(b.z - here.z) < abs(t.z - here.z));
  vec3 dx = useLeft ? here - l : r - here;
  vec3 dy = useBelow ? here - b : t - here;
  vec3 n = cross(dx, dy);
  float len = length(n);
  return len > 0.0 ? n / len : vec3(0.0, 0.0, 1.0);
}

// How much of a line the neighbour at an offset makes with this point: one
// for empty against something, else by how differently they face and how
// far apart they lie.
float edgeWith(const in vec2 uv, const in vec2 offset, const in vec3 here, const in vec3 facing, const in vec2 o) {
  vec2 at = uv + offset;
  vec3 there = placeAt(at);
  if (there.z == 0.0) return 1.0;
  float apart = abs(there.z - here.z) / abs(here.z);
  // A plane seen at a slant changes depth steadily, so only a jump well
  // beyond the step to the next pixel counts.
  float jump = smoothstep(gap, gap * 2.5, apart);
  float bent = smoothstep(turn, turn * 2.5, 1.0 - dot(facing, facingAt(at, there, o)));
  return max(jump, bent);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec2 o = texelSize * thickness * scale;
  vec3 here = placeAt(uv);
  if (here.z == 0.0) {
    // Clear, but for the outline round what was drawn.
    bool beside =
      placeAt(uv + vec2(o.x, 0.0)).z != 0.0 || placeAt(uv - vec2(o.x, 0.0)).z != 0.0 ||
      placeAt(uv + vec2(0.0, o.y)).z != 0.0 || placeAt(uv - vec2(0.0, o.y)).z != 0.0;
    outputColor = beside ? vec4(ink, 1.0) : vec4(0.0);
    return;
  }
  vec3 facing = facingAt(uv, here, o);
  // Only one side of each pair, so a line is one pixel wide, not two.
  float line = max(edgeWith(uv, vec2(o.x, 0.0), here, facing, o), edgeWith(uv, vec2(0.0, o.y), here, facing, o));

  // How light the thing here is, as the eye sees it, and its hatching,
  // counted in screen pixels from the corner so it holds still.
  float light = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float tone = pow(clamp(light, 0.0, 1.0), 1.0 / 2.2);
  vec4 set = texture2D(hatchBuffer, uv);
  // From the middle of the screen's pixels, so a line falls on one of them
  // rather than half on two.
  vec2 at = (gl_FragCoord.xy - 0.5) / scale;
  line = max(
    line,
    set.a > 0.5 ? setHatching(at, set.r * MOST_LINES, set.g * WIDEST_SPACING) : hatching(at, tone)
  );
  // A piece that is on and has a fill is that color behind its lines.
  vec4 fill = texture2D(fillBuffer, uv);
  if (fill.a > 0.5) {
    outputColor = vec4(mix(fill.rgb, ink, line), 1.0);
    return;
  }
  // What else glows is tinted with its light, on the paper, unhatched.
  float brightest = max(max(inputColor.r, inputColor.g), inputColor.b);
  float glow = smoothstep(1.2, 3.0, brightest);
  vec3 page = mix(paper, mix(paper, inputColor.rgb / max(brightest, 1e-3), 0.5), glow);
  line *= 1.0 - glow;
  outputColor = vec4(mix(page, ink, line), 1.0);
}
`

export class LineArtEffect extends Effect {
  private readonly camera: Camera

  constructor(
    camera: Camera,
    hatches: Texture,
    fills: Texture,
    { ink = '#161616', paper = '#fbfbf9', thickness = 1, turn = 0.06, gap = 0.015 } = {},
  ) {
    super('LineArtEffect', fragment, {
      blendFunction: BlendFunction.SET,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ['ink', new Uniform(new Color(ink))],
        ['paper', new Uniform(new Color(paper))],
        ['thickness', new Uniform(thickness)],
        ['projection', new Uniform(new Vector2(1, 1))],
        ['turn', new Uniform(turn)],
        ['gap', new Uniform(gap)],
        ['scale', new Uniform(1)],
        ['hatchBuffer', new Uniform(hatches)],
        ['fillBuffer', new Uniform(fills)],
      ]),
    })
    this.camera = camera
  }

  // The camera's projection, kept up to date, for a card that changes shape.
  update(renderer: WebGLRenderer) {
    const e = this.camera.projectionMatrix.elements
    ;(this.uniforms.get('projection')!.value as Vector2).set(e[0], e[5])
    this.uniforms.get('scale')!.value = renderer.getPixelRatio()
  }
}

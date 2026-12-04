import { BlendFunction, Effect, EffectAttribute } from 'postprocessing'
import { Color, Uniform } from 'three'

// The room as a line drawing: dark lines where one surface meets another or
// stands in front of what is behind it, on a plain paper white, as in an
// architect's or an instruction sheet's drawing. Lines come from the depth
// of what was drawn, so they follow whatever the walls do in their own
// shaders. On a flat surface the reciprocal of its depth changes evenly
// across the screen, so where it bends, at a fold or an edge, is a line.
// Light still shows: a lamp that glows tints the paper round it, and the
// paper is a touch darker where little light falls, so the room keeps its
// shape. Where nothing was drawn the picture stays clear, with an outline
// round what was.

const fragment = /* glsl */ `
uniform vec3 ink;
uniform vec3 paper;
uniform float thickness;
uniform float sharpness;
uniform float contrast;

float shade(const in vec2 at) {
  return dot(texture2D(inputBuffer, at).rgb, vec3(0.2126, 0.7152, 0.0722));
}

// The ground that only catches shadows is drawn see-through but still has a
// depth. What is mostly see-through counts as nothing, like the empty sky.
const float SOLID = 0.6;

float inverseDepth(const in vec2 at) {
  float d = readDepth(at);
  if (d >= 1.0 || texture2D(inputBuffer, at).a < SOLID) return 0.0;
  return 1.0 / getViewZ(d);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec2 o = texelSize * thickness;
  float c = depth >= 1.0 || inputColor.a < SOLID ? 0.0 : 1.0 / getViewZ(depth);
  float l = inverseDepth(uv - vec2(o.x, 0.0));
  float r = inverseDepth(uv + vec2(o.x, 0.0));
  float b = inverseDepth(uv - vec2(0.0, o.y));
  float t = inverseDepth(uv + vec2(0.0, o.y));
  float lb = inverseDepth(uv - o);
  float rt = inverseDepth(uv + o);
  float lt = inverseDepth(uv + vec2(-o.x, o.y));
  float rb = inverseDepth(uv + vec2(o.x, -o.y));
  bool empty = c == 0.0;
  bool edgeOfSomething = l == 0.0 || r == 0.0 || b == 0.0 || t == 0.0;
  if (empty) {
    // Clear, but for the outline round what was drawn.
    outputColor = edgeOfSomething && !(l == 0.0 && r == 0.0 && b == 0.0 && t == 0.0) ? vec4(ink, 1.0) : vec4(0.0);
    return;
  }
  // How far the depth bends here, against how far away it is.
  float bend = max(
    max(abs(l + r - 2.0 * c), abs(b + t - 2.0 * c)),
    max(abs(lb + rt - 2.0 * c), abs(lt + rb - 2.0 * c))
  ) / abs(c);
  // And where the light changes sharply from one side to the other, as
  // between two faces of a wall turned different ways to the light, which
  // a fold seen almost edge on hardly shows in its depth.
  float here = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float across = abs(shade(uv - vec2(o.x, 0.0)) - shade(uv + vec2(o.x, 0.0)));
  float upDown = abs(shade(uv - vec2(0.0, o.y)) - shade(uv + vec2(0.0, o.y)));
  float step = max(across, upDown) / (here + 0.06);
  float line = edgeOfSomething
    ? 1.0
    : max(smoothstep(sharpness, sharpness * 2.5, bend), smoothstep(contrast, contrast * 1.8, step));
  // The paper, a little darker where little light reaches, and tinted where
  // something glows, which only lit things are bright enough to do.
  float light = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 page = paper * mix(0.86, 1.0, smoothstep(0.02, 0.5, light));
  float brightest = max(max(inputColor.r, inputColor.g), inputColor.b);
  float glow = smoothstep(0.9, 2.5, brightest);
  vec3 hue = inputColor.rgb / max(brightest, 1e-3);
  page = mix(page, mix(paper, hue, 0.55), glow);
  outputColor = vec4(mix(page, ink, line), 1.0);
}
`

export class LineArtEffect extends Effect {
  constructor({ ink = '#1d1d1f', paper = '#f6f4ef', thickness = 1, sharpness = 0.02, contrast = 0.45 } = {}) {
    super('LineArtEffect', fragment, {
      blendFunction: BlendFunction.SET,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ['ink', new Uniform(new Color(ink))],
        ['paper', new Uniform(new Color(paper))],
        ['thickness', new Uniform(thickness)],
        ['sharpness', new Uniform(sharpness)],
        ['contrast', new Uniform(contrast)],
      ]),
    })
  }
}

import { BlendFunction, Effect, EffectAttribute } from 'postprocessing'
import { Color, Uniform, Vector2, type Camera, type WebGLRenderer } from 'three'

// The room as a line drawing: dark lines on a plain paper white, as in an
// architect's or an instruction sheet's drawing. A line goes wherever a
// surface turns, as where a wall meets the floor or the top of a low wall
// meets its face, and wherever one thing stands in front of another, and
// round everything against the empty background. Which way each surface
// faces is worked out from the depth of what was drawn, so the lines follow
// whatever the walls do in their own shaders.
//
// Light still shows a little: a lamp that glows tints the paper round it,
// and the paper is a touch darker where little light falls, so the room
// keeps its shape.

const fragment = /* glsl */ `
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
  vec2 o = texelSize * thickness;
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
  private readonly camera: Camera

  constructor(camera: Camera, { ink = '#1d1d1f', paper = '#f6f4ef', thickness = 1, turn = 0.06, gap = 0.015 } = {}) {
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
      ]),
    })
    this.camera = camera
  }

  // The camera's projection, kept up to date, for a card that changes shape.
  update(_renderer: WebGLRenderer) {
    const e = this.camera.projectionMatrix.elements
    ;(this.uniforms.get('projection')!.value as Vector2).set(e[0], e[5])
  }
}

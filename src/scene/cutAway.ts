import {
  BackSide,
  Box3,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  RGBADepthPacking,
  Vector3,
  type Intersection,
  type Material,
  type Mesh,
  type Object3D,
  type Raycaster,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three'

// Cuts a piece off level at a height, as a cut away wall is: what is above is
// not drawn, casts no shadow and takes no press, and what is below keeps its
// shape. Where the cut goes through something solid, its inside is painted as
// a flat top, so a door cut in half looks sawn through rather than hollow.

// Above everything there is, for a piece that is whole.
export const WHOLE = 1e5

const inner = new Box3()

// How tall a part is at most to count as small, in meters, and how far under
// the cut one is gone from already.
const SMALL_M = 0.09

const size = new Vector3()
function isSmall(mesh: Mesh) {
  if ((mesh as { isInstancedMesh?: boolean }).isInstancedMesh) return false
  inner.setFromObject(mesh).getSize(size)
  // A thin rail across a window is long, and is cut like the rest of it.
  return Math.max(size.x, size.y, size.z) < SMALL_M * 2.5 && size.y < SMALL_M
}

// The height a piece is cut at, in the scene, shared by all of its parts.
export class Cut {
  readonly at = { value: WHOLE }
  // The versions of the parts' materials that are cut, by the one they are of.
  private readonly versions = new Map<Material, Material>()
  private readonly smallVersions = new Map<Material, Material>()
  private readonly depth = cutting(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), this.at, false)
  private readonly distance = cutting(new MeshDistanceMaterial(), this.at, false)
  // Small things at the cut, a door's handle, go whole: a sliver of one left
  // on the edge would only look like a scrap.
  private readonly small = { value: WHOLE }
  private readonly smallDepth = cutting(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), this.small, false)
  private readonly smallDistance = cutting(new MeshDistanceMaterial(), this.small, false)
  // The parts taken, by whether each is one of those.
  private readonly parts = new Map<Mesh, boolean>()

  // A material that draws just as `material` does now and whenever it
  // changes, only cut. It stands on the material itself, so what it does not
  // set is read from there.
  of(material: Material, small = false): Material {
    if (cutOf.get(material) === this) return material
    const versions = small ? this.smallVersions : this.versions
    let version = versions.get(material)
    if (!version) {
      version = Object.create(material) as Material
      const own = (name: string, value: unknown) =>
        Object.defineProperty(version, name, { value, writable: true, configurable: true, enumerable: true })
      // A number of its own, or three takes it for the one it is of and hands
      // it the height of whatever was drawn before it.
      own('id', (new MeshBasicMaterial() as unknown as { id: number }).id)
      own('uuid', crypto.randomUUID?.() ?? `${material.uuid}-${Math.random()}`)
      // What listens to the one it is of is not told about this one.
      own('_listeners', undefined)
      // Only what is painted on the outside alone has an inside to close.
      const solid = material.side === FrontSide && !material.transparent
      if (solid) {
        own('side', DoubleSide)
        own('shadowSide', material.shadowSide ?? BackSide)
      }
      cutting(version, small ? this.small : this.at, solid)
      cutOf.set(version, this)
      heightOf.set(version, small ? this.small : this.at)
      versions.set(material, version)
    }
    return version
  }

  // Has every part under `root` drawn cut, and any that has come or changed
  // its material since.
  take(root: Object3D) {
    this.small.value = this.at.value >= WHOLE ? WHOLE : this.at.value - SMALL_M
    root.traverse(object => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      let small = this.parts.get(mesh)
      const known = small !== undefined
      small ??= isSmall(mesh)
      const material = mesh.material
      if (Array.isArray(material)) {
        if (material.some(m => cutOf.get(m) !== this)) mesh.material = material.map(m => this.of(m, small))
      } else if (cutOf.get(material) !== this) mesh.material = this.of(material, small)
      if (known) return
      this.parts.set(mesh, small)
      mesh.customDepthMaterial = small ? this.smallDepth : this.depth
      mesh.customDistanceMaterial = small ? this.smallDistance : this.distance
      // A press on what is cut away goes on to what is behind it.
      const raycast = mesh.raycast
      mesh.raycast = (raycaster: Raycaster, hits: Intersection[]) => {
        const before = hits.length
        raycast.call(mesh, raycaster, hits)
        if (this.at.value >= WHOLE) return
        const cut = small ? this.small.value : this.at.value
        const kept = hits.splice(before).filter(hit => hit.point.y <= cut)
        hits.push(...kept)
      }
    })
  }

  // Gives every part its own material back and lets go of the cut ones.
  release() {
    this.at.value = WHOLE
    this.small.value = WHOLE
    const versions = [...this.versions, ...this.smallVersions]
    const from = new Map(versions.map(([material, version]) => [version, material]))
    for (const mesh of this.parts.keys()) {
      const back = (m: Material) => from.get(m) ?? m
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(back) : back(mesh.material)
      mesh.customDepthMaterial = undefined
      mesh.customDistanceMaterial = undefined
    }
    for (const [, version] of versions) version.dispatchEvent({ type: 'dispose' } as never)
    this.depth.dispose()
    this.distance.dispose()
    this.smallDepth.dispose()
    this.smallDistance.dispose()
    this.smallVersions.clear()
    this.versions.clear()
    this.parts.clear()
  }
}

const cutOf = new WeakMap<Material, Cut>()
// The height each cut material goes by, its piece's or the one for small parts.
const heightOf = new WeakMap<Material, { value: number }>()

// How high a part is cut, or none for one that is not.
export function cutHeight(mesh: Mesh): number {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  return cutOf.get(material)?.at.value ?? 0
}

// Has a copy made of a cut material be cut as well, as for a ghost.
export function cutToo(material: Material, copy: Material): Material {
  const cut = cutOf.get(material)
  const at = heightOf.get(material)
  if (!cut || !at) return copy
  cutOf.set(copy, cut)
  heightOf.set(copy, at)
  return cutting(copy, at, material.side === DoubleSide && material.shadowSide === BackSide)
}

// Another material, cut the way `material` is, for the pictures a line drawing
// reads, which draw a part in a plain one that others share.
export function cutLike(material: Material, other: Material): Material {
  const cut = cutOf.get(material)
  return cut ? cut.of(other, heightOf.get(material) !== cut.at) : other
}

const HEAD = /* glsl */ `
uniform highp float uCutAt;
varying highp vec3 vCutAt;
`

// The inside of something cut through shows only from above. Uncut, or from
// under the cut, there is no way to see in.
const INSIDE = /* glsl */ `
  if (!gl_FrontFacing && (uCutAt > ${(WHOLE / 2).toFixed(1)} || (!isOrthographic && cameraPosition.y < uCutAt))) discard;
`

function cutting<M extends Material>(material: M, at: { value: number }, solid: boolean): M {
  const before = material.onBeforeCompile
  const key = material.customProgramCacheKey
  const compile = (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => {
    before.call(material, shader, renderer)
    if (!shader.vertexShader.includes('#include <project_vertex>')) return
    shader.uniforms.uCutAt = at
    shader.vertexShader = `varying highp vec3 vCutAt;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 cutPlace = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        cutPlace = instanceMatrix * cutPlace;
      #endif
      vCutAt = (modelMatrix * cutPlace).xyz;`,
    )
    shader.fragmentShader = `${HEAD}${shader.fragmentShader}`
      .replace('void main() {', `void main() {\n  if (vCutAt.y > uCutAt) discard;\n${solid ? INSIDE : ''}`)
      // The top of the cut is level, whatever is under it.
      .replace(
        '#include <normal_fragment_maps>',
        solid
          ? '#include <normal_fragment_maps>\n  if (!gl_FrontFacing) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);'
          : '#include <normal_fragment_maps>',
      )
  }
  Object.assign(material, {
    onBeforeCompile: compile,
    customProgramCacheKey: () => `${key.call(material)}|cut${solid ? '-solid' : ''}`,
    // Both sides in one go: the inside only shows where the outside is cut.
    forceSinglePass: true,
  })
  return material
}

const CUT_MARK = 'cutAt'

// Says on the piece's group where it is cut, for what measures it.
export const markCut = (group: Object3D, cut: Cut | null) => {
  group.userData[CUT_MARK] = cut?.at
}

// The box round what is drawn of an object: down to the cut for a piece that
// has one.
export function shownBox(object: Object3D, box = new Box3()): Box3 {
  box.setFromObject(object)
  let cut = WHOLE
  object.traverse(o => {
    const at = o.userData[CUT_MARK] as { value: number } | undefined
    if (at) cut = Math.min(cut, at.value)
  })
  if (cut >= WHOLE || box.isEmpty()) return box
  inner.copy(box)
  box.max.y = Math.min(inner.max.y, cut)
  box.min.y = Math.min(inner.min.y, box.max.y)
  return box
}

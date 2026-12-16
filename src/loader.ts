// The room and house cards as Home Assistant loads them with every page: a
// few kilobytes that register the cards and show the picture of their view
// from last time
// at once, while the full card, a few megabytes, is fetched beside it. The
// full card is fetched only on a page with one of these cards on it, so no
// other dashboard waits for it, and Home Assistant sends it compressed.

import { readPoster } from '#/lib/posters.ts'
import { EDGE_FADE_MASK } from '#/theme.ts'

// How long the picture stays over the full card once that is in the page,
// while the full card puts up its own copy of it, in milliseconds.
const HANDOVER_MS = 1500

type Config = { type: string; room?: string; aspect_ratio?: string; style?: string }
// A card this file stands in for: its name, the full card's own element,
// which it holds once that has arrived, and whether it shows the whole house.
type Kind = { type: string; full: string; whole: boolean; name: string; description: string }
const KINDS: Kind[] = [
  {
    type: 'sims-room-card',
    full: 'sims-room-card-full',
    whole: false,
    name: 'S.I.M.S. room',
    description: 'One room of your S.I.M.S. house, from the view saved for it, with its devices live',
  },
  {
    type: 'sims-house-card',
    full: 'sims-house-card-full',
    whole: true,
    name: 'S.I.M.S. house',
    description: 'Your whole S.I.M.S. house as the app shows it, without the editor, with its devices live',
  },
]
type Hass = Record<string, unknown>
type FullCard = HTMLElement & { setConfig(config: Config): void; hass: Hass }
type FullClass = CustomElementConstructor & {
  getConfigForm(): Promise<unknown>
  getStubConfig(hass?: Hass): Promise<unknown>
}

// The full card sits beside this file, at the same version. Its address is
// made from this file's own by hand, as the bundler would take the usual
// URL pattern for one of its own assets.
function addressOf(file: string) {
  const here = new URL(import.meta.url)
  here.pathname = here.pathname.replace(/[^/]*$/, file)
  return here.href
}
const fullAddress = () => addressOf('sims-card-full.js')

// A room card drawn as a line drawing comes from the room's pictures, with
// no 3D to build, see src/flat. It hands over to the full card itself for a
// room that has no pictures yet.
const FLAT = 'sims-room-card-flat'
let flat: Promise<unknown> | null = null
function loadFlat(): Promise<unknown> {
  flat ??= import(/* @vite-ignore */ addressOf('sims-card-flat.js')).then(() => customElements.whenDefined(FLAT))
  return flat
}
const drawnFlat = (kind: Kind, config: Config | null) => !kind.whole && config?.style === 'drawing'

let full: Promise<unknown> | null = null
function loadFull(kind: Kind): Promise<FullClass> {
  full ??= import(/* @vite-ignore */ fullAddress())
  return full.then(() => customElements.whenDefined(kind.full)).then(() => customElements.get(kind.full) as FullClass)
}

// The same key the full card keeps its picture under, see posterKey in
// src/RoomCard.tsx.
const posterKey = (config: Config, whole: boolean) =>
  `${whole ? '*house' : (config.room ?? '')}|${config.aspect_ratio ?? ''}${config.style === 'drawing' ? '|drawing' : ''}`

abstract class CardShell extends HTMLElement {
  protected abstract kind: Kind
  private config: Config | null = null
  private connection: Hass | null = null
  private inner: FullCard | null = null
  private picture: HTMLImageElement | null = null
  private pictureUrl: string | null = null

  setConfig(config: Config) {
    if (!config || typeof config !== 'object') throw new Error('The card needs its settings')
    this.config = config
    if (this.inner) this.inner.setConfig(config)
    else void this.showPicture()
  }

  set hass(hass: Hass) {
    this.connection = hass
    if (this.inner) this.inner.hass = hass
  }

  connectedCallback() {
    this.style.display = 'block'
    this.style.position = 'relative'
    void (drawnFlat(this.kind, this.config) ? loadFlat() : loadFull(this.kind)).then(() => this.handOver())
  }

  private async showPicture() {
    const config = this.config
    if (!config || this.picture) return
    const blob = await readPoster(posterKey(config, this.kind.whole))
    if (!blob || this.inner || this.picture) return
    this.pictureUrl = URL.createObjectURL(blob)
    const img = document.createElement('img')
    img.src = this.pictureUrl
    img.alt = ''
    img.style.cssText = 'display:block;width:100%'
    img.style.setProperty('mask', EDGE_FADE_MASK)
    img.style.setProperty('-webkit-mask', EDGE_FADE_MASK)
    this.picture = img
    this.prepend(img)
  }

  private handOver() {
    if (this.inner || !this.config) return
    const inner = document.createElement(drawnFlat(this.kind, this.config) ? FLAT : this.kind.full) as FullCard
    inner.setConfig(this.config)
    if (this.connection) inner.hass = this.connection
    this.inner = inner
    this.append(inner)
    const img = this.picture
    if (!img) return
    // Over the full card now, until it shows its own copy.
    img.style.position = 'absolute'
    img.style.inset = '0'
    img.style.height = '100%'
    img.style.objectFit = 'cover'
    img.style.pointerEvents = 'none'
    setTimeout(() => {
      img.remove()
      if (this.pictureUrl) URL.revokeObjectURL(this.pictureUrl)
      this.picture = null
    }, HANDOVER_MS)
  }

  getCardSize() {
    return 6
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' }
  }
}

type Picker = { type: string; name: string; description: string; preview: boolean }
const picker = window as unknown as { customCards?: Picker[] }
picker.customCards ??= []
for (const kind of KINDS) {
  if (!customElements.get(kind.type))
    customElements.define(
      kind.type,
      class extends CardShell {
        protected kind = kind
        static async getConfigForm() {
          return (await loadFull(kind)).getConfigForm()
        }
        static async getStubConfig(hass?: Hass) {
          return (await loadFull(kind)).getStubConfig(hass)
        }
      },
    )
  if (!picker.customCards.some(card => card.type === kind.type))
    picker.customCards.push({ type: kind.type, name: kind.name, description: kind.description, preview: false })
}

// The room card as Home Assistant loads it with every page: a few kilobytes
// that register the card and show the picture of its room from last time
// at once, while the full card, a few megabytes, is fetched beside it. The
// full card is fetched only on a page with a room card on it, so no other
// dashboard waits for it, and Home Assistant sends it compressed.

import { readPoster } from '#/lib/posters.ts'
import { EDGE_FADE_MASK } from '#/theme.ts'

const TYPE = 'sims-room-card'
// The full card's own element, which this one holds once it has arrived.
const FULL = 'sims-room-card-full'
// How long the picture stays over the full card once that is in the page,
// while the full card puts up its own copy of it, in milliseconds.
const HANDOVER_MS = 1500

type Config = { type: string; room?: string; aspect_ratio?: string; style?: string }
type Hass = Record<string, unknown>
type FullCard = HTMLElement & { setConfig(config: Config): void; hass: Hass }
type FullClass = CustomElementConstructor & {
  getConfigForm(): Promise<unknown>
  getStubConfig(hass?: Hass): Promise<unknown>
}

// The full card sits beside this file, at the same version. Its address is
// made from this file's own by hand, as the bundler would take the usual
// URL pattern for one of its own assets.
function fullAddress() {
  const here = new URL(import.meta.url)
  here.pathname = here.pathname.replace(/[^/]*$/, 'sims-card-full.js')
  return here.href
}

let full: Promise<FullClass> | null = null
function loadFull(): Promise<FullClass> {
  full ??= import(/* @vite-ignore */ fullAddress())
    .then(() => customElements.whenDefined(FULL))
    .then(() => customElements.get(FULL) as FullClass)
  return full
}

class RoomCardShell extends HTMLElement {
  private config: Config | null = null
  private connection: Hass | null = null
  private inner: FullCard | null = null
  private picture: HTMLImageElement | null = null
  private pictureUrl: string | null = null

  setConfig(config: Config) {
    if (!config || typeof config !== 'object') throw new Error('The room card needs a room')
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
    void loadFull().then(() => this.handOver())
  }

  private async showPicture() {
    const config = this.config
    if (!config || this.picture) return
    const blob = await readPoster(
      `${config.room ?? ''}|${config.aspect_ratio ?? ''}${config.style === 'drawing' ? '|drawing' : ''}`,
    )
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
    const inner = document.createElement(FULL) as FullCard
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

  static async getConfigForm() {
    return (await loadFull()).getConfigForm()
  }

  static async getStubConfig(hass?: Hass) {
    return (await loadFull()).getStubConfig(hass)
  }

  getCardSize() {
    return 6
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' }
  }
}

if (!customElements.get(TYPE)) customElements.define(TYPE, RoomCardShell)

type Picker = { type: string; name: string; description: string; preview: boolean }
const picker = window as unknown as { customCards?: Picker[] }
picker.customCards ??= []
if (!picker.customCards.some(card => card.type === TYPE))
  picker.customCards.push({
    type: TYPE,
    name: 'S.I.M.S. room',
    description: 'One room of your S.I.M.S. house, from the view saved for it, with its devices live',
    preview: false,
  })

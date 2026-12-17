import FlatRoom from '#/flat/FlatRoom.tsx'
import styles from '#/flat/flat.css?inline'
import type { FlatMeta } from '#/flat/meta.ts'
import { appAddress, fromApp } from '#/lib/appHouse.ts'
import type { HomeAssistant } from '#/types.ts'
import { createRoot, type Root } from 'react-dom/client'

// The room card drawn as a line drawing, from the pictures the S.I.M.S. app
// keeps of each room, with no 3D to build: a few kilobytes of script, two
// pictures, and it is there. The loader picks it for a room card set to the
// drawing style, see src/loader.ts. A room the app has no pictures of yet
// is handed to the full 3D card instead.

type Config = { type: string; room?: string; aspect_ratio?: string; style?: string; callouts?: boolean }
type Served = FlatMeta & { digest?: string; fresh?: boolean }
type Pictures = { ink: string; mask: ImageData }
type FullCard = HTMLElement & { setConfig(config: Config): void; hass: HomeAssistant }

// How often the app is asked whether the room has been drawn again, while
// the card is on screen.
const CHECK_MS = 30_000
const FULL = 'sims-room-card-full'

function fullAddress() {
  const here = new URL(import.meta.url)
  here.pathname = here.pathname.replace(/[^/]*$/, 'sims-card-full.js')
  return here.href
}

async function maskOf(address: string): Promise<ImageData> {
  const blob = await (await fetch(address, { credentials: 'same-origin' })).blob()
  const image = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, image.width, image.height)
}

class SimsRoomCardFlat extends HTMLElement {
  private config: Config | null = null
  private connection: HomeAssistant | null = null
  private root: Root | null = null
  private mount: HTMLDivElement
  // The room's metadata and the pictures of each view loaded so far, by
  // view, and the view shown, which keeps showing until the next is in.
  private drawn: { meta: Served; views: Map<number, Promise<Pictures>>; loaded: Map<number, Pictures> } | null = null
  private view: number | null = null
  private shownView = 0
  private full: FullCard | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  private loading = false

  constructor() {
    super()
    const shadow = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    this.mount = document.createElement('div')
    // The 3D card, if it comes to that, is put beside this element's own.
    shadow.append(style, this.mount, document.createElement('slot'))
  }

  setConfig(config: Config) {
    const room = this.config?.room
    this.config = config
    if (this.full) return this.full.setConfig(config)
    // Set to another style in the card's settings: only the 3D card draws it.
    if (config.style !== 'drawing') return void this.handOver()
    if (room !== undefined && room !== config.room) {
      this.drawn = null
      this.view = null
    }
    void this.load()
    this.paint()
  }

  set hass(hass: HomeAssistant) {
    this.connection = hass
    if (this.full) {
      this.full.hass = hass
      return
    }
    if (!this.drawn) void this.load()
    this.paint()
  }

  connectedCallback() {
    this.timer = setInterval(() => void this.load(true), CHECK_MS)
    void this.load()
  }

  disconnectedCallback() {
    clearInterval(this.timer)
    setTimeout(() => {
      if (this.isConnected) return
      this.root?.unmount()
      this.root = null
    }, 0)
  }

  // The room's pictures, again when the app has drawn it since.
  private async load(check = false) {
    const hass = this.connection
    const config = this.config
    if (!hass || !config || this.full || this.loading || (this.drawn && !check)) return
    const room = config.room
    if (!room) return this.handOver()
    this.loading = true
    try {
      const meta = await fromApp<Served>(hass, `api/pictures/room?room=${encodeURIComponent(room)}`)
      const was = this.drawn?.meta
      if (was && was.digest === meta.digest && was.room === meta.room) return
      // Drawn by a version before rooms had eight views: the 3D card shows
      // it until it is drawn again.
      if (!Array.isArray(meta.views) || meta.views.length === 0) throw new Error('Drawn the old way')
      this.drawn = { meta, views: new Map(), loaded: new Map() }
      if (this.view === null || this.view >= meta.views.length) this.view = meta.start ?? 0
      await this.turn(this.view)
    } catch {
      // Never drawn, or the app out of reach: the 3D card says which.
      if (!this.drawn?.loaded.size) {
        this.drawn = null
        this.handOver()
      }
    } finally {
      this.loading = false
    }
  }

  // A view's pictures, fetched once.
  private pictures(view: number): Promise<Pictures> {
    const drawn = this.drawn!
    let found = drawn.views.get(view)
    if (!found) {
      const hass = this.connection!
      const at = (name: string) =>
        appAddress(hass, `api/pictures/${encodeURIComponent(drawn.meta.room)}/${name}?d=${drawn.meta.digest ?? ''}`)
      found = Promise.all([at(`ink-${view}.png`), at(`mask-${view}.png`).then(maskOf)]).then(([ink, mask]) => {
        const pictures = { ink, mask }
        drawn.loaded.set(view, pictures)
        return pictures
      })
      // One that fails is fetched again the next time.
      found.catch(() => drawn.views.delete(view))
      drawn.views.set(view, found)
    }
    return found
  }

  // Turns to a view: shown once its pictures are in, with the views either
  // side of it fetched behind it, so the arrows answer at once.
  private async turn(view: number) {
    const drawn = this.drawn
    if (!drawn) return
    const count = drawn.meta.views.length
    this.view = view
    this.paint()
    await this.pictures(view)
    if (this.view !== view || this.drawn !== drawn) return
    this.shownView = view
    this.paint()
    for (const near of [(view + 1) % count, (view + count - 1) % count]) void this.pictures(near).catch(() => {})
  }

  private paint() {
    const hass = this.connection
    const config = this.config
    const pictures = this.drawn?.loaded.get(this.shownView)
    if (!this.drawn || !pictures || !hass || !config || this.full) return
    this.root ??= createRoot(this.mount)
    this.root.render(
      <FlatRoom
        hass={hass}
        meta={this.drawn.meta}
        ink={pictures.ink}
        mask={pictures.mask}
        view={this.shownView}
        onTurn={view => void this.turn(view).catch(() => {})}
        aspect={config.aspect_ratio}
        callouts={config.callouts !== false}
        host={() => this}
      />,
    )
  }

  private async handOver() {
    if (this.full || !this.config) return
    clearInterval(this.timer)
    await import(/* @vite-ignore */ fullAddress())
    await customElements.whenDefined(FULL)
    if (this.full || !this.config) return
    const full = document.createElement(FULL) as FullCard
    full.setConfig(this.config)
    if (this.connection) full.hass = this.connection
    this.full = full
    this.root?.unmount()
    this.root = null
    this.append(full)
  }

  getCardSize() {
    return 6
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' }
  }
}

const TAG = 'sims-room-card-flat'
if (!customElements.get(TAG)) customElements.define(TAG, SimsRoomCardFlat)

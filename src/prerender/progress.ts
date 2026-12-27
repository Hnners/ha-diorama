import { useSyncExternalStore } from 'react'

// How far the app's page has got with drawing the rooms for the pre-drawn
// room cards, for the settings to show, and a way for them to ask for every
// room to be drawn again. Only the app's own page draws, so elsewhere, in a
// dashboard's card settings, there is nothing here and nothing is shown.

export type RoomDrawing = {
  id: string
  name: string
  // `elsewhere` while another open page of the app is drawing it, and
  // `unused` when it is out of date but no line drawing card shows it.
  state: 'drawn' | 'waiting' | 'drawing' | 'failed' | 'elsewhere' | 'unused'
  // For one being drawn: the view it is on, from 1, and how many there are.
  view?: number
  views?: number
  // What went wrong, for one that failed.
  reason?: string
}
// `paused` while the page is out of sight, which a browser draws nothing in.
export type Drawings = { rooms: RoomDrawing[]; busy: boolean; paused?: boolean }

let current: Drawings | null = null
let redrawAll: (() => void) | null = null
let redrawOne: ((room: string) => void) | null = null
const listeners = new Set<() => void>()

export function setDrawings(next: Drawings) {
  current = next
  for (const listener of listeners) listener()
}

// The app's page says how to draw every room again.
export function onRedrawAll(run: () => void) {
  redrawAll = run
}

export function askRedrawAll() {
  redrawAll?.()
}

// The app's page says how to draw one room again, changed or not.
export function onRedrawRoom(run: (room: string) => void) {
  redrawOne = run
}

export function askRedrawRoom(room: string) {
  redrawOne?.(room)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDrawings(): Drawings | null {
  return useSyncExternalStore(subscribe, () => current)
}

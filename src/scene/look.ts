import { LAMP_SHADOW_RADIUS, LAMP_SHADOW_RADIUS_SOFT } from '#/constants.ts'
import type { CardConfig } from '#/types.ts'
import { createContext, useContext } from 'react'

// How the card is set to light its lamps: how strong they are, as a multiple
// of the usual, and whether shadows have soft edges.
export type Look = { lamps: number; soft: boolean }

export const LookContext = createContext<Look>({ lamps: 1, soft: false })

export const lookOf = (config: Pick<CardConfig, 'lamp_light' | 'shadows'>): Look => ({
  lamps: config.lamp_light ?? 1,
  soft: config.shadows === 'soft',
})

export function useLook() {
  const { lamps, soft } = useContext(LookContext)
  return { lamps, shadowRadius: soft ? LAMP_SHADOW_RADIUS_SOFT : LAMP_SHADOW_RADIUS }
}

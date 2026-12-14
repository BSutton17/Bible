// iPhone Duo (foldable) support: detected automatically, nothing to set up.
//
// The Duo has two screens. Folded, its cover screen is about 466 x 678 CSS px,
// already wider than any slab iPhone (the widest, the Pro Max/Air, is 440).
// Unfolded, the inner screen is about 890 x 626, close to a small tablet, with
// the crease down the middle when it is held wide. Safari sends the same
// "iPhone" user agent on every model, so the Duo is recognised by its shape:
// an iPhone whose short side is wider than any non-folding iPhone's.
//
// What this sets on <html> (nothing at all on other devices):
//   data-duo="folded" | "unfolded"
//   data-duo-orient="portrait" | "landscape"
//   --duo-hinge-x / --duo-hinge-y   where the crease is, when unfolded
// and fires a "duochange" event on window whenever the phone folds, unfolds
// or rotates.
//
// To try a layout on a computer, add ?duo=folded or ?duo=unfolded to the URL
// (?duo=off clears it). The choice is remembered for that browser tab.

import { useSyncExternalStore } from 'react'

export type DuoPosture = 'folded' | 'unfolded'
export type DuoOrientation = 'portrait' | 'landscape'
export interface DuoState {
  posture: DuoPosture | null
  orientation: DuoOrientation
}

const SLAB_IPHONE_MAX_SHORT_SIDE = 440
const UNFOLDED_MIN_SHORT_SIDE = 560
const OVERRIDE_KEY = 'duo-override'

function readOverride(): DuoPosture | 'off' | null {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('duo')
    if (fromUrl === 'folded' || fromUrl === 'unfolded' || fromUrl === 'off') {
      if (fromUrl === 'off') sessionStorage.removeItem(OVERRIDE_KEY)
      else sessionStorage.setItem(OVERRIDE_KEY, fromUrl)
      return fromUrl
    }
    const saved = sessionStorage.getItem(OVERRIDE_KEY)
    return saved === 'folded' || saved === 'unfolded' ? saved : null
  } catch {
    return null
  }
}

function isIPhone(): boolean {
  // iPads report "iPad" or a Mac user agent, never "iPhone".
  return /iPhone/.test(navigator.userAgent)
}

export function detectDuo(): DuoState {
  const orientation: DuoOrientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
  const override = readOverride()
  if (override === 'off') return { posture: null, orientation }
  if (override) return { posture: override, orientation }
  if (!isIPhone()) return { posture: null, orientation }

  // The screen size is the reliable signal. The window size is a fallback in
  // case the screen value lags a fold by a frame.
  const shortSide = Math.max(
    Math.min(window.screen.width, window.screen.height),
    Math.min(window.innerWidth, window.innerHeight),
  )
  if (shortSide <= SLAB_IPHONE_MAX_SHORT_SIDE) return { posture: null, orientation }
  return { posture: shortSide >= UNFOLDED_MIN_SHORT_SIDE ? 'unfolded' : 'folded', orientation }
}

interface ViewportSegments {
  segments?: { left: number; top: number; width: number; height: number }[]
}

let current: DuoState = { posture: null, orientation: 'portrait' }

function apply(): void {
  const next = detectDuo()
  const root = document.documentElement
  if (next.posture) {
    root.dataset.duo = next.posture
    root.dataset.duoOrient = next.orientation
  } else {
    delete root.dataset.duo
    delete root.dataset.duoOrient
  }

  // Crease position. Browsers with the Viewport Segments API report it
  // exactly; otherwise it is the middle of the screen.
  const segments = (window as unknown as { viewport?: ViewportSegments }).viewport?.segments
  if (segments && segments.length === 2) {
    const [a, b] = segments
    if (a.top === b.top) root.style.setProperty('--duo-hinge-x', `${(a.left + a.width + b.left) / 2}px`)
    else root.style.setProperty('--duo-hinge-y', `${(a.top + a.height + b.top) / 2}px`)
  } else if (next.posture === 'unfolded') {
    root.style.setProperty('--duo-hinge-x', '50vw')
    root.style.setProperty('--duo-hinge-y', '50vh')
  } else {
    root.style.removeProperty('--duo-hinge-x')
    root.style.removeProperty('--duo-hinge-y')
  }

  if (next.posture !== current.posture || next.orientation !== current.orientation) {
    current = next
    window.dispatchEvent(new CustomEvent<DuoState>('duochange', { detail: next }))
  }
}

let started = false

/** Call once at startup, before the first render. */
export function initDuo(): DuoState {
  if (!started) {
    started = true
    current = { posture: null, orientation: 'portrait' }
    apply()
    window.addEventListener('resize', apply)
    window.addEventListener('orientationchange', apply)
    window.screen.orientation?.addEventListener?.('change', apply)
  }
  return current
}

export function getDuo(): DuoState {
  return current
}

export function subscribeDuo(listener: () => void): () => void {
  window.addEventListener('duochange', listener)
  return () => window.removeEventListener('duochange', listener)
}

/** React hook: re-renders when the phone folds, unfolds or rotates. */
export function useDuo(): DuoState {
  return useSyncExternalStore(subscribeDuo, getDuo, getDuo)
}

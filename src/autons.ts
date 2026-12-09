import type { Auton, CodeLine, Point } from './types'
import { normalizeCode } from './codeSync'

const STORAGE_KEY = 'vex-route-builder:autons'

// All field images are 2000px square, with the 144in playing area inset by the wall padding.
const FIELD_IMAGE_SIZE = 2000
const FIELD_PIXEL_SIZE = 1932
const FIELD_INCHES = 144

export interface AutonStore {
  tabs: Auton[]
  activeId: string
}

export function createDefaultPoint(): Point {
  const pixelsPerInch = FIELD_PIXEL_SIZE / FIELD_INCHES
  const center = FIELD_IMAGE_SIZE / 2
  return {
    x: center + -62 * pixelsPerInch,
    y: center - 14 * pixelsPerInch,
    fieldX: -62,
    fieldY: 14,
    id: 0,
    theta: 55,
    timeout: 0,
    speed: 127,
    forwards: true
  }
}

function createId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

export function normalizeRotation(value: unknown): number {
  return typeof value === 'number' && [0, 90, 180, 270].includes(value) ? value : 0
}

export function createAuton(name: string, points?: Point[], rotation = 0, code?: CodeLine[]): Auton {
  const pts = points ?? [createDefaultPoint()]
  return {
    id: createId(),
    name,
    points: pts,
    nextId: Math.max(-1, ...pts.map(p => p.id)) + 1,
    rotation: normalizeRotation(rotation),
    ...(code ? { code } : {})
  }
}

export function nextAutonName(tabs: Auton[]): string {
  let n = tabs.length + 1
  while (tabs.some(t => t.name === `Auton ${n}`)) n++
  return `Auton ${n}`
}

function normalizeAuton(value: unknown): Auton | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Partial<Auton>
  if (typeof v.id !== 'string' || typeof v.name !== 'string' || !Array.isArray(v.points)) return null
  const validPoints = v.points.every(p =>
    p && typeof p.id === 'number' && typeof p.fieldX === 'number' && typeof p.fieldY === 'number'
  )
  if (!validPoints) return null
  const maxId = Math.max(-1, ...v.points.map(p => p.id))
  return {
    id: v.id,
    name: v.name,
    points: v.points,
    nextId: typeof v.nextId === 'number' && v.nextId > maxId ? v.nextId : maxId + 1,
    rotation: normalizeRotation(v.rotation),
    ...(normalizeCode(v.code) ? { code: normalizeCode(v.code) } : {})
  }
}

export function loadAutons(): AutonStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const tabs: Auton[] = Array.isArray(parsed?.tabs)
        ? parsed.tabs.map(normalizeAuton).filter((t: Auton | null): t is Auton => t !== null)
        : []
      if (tabs.length > 0) {
        const activeId = tabs.some(t => t.id === parsed.activeId) ? parsed.activeId : tabs[0].id
        return { tabs, activeId }
      }
    }
  } catch {
    // unreadable or blocked storage: fall through to a fresh auton
  }
  const first = createAuton('Auton 1')
  return { tabs: [first], activeId: first.id }
}

export function saveAutons(store: AutonStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // storage unavailable or full; autosave just won't persist
  }
}

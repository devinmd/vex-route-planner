import type { CodeLine } from './types'

export interface GeneratedLine {
  key: string
  text: string
}

// Keys look like "<pointId>:pose|gap|turn|move" so generated lines can be matched to their point.
export const pointIdFromKey = (key: string | null): number | null => {
  if (key === null) return null
  const id = parseInt(key.split(':')[0], 10)
  return Number.isFinite(id) ? id : null
}

export const codeText = (lines: { text: string }[]): string => lines.map(l => l.text).join('\n')

// Merge the user's edited code with freshly generated code.
// - Untouched generated lines follow their point (new coordinates, speed, ...).
// - Lines the user edited are kept as typed.
// - Lines the user added (comments, motors, ...) stay attached to the generated line above them.
// - Lines of deleted points disappear; new points get new lines.
export function syncCode(stored: CodeLine[] | undefined, generated: GeneratedLine[]): CodeLine[] {
  const fresh = (g: GeneratedLine): CodeLine => ({ key: g.key, text: g.text, gen: g.text })
  if (!stored) return generated.map(fresh)

  const generatedKeys = new Set(generated.map(g => g.key))
  const storedByKey = new Map<string, CodeLine>()
  const customAfter = new Map<string | null, CodeLine[]>()
  let anchor: string | null = null
  for (const line of stored) {
    if (line.key === null) {
      const list = customAfter.get(anchor) ?? []
      list.push(line)
      customAfter.set(anchor, list)
    } else if (generatedKeys.has(line.key) && !storedByKey.has(line.key)) {
      storedByKey.set(line.key, line)
      anchor = line.key
    }
  }

  const result: CodeLine[] = [...(customAfter.get(null) ?? [])]
  for (const g of generated) {
    const existing = storedByKey.get(g.key)
    if (!existing) result.push(fresh(g))
    else if (existing.text === existing.gen) result.push(fresh(g))
    else result.push({ key: g.key, text: existing.text, gen: g.text })
    result.push(...(customAfter.get(g.key) ?? []))
  }
  return result
}

// Apply a textarea edit to the line list, keeping each untouched line's identity.
export function applyCodeEdit(old: CodeLine[], newText: string): CodeLine[] {
  const next = newText.split('\n')
  let prefix = 0
  while (prefix < old.length && prefix < next.length && old[prefix].text === next[prefix]) prefix++
  let suffix = 0
  while (
    suffix < old.length - prefix &&
    suffix < next.length - prefix &&
    old[old.length - 1 - suffix].text === next[next.length - 1 - suffix]
  ) suffix++

  const oldMiddle = old.slice(prefix, old.length - suffix)
  const newMiddle = next.slice(prefix, next.length - suffix)
  return [
    ...old.slice(0, prefix),
    ...newMiddle.map((text, i): CodeLine => {
      const prev = oldMiddle[i]
      return prev ? { ...prev, text } : { key: null, text, gen: text }
    }),
    ...old.slice(old.length - suffix)
  ]
}

export function normalizeCode(value: unknown): CodeLine[] | undefined {
  if (!Array.isArray(value)) return undefined
  const valid = value.every(l =>
    l && typeof l.text === 'string' && typeof l.gen === 'string' && (l.key === null || typeof l.key === 'string')
  )
  return valid ? value : undefined
}

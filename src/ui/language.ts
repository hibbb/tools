import { createContext, useContext } from 'react'
import translations from './en.json'

export const languageKey = 'tools:language'
export type Language = 'en' | 'zh-CN'
export function initialLanguage(): Language {
  try {
    if (localStorage.getItem(languageKey) === 'zh-CN') return 'zh-CN'
  } catch {
    // Storage may be disabled.
  }
  return 'en'
}

const messages = new Map(Object.entries(translations))
// Only for UI strings. Some diagnostics combine several messages with numbers or RPC names.
const parts = new RegExp(
  [...messages.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
  'g',
)
export function english(text: string) {
  const exact = messages.get(text)
  if (exact !== undefined) return exact
  if (!/\p{Script=Han}/u.test(text)) return text

  // Resolver errors append an arbitrary text record key. Keep it verbatim.
  const key = text.indexOf('text:')
  const message = key === -1 ? text : text.slice(0, key)
  const suffix = key === -1 ? '' : text.slice(key)
  return message.replace(parts, (part) => messages.get(part)!) + suffix
}
export const original = (text: string) => text
export const TextContext = createContext(english)
export function useLocale(): Language {
  return useText() === english ? 'en' : 'zh-CN'
}
export function useText() {
  return useContext(TextContext)
}

// Format UI counts only. Raw numbers and values used for copying stay unchanged.
export function countText(
  t: typeof english,
  count: number,
  unit: string,
  singular: string,
  plural = singular + 's',
  numberText = String(count),
) {
  return numberText + ' ' + (t === english ? (count === 1 ? singular : plural) : unit)
}

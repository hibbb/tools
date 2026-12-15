import { isProvider, type WalletOption } from './provider'

// Announcements are untrusted. Never use a name, icon or rdns to select a provider.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const image = /^data:image\/(?:png|webp|jpeg|svg\+xml)(?:;charset=utf-8)?(?:;base64)?,/i

export function parseAnnouncement(detail: unknown): WalletOption | undefined {
  try {
    const { info, provider } = detail as { info: Record<string, unknown>; provider: unknown }
    const { uuid: id, name, rdns, icon } = info
    if (
      !isProvider(provider) ||
      typeof id !== 'string' ||
      !uuid.test(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 80 ||
      /[\p{Cc}\p{Cf}]/u.test(name) ||
      typeof rdns !== 'string' ||
      rdns.length > 253 ||
      !domain.test(rdns)
    )
      return
    return Object.freeze({
      id: id.toLowerCase(),
      name: name.trim(),
      rdns,
      provider,
      icon:
        typeof icon === 'string' && icon.length <= 131072 && image.test(icon) ? icon : undefined,
    })
  } catch {
    return
  }
}

// Start only when a user opens a picker. Retain discovery across route changes (EIP-6963).
const announced = new Map<string, WalletOption>()
const listeners = new Set<() => void>()
let listening = false
function announce(event: Event) {
  const option = parseAnnouncement((event as CustomEvent<unknown>).detail)
  if (
    !option ||
    announced.has(option.id) ||
    [...announced.values()].some((w) => w.provider === option.provider)
  )
    return
  announced.set(option.id, option)
  for (const listener of listeners) listener()
}
export function discover() {
  if (!listening) {
    window.addEventListener('eip6963:announceProvider', announce)
    listening = true
  }
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  for (const listener of listeners) listener()
}

function options() {
  const choices = [...announced.values()]
  try {
    const provider = (window as Window & { ethereum?: unknown }).ethereum
    if (isProvider(provider) && !choices.some((w) => w.provider === provider)) {
      choices.push({ id: 'legacy', name: '浏览器默认钱包', provider })
    }
  } catch {
    /* A broken legacy extension must not hide announced providers. */
  }
  return choices
}
export function watchWallets(update: (choices: WalletOption[]) => void) {
  const refresh = () => update(options())
  listeners.add(refresh)
  window.addEventListener('ethereum#initialized', refresh)
  discover()
  return () => {
    listeners.delete(refresh)
    window.removeEventListener('ethereum#initialized', refresh)
  }
}
if (import.meta.hot)
  import.meta.hot.dispose(() => window.removeEventListener('eip6963:announceProvider', announce))

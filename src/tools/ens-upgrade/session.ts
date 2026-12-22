import { getAddress, zeroAddress, type Address } from 'viem'
import {
  transactionHash,
  transactionStore,
  validTransactionHash,
} from '../../chain/transactionSession'
import {
  contracts,
  identity,
  migration,
  prepareResolver,
  exportRecords,
  importRecords,
  type RecordEntry,
} from './contracts'
import { addressCoins, commonSelectors, ethDestination } from './records'
import type { ReceiptPlan } from './inspect'

function addr(value: unknown): Address {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{40}$/i.test(value)) throw Error()
  return getAddress(value)
}
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error()
  return value as Record<string, unknown>
}
export function encodePlan(p: ReceiptPlan) {
  return {
    grants: p.grants,
    name: p.name.name,
    owner: p.owner,
    manager: p.manager,
    wrapped: p.wrapped,
    delegate: p.delegate,
    reservedExpiry: p.reservedExpiry.toString(),
    destination: p.destination,
    oldDestination: p.oldDestination,
    primary: p.primary,
    nextResolver: p.nextResolver,
    action: p.action,
    coins: p.coins.map(String),
    records: exportRecords(p.records),
    prepared: p.prepared,
  }
}
export function decodePlan(value: unknown): ReceiptPlan {
  const v = obj(value)
  if (
    typeof v.name !== 'string' ||
    typeof v.records !== 'string' ||
    typeof v.wrapped !== 'boolean' ||
    typeof v.reservedExpiry !== 'string' ||
    !/^\d{1,20}$/.test(v.reservedExpiry) ||
    BigInt(v.reservedExpiry) >= 2n ** 64n ||
    (v.action !== 'prepare' && v.action !== 'migrate') ||
    (v.delegate !== undefined && v.delegate !== contracts.metamask) ||
    (v.primary !== undefined && typeof v.primary !== 'boolean') ||
    (v.prepared !== undefined && !validTransactionHash(v.prepared))
  )
    throw Error()
  const name = identity(v.name),
    owner = addr(v.owner),
    manager = addr(v.manager),
    nextResolver = addr(v.nextResolver),
    destination = addr(v.destination),
    oldDestination = addr(v.oldDestination),
    records = importRecords(v.records)
  if (
    owner === zeroAddress ||
    destination !== ethDestination(records) ||
    records.length > 0 !== (nextResolver !== zeroAddress) ||
    (v.action === 'prepare' && (!records.length || v.prepared !== undefined)) ||
    (v.action === 'migrate' && records.length > 0 && !validTransactionHash(v.prepared))
  )
    throw Error()
  const grants = v.grants
  if (
    grants !== undefined &&
    (!Array.isArray(grants) || grants.length >= 1000 || !grants.every(validTransactionHash))
  )
    throw Error()
  const extra = v.coins ?? []
  if (
    !Array.isArray(extra) ||
    extra.length > 256 ||
    extra.some(
      (c) => typeof c !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(c) || BigInt(c) >= 2n ** 256n,
    )
  )
    throw Error()
  const coins = [
    ...new Set([
      ...addressCoins([...commonSelectors(), ...records]),
      ...extra.map((c) => BigInt(c)),
    ]),
  ]
  // Reconstruct the only supported transaction from verified-shape public inputs.
  const tx =
    v.action === 'prepare'
      ? prepareResolver(name, owner, records).tx
      : migration(name, owner, v.wrapped, nextResolver)
  return {
    grants,
    name,
    owner,
    manager,
    wrapped: v.wrapped,
    delegate: v.delegate as ReceiptPlan['delegate'],
    reservedExpiry: BigInt(v.reservedExpiry),
    destination,
    oldDestination,
    primary: v.primary,
    nextResolver,
    action: v.action,
    records,
    coins,
    prepared: transactionHash(v.prepared),
    tx,
  }
}
export const ensSessions = transactionStore('ens-upgrade', encodePlan, decodePlan)

const draftKey = 'tools:ens-upgrade:draft:v1'
const lifetime = 7 * 24 * 60 * 60 * 1000
export type Draft = {
  input: string
  mode: 'discard' | 'preserve'
  entries: RecordEntry[]
  proof: string
}
export function loadDraft(): Draft | undefined {
  try {
    const raw = localStorage.getItem(draftKey)
    if (raw === null) return
    if (!raw || raw.length > 150000) throw Error()
    const v = obj(JSON.parse(raw))
    if (
      typeof v.updatedAt !== 'number' ||
      !Number.isSafeInteger(v.updatedAt) ||
      v.updatedAt > Date.now() ||
      Date.now() - v.updatedAt >= lifetime ||
      typeof v.input !== 'string' ||
      (v.mode !== 'discard' && v.mode !== 'preserve') ||
      typeof v.entries !== 'string' ||
      typeof v.proof !== 'string' ||
      (v.proof !== '' && !validTransactionHash(v.proof))
    )
      throw Error()
    return {
      input: identity(v.input).name,
      mode: v.mode,
      entries: importRecords(v.entries),
      proof: transactionHash(v.proof) ?? '',
    }
  } catch {
    clearDraft()
    return undefined
  }
}
export function saveDraft(draft: Draft) {
  try {
    if (!draft.input.trim()) {
      localStorage.removeItem(draftKey)
      return
    }
    const input = identity(draft.input).name
    if (draft.proof && !validTransactionHash(draft.proof)) {
      clearDraft()
      return
    }
    const entries = exportRecords(draft.entries)
    const proof = transactionHash(draft.proof) ?? ''
    const previous = loadDraft()
    if (
      previous &&
      previous.input === input &&
      previous.proof === proof &&
      previous.mode === draft.mode &&
      exportRecords(previous.entries) === entries
    )
      return
    const raw = JSON.stringify({ input, mode: draft.mode, proof, entries, updatedAt: Date.now() })
    if (raw.length > 150000) throw Error()
    localStorage.setItem(draftKey, raw)
  } catch {
    // An invalid or incomplete current draft must not restore an older name/record list.
    clearDraft()
  }
}
export function clearDraft() {
  try {
    localStorage.removeItem(draftKey)
  } catch {
    /* storage unavailable */
  }
}

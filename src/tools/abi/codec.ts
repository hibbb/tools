import {
  decodeAbiParameters,
  encodeAbiParameters,
  encodePacked,
  parseAbiItem,
  parseAbiParameters,
  toEventSelector,
  toFunctionSelector,
  type AbiParameter,
} from 'viem'
import { address } from '../addresses/address'

export type Mode = 'function' | 'params' | 'event' | 'json'
export type Definition = {
  kind: 'function' | 'params' | 'event'
  params: AbiParameter[]
  signature: string
  selector?: string
  anonymous?: boolean
}
export const maxSize = 262144
const array = /^(.*)\[(\d*)\]$/
const integer = /^(u?int)(\d+)$/
const bytes = /^bytes(\d*)$/

function normalize(list: unknown, depth = 0): AbiParameter[] {
  if (depth > 10 || !Array.isArray(list) || list.length > 256)
    throw Error('参数列表无效，最多 256 项，嵌套最多 10 层。')
  return list.map((item) => {
    if (!item || typeof item.type !== 'string' || item.type.length > 100)
      throw Error('ABI 参数缺少有效类型。')
    const type: string = item.type.replace(/^(u?int)(?=\[|$)/, (name: string) => name + '256')
    const base = type.split('[')[0]!
    const dims = type.slice(base.length)
    if (!/^(?:\[(?:[1-9]\d{0,3})?\])*$/.test(dims) || depth + dims.split('[').length - 1 > 10)
      throw Error('数组长度或嵌套层数无效。')
    if (base === 'tuple') {
      const components = normalize(item.components, depth + dims.split('[').length)
      if (!components.length) throw Error('元组需要至少一个成员。')
      return { type, components }
    }
    const bits = integer.exec(base),
      size = bytes.exec(base)
    if (
      !['address', 'bool', 'string'].includes(base) &&
      !(
        bits &&
        /^[1-9]\d{0,2}$/.test(bits[2]!) &&
        Number(bits[2]) <= 256 &&
        Number(bits[2]) % 8 === 0
      ) &&
      !(size && (!size[1] || /^(?:[1-9]|[12]\d|3[0-2])$/.test(size[1])))
    )
      throw Error('参数类型无效或暂不支持。')
    // Unnamed tuple members decode to arrays, preserving order even for duplicate names.
    return { type }
  })
}
function canonical(param: AbiParameter): string {
  return 'components' in param
    ? '(' + param.components.map(canonical).join(',') + ')' + param.type.slice(5)
    : param.type
}
function definition(item: unknown): Definition {
  if (
    !item ||
    typeof item !== 'object' ||
    !('type' in item) ||
    (item.type !== 'function' && item.type !== 'event') ||
    !('name' in item) ||
    typeof item.name !== 'string' ||
    !/^[A-Za-z_$][\w$]*$/.test(item.name) ||
    !('inputs' in item)
  )
    throw Error('请检查函数或事件的名称及输入类型。')
  const params = normalize(item.inputs)
  const signature = item.name + '(' + params.map(canonical).join(',') + ')'
  const anonymous = item.type === 'event' && 'anonymous' in item && item.anonymous === true
  return {
    kind: item.type,
    params,
    signature,
    anonymous,
    selector: anonymous
      ? undefined
      : item.type === 'function'
        ? toFunctionSelector(signature)
        : toEventSelector(signature),
  }
}
export function definitions(mode: Mode, raw: string): Definition[] {
  if (raw.length > (mode === 'json' ? maxSize : 4096))
    throw Error('输入过长，请缩短签名或裁剪 ABI。')
  const text = raw.trim()
  if (mode === 'json') {
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw Error('请输入有效的 JSON ABI。')
    }
    const entries = Array.isArray(data) ? data : Array.isArray(data?.abi) ? data.abi : [data]
    const items = entries.filter(
      (x: unknown) =>
        x && typeof x === 'object' && 'type' in x && (x.type === 'function' || x.type === 'event'),
    )
    if (!items.length) throw Error('ABI 中没有函数或事件。')
    return items.map(definition)
  }
  try {
    if (mode === 'params') {
      const params = normalize(text ? parseAbiParameters(text) : [])
      return [{ kind: 'params', signature: params.map(canonical).join(','), params }]
    }
    const item = parseAbiItem(text.startsWith(mode + ' ') ? text : mode + ' ' + text)
    if (item.type !== mode) throw Error()
    return [definition(item)]
  } catch {
    throw Error(
      mode === 'params' ? '请检查参数类型列表。' : '签名无效，请检查名称、括号和参数类型。',
    )
  }
}

function args(params: readonly AbiParameter[], values: unknown): unknown[] {
  if (!Array.isArray(values) || values.length !== params.length)
    throw Error('请按顺序提供 ' + params.length + ' 个参数。')
  return params.map((p, i) => convert(p, values[i]))
}
function convert(p: AbiParameter, v: unknown): unknown {
  const inner = array.exec(p.type)
  if (inner) {
    if (!Array.isArray(v) || v.length > 9999 || (inner[2] && Number(inner[2]) !== v.length))
      throw Error('请检查数组长度，最多 9999 项。')
    return v.map((x) => convert({ ...p, type: inner[1]! }, x))
  }
  if ('components' in p) return args(p.components, v)
  const num = integer.exec(p.type)
  if (num) {
    if (!Number.isSafeInteger(v) && (typeof v !== 'string' || !/^-?\d{1,78}$/.test(v)))
      throw Error('整数请用十进制填写，大整数请加双引号。')
    const n = BigInt(v as string | number)
    const width = Number(num[2])
    if ((num[1] === 'uint' ? BigInt.asUintN(width, n) : BigInt.asIntN(width, n)) !== n)
      throw Error('整数超出 ' + p.type + ' 范围。')
    return n
  }
  if (p.type === 'bool' && typeof v === 'boolean') return v
  if (typeof v === 'string') {
    if (p.type === 'address' && /^0x[0-9a-f]{40}$/i.test(v)) return address(v).checksum
    if (p.type === 'string' && !/[\ud800-\udfff]/u.test(v)) return v
    const size = bytes.exec(p.type)
    if (
      size &&
      /^0x(?:[a-f0-9]{2})*$/i.test(v) &&
      (!size[1] || v.length === 2 + Number(size[1]) * 2)
    )
      return v.toLowerCase()
  }
  throw Error('参数不符合 ' + p.type + ' 类型。')
}
function parseValues(text: string) {
  // Check numeric literals before JSON.parse can round them to floating point.
  const tokens = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  for (const [token] of text.matchAll(tokens)) {
    if (token.startsWith('"')) continue
    if (!/^-?(?:0|[1-9]\d*)$/.test(token))
      throw Error('仅支持十进制整数，不能使用小数或科学计数法。')
    if (!Number.isSafeInteger(Number(token))) throw Error('大整数请加双引号以保持精度。')
  }
  try {
    return JSON.parse(text)
  } catch {
    throw Error('参数须为 JSON 数组。')
  }
}
export function encode(def: Definition, text: string) {
  if (text.length > maxSize) throw Error('参数输入过长。')
  const values = args(def.params, parseValues(text))
  const types = def.params.map((p) => p.type)
  const packable = !types.some(
    (t) => t.startsWith('tuple') || t.includes('][') || /^(?:string|bytes)\[/.test(t),
  )
  try {
    const encoded = encodeAbiParameters(def.params, values)
    if (encoded.length > maxSize) throw Error()
    return {
      encoded,
      packed: packable ? encodePacked(types, values) : undefined,
      calldata: def.kind === 'function' ? def.selector + encoded.slice(2) : undefined,
    }
  } catch {
    throw Error('编码失败，请检查输入类型、取值及数据长度。')
  }
}
export function decode(def: Definition, text: string) {
  let data = text.trim().toLowerCase()
  if (data.length > maxSize + 8 || !/^0x(?:[0-9a-f]{2})*$/.test(data))
    throw Error('请输入带 0x 前缀的完整十六进制字节，最多 128 KiB（含前缀）。')
  if (def.kind === 'function') {
    if (!def.selector || !data.startsWith(def.selector))
      throw Error('函数选择器不匹配，请核对签名和 calldata。')
    data = '0x' + data.slice(10)
  }
  try {
    const values = decodeAbiParameters(def.params, data as `0x${string}`)
    if (encodeAbiParameters(def.params, values).toLowerCase() !== data) throw Error()
    return JSON.stringify(
      values,
      (_, v) => (typeof v === 'bigint' || typeof v === 'number' ? String(v) : v),
      2,
    )
  } catch {
    throw Error('无法按当前参数类型解码，请检查长度、偏移量和补零。')
  }
}

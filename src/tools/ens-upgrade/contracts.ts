import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  isAddress,
  keccak256,
  labelhash,
  namehash,
  parseAbi,
  parseAbiParameters,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { packetToBytes } from 'viem/ens'
import { ensName } from '../ens/resolve'
import { universalResolverAddress } from '../ens/walletRecords'

export class UpgradeError extends Error {}
export class HistoryConflict extends UpgradeError {}
export class PreparedResolverRequired extends UpgradeError {}
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new UpgradeError(message)
}

// Ethereum mainnet. Pin the deployed runtimes including their immutables.
export const contracts = {
  // MetaMask EIP7702StatelessDeleGatorImpl v1.3.0, Ethereum mainnet.
  metamask: '0x63c0c19a282a1b52b07dd5a65b58948a07dae32b',
  legacy: '0x314159265dd8dbb310642f98f50c066173c1259b',
  registry: '0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e',
  registrar: '0x57f1887a8bf19b14fc0df6fd9b2acc9af147ea85',
  wrapper: '0xd4416b13d2b3a9abae7acd5d6c2bbdbe25686401',
  v2: '0xf60aba43e1f7f3dab1186ff03b561401c9df85e2',
  receiver: '0xab821ca676cf2e0790fa273526a165cfa86aeb64',
  grave: '0xda021a2c1c2f99574d861ef8c6fa745851beb7f6',
  fallback: '0x394d8eb4a4fdf599384deab25f31d111d755c398',
  factory: '0x77510ba162dfea3d8989e3f0928a691b345730d2',
  implementation: '0x565b0f456a04ac9b48758190e90030623cff57c5',
  universal: universalResolverAddress,
  universalProxy: '0xcffd2ae680cd110d28739a70922636b5937b022b',
  universalV2: '0x06fdd07f007adac667177b46ab2eb9a75132cfd5',
  public1: '0x4976fb03c32e5b8cfe2b6ccb31c09ba78ebaba41',
  public2: '0x231b0ee14048e9dccd1d247744d114a4eb5e8e63',
  public3: '0xf29100983e058b709f3d539b0c765937b804ac15',
} as const
export type Key = keyof typeof contracts
export const runtimes: Record<Key, Hex> = {
  metamask: '0x0b77e469f5603ed1e9ff0e7ee56238b61a8cf7cb3185b33e53e2eeaad50109ab',
  legacy: '0xcad6eba5fdfe5ee65504c43ed6edd21adf904807e32b60b965d1e8887a2971da',
  registry: '0xd6bfd5d6f1384a1f6ea57b8a8412de5552f138d42021cf7c4941e33206f529e4',
  registrar: '0x15557327bea19f454db3ec207da1a440b6d9318af56e52e2a3eba440d4b62e0a',
  wrapper: '0xb2d3098f0579718d88a04ee65d3c6827a76823316ceed387945ad993fc6dbb6c',
  v2: '0xe2873b2a7becb1c9f1d017027d5b528ea4e797e609acaa7a4194694e718a0273',
  receiver: '0xa94f1d887d14585b0f121c5404ed30702d38d242a8d2f19f7000d6a3e3eb3f65',
  grave: '0x297caf9299a47b9b18936a7770fe3152de15ee0eccf445ebc32e515e907c3b93',
  fallback: '0x5870608f2f9ddbf4cb8d5e8b937a79b60a95f1cb1a2d82d4ecd3c0cfcc0778f6',
  factory: '0xc251b434fe75ce3ca024e85883aafd7c1d0b8e382d747b537c5930018b144a91',
  implementation: '0x25df12e14187ae568dca1861b918e01b6e24a671dea6089a6dbbe60c5d3ef640',
  universal: '0xf7ead24f8e5e731683ed38f7cd5052db9e3e8150fb2b5bc76c1a1bb450af74c5',
  universalProxy: '0x9e9a5896c68cb6803d2833a9d0805e6c212227ac5f9aeab6aab738a967ef121c',
  universalV2: '0x8670a22db547198d3c37dd7def401d10c3b765b28d3a7be6a4f5dfee86900b26',
  public1: '0x0370d116c18db61a2f90643faa12e3ae22a0b7d518ce868fe3f85e2f0d299fe5',
  public2: '0x19257636fde18e27704b400659de2cbaab55488586c18cd5b6d67f6417c8c19a',
  public3: '0x186d03e26f6e0224269c8f7f13a6334d625f1b83812db2045ac7de4f292e9336',
}

export const abi = parseAbi([
  'function owner(bytes32) view returns (address)',
  'function resolver(bytes32) view returns (address)',
  'function ownerOf(uint256) view returns (address)',
  'function nameExpires(uint256) view returns (uint256)',
  'function getApproved(uint256) view returns (address)',
  'function isApprovedForAll(address,address) view returns (bool)',
  'function isWrapped(bytes32) view returns (bool)',
  'function getData(uint256) view returns (address,uint32,uint64)',
  'function getState(uint256) view returns ((uint8 status,uint64 expiry,address latestOwner,uint256 tokenId,uint256 resource))',
  'function getResolver(string) view returns (address)',
  'function getSubregistry(string) view returns (address)',
  'function addr(bytes32) view returns (address)',
  'function addr(bytes32,uint256) view returns (bytes)',
  'function hasAddr(bytes32,uint256) view returns (bool)',
  'function text(bytes32,string) view returns (string)',
  'function contenthash(bytes32) view returns (bytes)',
  'function recordVersions(bytes32) view returns (uint64)',
  'function getRecordCount() view returns (uint256)',
  'function roleCount(uint256) view returns (uint256)',
  'function name(bytes32) view returns (string)',
  'function resolveWithGateways(bytes,bytes,string[]) view returns (bytes,address)',
  'function resolve(bytes,bytes) view returns (bytes)',
  'function getRecordId(bytes32) view returns (uint256)',
  'function ROOT_RESOURCE() view returns (uint256)',
  'function roles(uint256,address) view returns (uint256)',
  'function implementation() view returns (address)',
  'function verifyContract(address) view returns (address)',
  'function predictProxyAddress(address,uint256) view returns (address)',
  'function initialize((address account,uint256 roleBitmap)[],bytes[])',
  'function setAddress(bytes,uint256,bytes)',
  'function setText(bytes,string,string)',
  'function setContenthash(bytes,bytes)',
  'function deployProxy(address,uint256,bytes) returns (address)',
  'function safeTransferFrom(address,address,uint256,bytes)',
  'function safeTransferFrom(address,address,uint256,uint256,bytes)',
])
export function identity(input: string) {
  let name: string
  try {
    name = ensName(input)
  } catch {
    throw new UpgradeError('请填写有效的二级 .eth 名称。')
  }
  const [label, suffix, ...rest] = name.split('.')
  check(
    label && suffix === 'eth' && !rest.length && !label.includes('['),
    '仅支持二级 .eth 名称，例如 example.eth。',
  )
  return {
    name,
    label,
    node: namehash(name),
    id: BigInt(labelhash(label)),
    dns: toHex(packetToBytes(name)),
  }
}
export type Name = ReturnType<typeof identity>
export function migration(name: Name, from: Address, wrapped: boolean, resolver: Address) {
  // LibMigration.Data is a single dynamic tuple. Subregistry precedes resolver.
  const payload = encodeAbiParameters(parseAbiParameters('(string,address,address,address)'), [
    [name.label, from, zeroAddress, resolver],
  ])
  const data = wrapped
    ? encodeFunctionData({
        abi,
        functionName: 'safeTransferFrom',
        args: [from, contracts.receiver, BigInt(name.node), 1n, payload],
      })
    : encodeFunctionData({
        abi,
        functionName: 'safeTransferFrom',
        args: [from, contracts.receiver, name.id, payload],
      })
  return {
    from,
    to: getAddress(wrapped ? contracts.wrapper : contracts.registrar),
    data,
    value: '0x0' as const,
  }
}
// Only the owner gets record management and corresponding admin roles.
// Dedicated instance per name and destination. No permission to upgrade the implementation.
const setters = 0x11111111n
export const resolverRoles = setters | (setters << 128n)
export type RecordEntry =
  | { kind: 'address'; coin: bigint; value: Hex }
  | { kind: 'text'; key: string; value: string }
  | { kind: 'contenthash'; value: Hex }

export type RecordSelector =
  { kind: 'address'; coin: bigint } | { kind: 'text'; key: string } | { kind: 'contenthash' }

export function recordKey(record: RecordSelector) {
  return record.kind === 'address'
    ? 'address:' + record.coin
    : record.kind === 'text'
      ? 'text:' + record.key
      : 'contenthash'
}
export function evmCoin(coin: bigint) {
  return coin === 60n || (coin >= 0x80000000n && coin <= 0xffffffffn)
}
export function canonicalRecords(records: RecordEntry[]): RecordEntry[] {
  const seen = new Set<string>()
  let bytes = 0
  check(records.length <= 64, '解析记录超过 64 条，请使用 ENS App。')
  for (const r of records) {
    const key = recordKey(r)
    check(!seen.has(key), '存在重复的解析记录。')
    seen.add(key)
    if (r.kind === 'text') {
      check(
        r.key.length > 0 &&
          r.key.length <= 256 &&
          r.value.length > 0 &&
          r.value.length <= 8192 &&
          ![r.key, r.value].some((value) => /[\ud800-\udfff]/u.test(value)),
        '文本键或值无效。',
      )
    } else {
      check(/^0x(?:[0-9a-f]{2}){1,4096}$/i.test(r.value), '解析记录的原始字节无效。')
      if (r.kind === 'address') {
        check(r.coin >= 0n && r.coin < 2n ** 256n, 'coin type 无效。')
        if (evmCoin(r.coin)) {
          check(r.value.length === 42, 'EVM 地址必须为 20 字节。')
          check(
            isAddress(r.value) || /^0x[A-F0-9]{40}$/.test(r.value),
            'EVM 地址大小写校验失败，请核对原地址。',
          )
        }
        if (r.coin === 501n) check(r.value.length === 66, 'Solana 地址必须为 32 字节。')
        if (r.coin === 0n) {
          const script = r.value.toLowerCase()
          const witness = /^0x(?:00|5[1-9a-f]|60)([0-9a-f]{2})([0-9a-f]+)$/.exec(script)
          const size = witness ? Number.parseInt(witness[1]!, 16) : 0
          check(
            /^0x76a914[0-9a-f]{40}88ac$|^0xa914[0-9a-f]{40}87$/.test(script) ||
              (witness &&
                size >= 2 &&
                size <= 40 &&
                witness[2]!.length === size * 2 &&
                (!script.startsWith('0x00') || size === 20 || size === 32)),
            'Bitcoin 地址应为有效的 scriptPubKey 字节。',
          )
        }
      }
    }
    bytes += new TextEncoder().encode(key + r.value).length
  }
  check(bytes <= 24000, '解析记录总长度超过限制，请使用 ENS App。')
  return records
    .map((r) => (r.kind === 'text' ? { ...r } : { ...r, value: r.value.toLowerCase() as Hex }))
    .sort((a, b) => (recordKey(a) < recordKey(b) ? -1 : recordKey(a) > recordKey(b) ? 1 : 0))
}

export function exportRecords(records: RecordEntry[]) {
  return JSON.stringify(
    canonicalRecords(records).map((r) =>
      r.kind === 'address' ? { ...r, coin: r.coin.toString() } : r,
    ),
    null,
    2,
  )
}
export function importRecords(input: string) {
  check(input.length <= 100000, '记录清单过大。')
  let rows: unknown
  try {
    rows = JSON.parse(input)
  } catch {
    throw new UpgradeError('记录清单不是有效 JSON。')
  }
  check(Array.isArray(rows) && rows.length <= 64, '记录清单格式无效。')
  const records: RecordEntry[] = rows.map((r) => {
    check(r && typeof r === 'object' && typeof r.value === 'string', '记录格式无效。')
    if (r.kind === 'address') {
      check(
        typeof r.coin === 'string' && /^(0|[1-9]\d{0,77})$/.test(r.coin),
        'coin type 格式无效。',
      )
      return { kind: 'address', coin: BigInt(r.coin), value: r.value }
    }
    if (r.kind === 'text') {
      check(typeof r.key === 'string', '文本键格式无效。')
      return { kind: 'text', key: r.key, value: r.value }
    }
    check(r.kind === 'contenthash', '未知记录类型。')
    return { kind: 'contenthash', value: r.value }
  })
  return canonicalRecords(records)
}
export function prepareResolver(name: Name, from: Address, records: RecordEntry[] | Address) {
  const entries = canonicalRecords(
    typeof records === 'string' ? [{ kind: 'address', coin: 60n, value: records }] : records,
  )
  check(entries.length > 0, '解析器至少需要一条记录。')
  const setters = entries.map((r) => {
    if (r.kind === 'address')
      return encodeFunctionData({
        abi,
        functionName: 'setAddress',
        args: [name.dns, r.coin, r.value],
      })
    if (r.kind === 'text')
      return encodeFunctionData({ abi, functionName: 'setText', args: [name.dns, r.key, r.value] })
    return encodeFunctionData({ abi, functionName: 'setContenthash', args: [name.dns, r.value] })
  })
  const init = encodeFunctionData({
    abi,
    functionName: 'initialize',
    args: [[{ account: from, roleBitmap: resolverRoles }], setters],
  })
  const salt = BigInt(keccak256(init))
  const data = encodeFunctionData({
    abi,
    functionName: 'deployProxy',
    args: [contracts.implementation, salt, init],
  })
  return { salt, tx: { from, to: getAddress(contracts.factory), data, value: '0x0' as const } }
}

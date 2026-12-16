import {
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  multicall3Abi,
  toHex,
  zeroAddress,
  type Hex,
} from 'viem'
import { packetToBytes } from 'viem/ens'
import type { Read } from '../../chain/read'
import { addChain, chains, emptyRecords, recordText, textKeys } from './records'

// Mainnet Universal Resolver and Multicall3. All calls use the same block as the ETH lookup.
export const universalResolverAddress = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' as const
const multicall = '0xca11bde05977b3631167028862be2a173976ca11'
const abi = parseAbi([
  'function resolveWithGateways(bytes,bytes,string[]) view returns (bytes,address)',
  'function text(bytes32,string) view returns (string)',
  'function addr(bytes32,uint256) view returns (bytes)',
  'function contenthash(bytes32) view returns (bytes)',
])

export async function walletRecords(read: Read, tag: Hex, name: string, hash: Hex) {
  const result = emptyRecords()
  const dns = toHex(packetToBytes(name))
  const fields = [
    ...textKeys.map((key) => ({
      data: encodeFunctionData({ abi, functionName: 'text', args: [hash, key] }),
      accept(data: Hex) {
        const value = decodeFunctionResult({ abi, functionName: 'text', data })
        if (value) result.texts.push({ label: key, value: recordText(value) })
      },
    })),
    ...[...chains.keys()]
      .filter((coin) => coin !== 60)
      .map((coin) => ({
        data: encodeFunctionData({ abi, functionName: 'addr', args: [hash, BigInt(coin)] }),
        accept(data: Hex) {
          const value = decodeFunctionResult({ abi, functionName: 'addr', data })
          if (value !== '0x') addChain(result, coin, value, true)
        },
      })),
    {
      data: encodeFunctionData({ abi, functionName: 'contenthash', args: [hash] }),
      accept(data: Hex) {
        const value = decodeFunctionResult({ abi, functionName: 'contenthash', data })
        if (value !== '0x') result.content = recordText(value)
      },
    },
  ]
  try {
    const calls = fields.map(({ data }) => ({
      target: universalResolverAddress,
      allowFailure: true,
      callData: encodeFunctionData({
        abi,
        functionName: 'resolveWithGateways',
        args: [dns, data, []],
      }),
    }))
    const data = encodeFunctionData({
      abi: multicall3Abi,
      functionName: 'aggregate3',
      args: [calls],
    })
    const response = await read('eth_call', [{ to: multicall, data }, tag])
    if (
      typeof response !== 'string' ||
      response.length > 524288 ||
      !/^0x(?:[0-9a-f]{2})+$/i.test(response)
    )
      throw Error()
    const replies = decodeFunctionResult({
      abi: multicall3Abi,
      functionName: 'aggregate3',
      data: response as Hex,
    })
    if (replies.length !== fields.length) throw Error()
    replies.forEach(({ success, returnData }, i) => {
      try {
        if (!success) throw Error()
        const [answer, resolver] = decodeFunctionResult({
          abi,
          functionName: 'resolveWithGateways',
          data: returnData,
        })
        if (resolver !== zeroAddress) result.resolver = resolver
        if (answer !== '0x') fields[i]!.accept(answer)
      } catch {
        result.failed++
      }
    })
  } catch {
    result.failed = fields.length
  }
  return result
}

import { describe, expect, it } from 'vitest'
import { english, original } from './language'

describe('interface messages', () => {
  it('preserves dynamic RPC details, numbers and the original Chinese text', () => {
    const error = '钱包节点请求失败（eth_call），请检查网络或更换节点。'
    expect(original(error)).toBe(error)
    expect(english(error)).toBe('Wallet RPC failed (eth_call). Check network or switch RPC.')
    expect(english('未发现有效授权 · 区块 23456789')).toMatch(/^[^一-龥]+23456789$/)
    expect(english('1 天 2 小时 3 分 4 秒')).toBe('1d 2h 3m 4s')
  })
  it('leaves ENS text record keys intact even when they contain UI labels', () => {
    expect(english('新解析器记录与确认清单不一致。text:地址')).toMatch(/^[^一-龥]+text:地址$/)
  })
})

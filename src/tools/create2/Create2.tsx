import { useText } from '../../ui/language'
import { useState } from 'react'
import { zeroAddress } from 'viem'
import { Header } from '../../ui/Controls'
import { Workbench, Modes, Notice, Result, css } from '../../ui/Workbench'
import { attempt } from '../../chain/inputs'
import { calculate } from './calculate'

export default function Create2() {
  const t = useText()

  const [factory, setFactory] = useState('')
  const [salt, setSalt] = useState('0')
  const [code, setCode] = useState('')
  const [hash, setHash] = useState('')
  const [mode, setMode] = useState<'code' | 'hash'>('code')
  const input = mode === 'hash' ? hash : code
  const { value, error } =
    factory.trim() && input.trim() && salt.trim()
      ? attempt(() => calculate(factory, salt, input, mode === 'hash'))
      : {}
  function reset(example: boolean) {
    setMode('code')
    setHash('')
    setFactory(example ? zeroAddress : '')
    setSalt('0')
    setCode(example ? '0x00' : '')
  }
  return (
    <>
      <Header
        title={t('CREATE2 地址计算器')}
        subtitle={t('根据部署合约、Salt 和初始化代码预测合约地址。')}
      >
        <p>
          {t(
            '使用执行 CREATE2 的合约地址。工厂如会转换 Salt，请填入最终值。Init Code 包含创建字节码和 ABI 编码的构造参数，空字节串填 0x。',
          )}
        </p>
        <p>
          {t(
            '按 EIP-1014 拼接 0xff、部署合约地址、32 字节 Salt 和 Init Code 哈希。取 Keccak-256 的最后 20 字节作为地址。计算不会检查地址占用或部署是否可行。',
          )}
        </p>
      </Header>
      <Workbench>
        <section>
          <div className="row">
            <h2>{t('部署参数')}</h2>
            <div>
              <button className="quiet" onClick={() => reset(true)}>
                {t('载入标准示例')}
              </button>
              <button className="quiet" onClick={() => reset(false)}>
                {t('清空')}
              </button>
            </div>
          </div>
          <label>
            {t('部署合约地址')}
            <input
              value={factory}
              placeholder="0x…"
              spellCheck={false}
              onChange={(e) => setFactory(e.target.value)}
            />
          </label>
          <label>
            Salt
            <input
              value={salt}
              placeholder={t('十进制或 0x 十六进制，左补零到 32 字节')}
              spellCheck={false}
              onChange={(e) => setSalt(e.target.value)}
            />
          </label>
          <Modes
            value={mode}
            options={[
              ['code', 'Init Code'],
              ['hash', 'Init Code Hash'],
            ]}
            onChange={(next) => {
              if (mode !== next) {
                setMode(next)
                if (next === 'hash' && code) setHash(value?.hash ?? '')
              }
            }}
          />
          <textarea
            rows={4}
            spellCheck={false}
            aria-label={mode === 'hash' ? 'Init Code Hash' : 'Init Code'}
            value={input}
            placeholder={
              mode === 'hash' ? t('0x…（32 字节 Keccak-256）') : t('0x…（创建字节码含构造参数）')
            }
            onChange={(e) => {
              if (mode === 'hash') {
                setHash(e.target.value)
                setCode('')
              } else {
                setCode(e.target.value)
                setHash('')
              }
            }}
          />
          <Notice message={error} />
        </section>
        <section className={css.results}>
          <Result label={t('预测地址')} value={value?.result} />
          <Result label="Salt · bytes32" value={value?.padded} />
          <Result label="Init Code Hash" value={value?.hash} />
          <Result label={t('拼接值 · 85 字节')} value={value?.preimage} />
          <Result label="Keccak-256" value={value?.digest} />
        </section>
      </Workbench>
    </>
  )
}

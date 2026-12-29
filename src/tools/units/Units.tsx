import { useText } from '../../ui/language'
import { useState } from 'react'
import { Eraser } from 'lucide-react'
import { Header, CopyButton } from '../../ui/Controls'
import { css, Workbench, Modes, Result, Notice } from '../../ui/Workbench'
import { gasFee, parseAmount, precision, showAmount, groupNumber } from './amount'

function Gas() {
  const t = useText()

  const [gas, setGas] = useState('21000')
  const [price, setPrice] = useState('1')
  let total: bigint | undefined, error
  try {
    if (gas && price) total = gasFee(gas, price)
  } catch (e) {
    error = (e as Error).message
  }
  return (
    <>
      <section>
        <div className={css.bar}>
          <label>
            {t('Gas 用量')}
            <input inputMode="numeric" value={gas} onChange={(e) => setGas(e.target.value)} />
          </label>
          <label>
            {t('Gas 单价（Gwei）')}
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
        </div>
        <Notice message={error} />
        <p>{t('网络费 = Gas 用量 × 单价。使用 Gas Limit 和最高单价时，结果为费用上限。')}</p>
      </section>
      <section className={css.results}>
        {(
          [
            ['ETH', 18],
            ['Gwei', 9],
            ['Wei', 0],
          ] as const
        ).map(([name, d]) => (
          <Result
            key={name}
            label={t(name)}
            value={total === undefined ? undefined : showAmount(total, d)}
          />
        ))}
      </section>
    </>
  )
}

function Amounts({ token }: { token: boolean }) {
  const t = useText()

  const [digits, setDigits] = useState('18')
  const [source, setSource] = useState({ index: 0, value: '1' })
  const [group, setGroup] = useState(true)
  let n: bigint | undefined,
    error,
    decimals = 18
  const names = token ? ['Token', '最小单位', 'Hex'] : ['ETH', 'Gwei', 'Wei', 'Hex']
  function scale(i: number) {
    return i === names.length - 1
      ? ('hex' as const)
      : i === 0
        ? decimals
        : !token && i === 1
          ? 9
          : 0
  }
  try {
    if (token) decimals = precision(digits)
    if (source.value) n = parseAmount(source.value, scale(source.index))
  } catch (e) {
    error = (e as Error).message
  }
  return (
    <section className={css.amounts}>
      {token && (
        <div className={css.bar}>
          <label>
            Decimals
            <input inputMode="numeric" value={digits} onChange={(e) => setDigits(e.target.value)} />
          </label>
          <div className={css.modes}>
            {['6', '8', '18'].map((d) => (
              <button key={d} aria-pressed={digits === d} onClick={() => setDigits(d)}>
                {d}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="row">
        <h2>{t('金额转换')}</h2>
        <button className="quiet" onClick={() => setSource({ index: 0, value: '' })}>
          <Eraser />
          {t('清空')}
        </button>
      </div>
      {names.map((name, i) => {
        const raw = n === undefined ? undefined : showAmount(n, scale(i))
        const value = i === source.index ? source.value : (raw ?? '')
        return (
          <div key={name} className={css.field}>
            <div className="row">
              <label htmlFor={'amount' + i}>{t(name)}</label>
              {group && raw && raw.split('.')[0]!.length >= 4 && scale(i) !== 'hex' && (
                <span className={css.chip}>{groupNumber(raw)}</span>
              )}
            </div>
            <div className={css.entry}>
              <input
                id={'amount' + i}
                spellCheck={false}
                inputMode={scale(i) === 'hex' ? 'text' : 'decimal'}
                value={value}
                placeholder="0"
                onChange={(e) => setSource({ index: i, value: e.target.value })}
              />
              {raw !== undefined ? (
                <CopyButton compact label={t('复制' + name)} value={raw} />
              ) : (
                <span />
              )}
            </div>
          </div>
        )
      })}
      <Notice message={error} />
      <div className="row">
        <label className={css.check}>
          <input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />
          {t('千分位预览')}
        </label>
        <p>{t('复制完整数值，不带分隔符')}</p>
      </div>
    </section>
  )
}
export default function Units() {
  const t = useText()

  const [mode, setMode] = useState<'eth' | 'token' | 'gas'>('eth')
  return (
    <>
      <Header title={t('Ethereum 单位转换')} subtitle={t('编辑任意一行，即时换算其他单位。')}>
        <p>{t('1 ETH = 10⁹ Gwei = 10¹⁸ Wei。Hex 表示最小单位的十六进制整数。')}</p>
        <p>{t('Token 的 Decimals 请以合约为准。切换精度会保留最后编辑的字段，其他值随之更新。')}</p>
      </Header>
      <Workbench>
        <Modes
          options={[
            ['eth', 'ETH 单位'],
            ['token', 'ERC-20 Token'],
            ['gas', 'Gas 费用'],
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'gas' ? <Gas /> : <Amounts key={mode} token={mode === 'token'} />}
      </Workbench>
    </>
  )
}

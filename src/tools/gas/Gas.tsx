import { useState } from 'react'
import { formatUnits } from 'viem'
import { Header } from '../../ui/Controls'
import { css, Result, Workbench, Notice } from '../../ui/Workbench'
import { Mainnet } from '../../chain/Mainnet'
import { readFees } from './fees'
import styles from './Gas.module.css'

const gwei = (n: bigint) => formatUnits(n, 9)
export default function Gas() {
  const [gas, setGas] = useState('21000')
  const units = /^[1-9]\d{0,11}$/.test(gas) ? BigInt(gas) : undefined
  const usage = (
    <section>
      <label>
        Gas 用量
        <input inputMode="numeric" value={gas} onChange={(e) => setGas(e.target.value)} />
      </label>
      <Notice message={units === undefined ? '请输入最多 12 位的正整数。' : undefined} />
    </section>
  )
  return (
    <>
      <Header
        title="Gas Tracker"
        subtitle="追踪 Ethereum 基础费与优先费，按 Gas 用量估算执行费用。"
      >
        <p>
          读取最近最多 12 个区块，分别取每块按 Gas 用量加权的 P10、P50、P90
          优先费，再对各档取中位数，向下取整到 Wei。
        </p>
        <p>
          参考单价为下一块基础费加优先费。节点不支持历史查询时，使用当前基础费与节点报价。各档仅供比较，不保证成交时间，估算不含
          Blob 费用。
        </p>
      </Header>
      <Workbench>
        <Mainnet
          identity="gas"
          query={readFees}
          action="刷新 Gas"
          poll
          placeholder={
            <>
              <section>
                <h2>基础费趋势</h2>
                <p>选择钱包节点并刷新 Gas 后，这里将显示最近区块的基础费及优先费报价。</p>
              </section>
              {usage}
            </>
          }
        >
          {({ base, next, tips, history, fallback }, block) => {
            const max = history.reduce((m, x) => (x > m ? x : m), 1n)
            return (
              <>
                <section>
                  <div className="row">
                    <div>
                      <p>当前基础费 · Gwei</p>
                      <div className={css.metric}>{gwei(base)}</div>
                    </div>
                    {next !== undefined && (
                      <div>
                        <p>下一块基础费 · Gwei</p>
                        <div className={css.metric}>{gwei(next)}</div>
                      </div>
                    )}
                  </div>
                  {history.length > 0 ? (
                    <div>
                      <div className={styles.chart} aria-label="历史基础费">
                        {history.map((v, i) => {
                          const label = `#${block.number - BigInt(history.length - 1 - i)} · ${gwei(v)} Gwei`
                          return (
                            <div
                              key={i}
                              title={label}
                              aria-label={label}
                              style={{ height: Math.max(2, Number((v * 100n) / max)) + '%' }}
                            />
                          )
                        })}
                      </div>
                      <p>最近 {history.length} 块基础费 · 从左至右，最新在右</p>
                    </div>
                  ) : (
                    <p>历史数据不可用，使用节点当前报价（{fallback}）。</p>
                  )}
                </section>
                {usage}
                <section>
                  <div>
                    {tips.map((tip, i) => {
                      const price = (next ?? base) + tip
                      return (
                        <div key={i} className={styles.fee}>
                          <strong>
                            {fallback ? '当前报价' : ['低 · P10', '中 · P50', '高 · P90'][i]}
                          </strong>
                          <div>
                            <code>{gwei(price)} Gwei</code>
                            <p>含优先费 {gwei(tip)} Gwei</p>
                          </div>
                          <div>
                            <Result
                              label="预估费用 · ETH"
                              value={units ? formatUnits(price * units, 18) : undefined}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              </>
            )
          }}
        </Mainnet>
      </Workbench>
    </>
  )
}

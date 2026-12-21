import { useLocale, countText, useText } from '../../ui/language'
import { useState } from 'react'
import { formatUnits } from 'viem'
import { Header, CopyButton } from '../../ui/Controls'
import { css, Workbench, Modes, Notice, Result } from '../../ui/Workbench'
import { Mainnet } from '../../chain/Mainnet'
import { attempt } from '../../chain/inputs'
import { balances, owners, tokenAddress } from './query'
import styles from './Balances.module.css'

export default function Balances() {
  const t = useText()
  const locale = useLocale()

  const [mode, setMode] = useState<'eth' | 'token'>('eth')
  const [contract, setContract] = useState('')
  const [input, setInput] = useState('')
  const [hide, setHide] = useState(false)
  const parsed = input.trim() ? attempt(() => owners(input)) : {}
  const token = mode === 'token' && contract.trim() ? attempt(() => tokenAddress(contract)) : {}
  const name = mode === 'eth' ? 'ETH' : 'Token'
  return (
    <>
      <Header
        title={t('批量余额查询')}
        subtitle={t('在同一区块核对多个地址的 ETH 或 ERC-20 余额。')}
      >
        <p>
          {t(
            '输入最多 100 个不同的地址，按首次出现顺序去重。查询单个代币时请自行核对主网合约。合约未返回有效 Decimals 时只显示原始整数。',
          )}
        </p>
        <p>
          {t(
            '失败项保留在列表中，不计入小计。复制的制表符分隔文本包含完整地址、原始整数和显示值，导入电子表格时请将金额列设为文本。',
          )}
        </p>
      </Header>
      <Workbench>
        <Modes
          value={mode}
          options={[
            ['eth', 'ETH'],
            ['token', 'ERC-20'],
          ]}
          onChange={setMode}
        />
        <section>
          {mode === 'token' && (
            <label>
              {t('代币合约地址')}
              <input
                value={contract}
                onChange={(e) => setContract(e.target.value)}
                spellCheck={false}
                placeholder="0x…"
              />
            </label>
          )}
          <label>
            {t('账户地址')}
            <textarea
              spellCheck={false}
              autoComplete="off"
              rows={6}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('每行一个地址，也可用空格或逗号分隔')}
            />
          </label>
          <Notice message={token.error || parsed.error} />
          <div className="row">
            <p>
              {parsed.value
                ? locale === 'en'
                  ? countText(t, parsed.value.list.length, '个地址', 'address', 'addresses') +
                    ' · ' +
                    countText(t, parsed.value.duplicates, '项', 'duplicate') +
                    ' removed'
                  : `${parsed.value.list.length} 个地址 · 已去重 ${parsed.value.duplicates} 项`
                : t('最多 100 个不同地址')}
            </p>
            <button className="quiet" onClick={() => setInput('')}>
              {t('清空')}
            </button>
          </div>
        </section>
        <Mainnet
          action={t('查询余额')}
          identity={JSON.stringify([mode, contract, input])}
          disabled={!parsed.value || (mode === 'token' && !token.value)}
          query={balances(parsed.value?.list ?? [], token.value)}
        >
          {({ rows, sum, failed, decimals }, block) => {
            const unit = decimals === undefined ? '最小单位' : name
            const display = (n: bigint) => formatUnits(n, decimals ?? 0)
            const visible = rows.filter((r) => !hide || r.amount !== 0n)
            const tsv = [
              'block\tasset\taddress\traw\tdecimals\tbalance\tstatus',
              ...visible.map((r) =>
                [
                  block.number,
                  token.value ?? 'ETH',
                  r.owner,
                  r.amount,
                  decimals,
                  r.amount === undefined ? '' : display(r.amount),
                  r.amount === undefined ? 'error' : 'ok',
                ].join('\t'),
              ),
            ].join('\n')
            return (
              <section>
                <div className="row">
                  <h2>
                    {t('查询成功')} {rows.length - failed} / {rows.length}
                  </h2>
                  <span className={css.chip}>
                    {decimals === undefined ? t('精度未知') : 'Decimals · ' + decimals}
                  </span>
                </div>
                <Notice
                  message={
                    decimals === undefined ? '无法读取代币精度，仅显示最小单位。' : undefined
                  }
                />
                <Notice message={failed ? `${failed} 项失败，小计仅含成功项。` : undefined} />
                <Result
                  label={t((failed ? '成功项小计' : '合计') + ' · ' + unit)}
                  value={display(sum)}
                />
                <div className="row">
                  <label className={css.check}>
                    <input
                      type="checkbox"
                      checked={hide}
                      onChange={(e) => setHide(e.target.checked)}
                    />
                    {t('隐藏零余额')}
                  </label>
                  <CopyButton value={tsv} label={t('复制当前列表')} />
                </div>
                <div>
                  {visible.length ? (
                    visible.map((r) => (
                      <div key={r.owner} className={styles.row}>
                        <code>{r.owner}</code>
                        {r.amount === undefined ? (
                          <strong>{t('查询失败')}</strong>
                        ) : (
                          <code>
                            {display(r.amount)} {t(unit)}
                          </code>
                        )}
                      </div>
                    ))
                  ) : (
                    <p>{t('没有非零余额。')}</p>
                  )}
                </div>
              </section>
            )
          }}
        </Mainnet>
      </Workbench>
    </>
  )
}

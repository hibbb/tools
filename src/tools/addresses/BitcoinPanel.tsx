import { useMemo, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Eraser } from 'lucide-react'
import { useText } from '../../ui/language'
import { CopyButton } from '../../ui/Controls'
import { Modes, Notice, Result, css } from '../../ui/Workbench'
import { lookup, extractBitcoin, networks, type Network } from './bitcoin'
import styles from './Addresses.module.css'

function Single() {
  const t = useText()
  const [input, setInput] = useState('')
  const [network, setNetwork] = useState<Network>()
  const { data, error, script } = lookup(input, network, true)
  return (
    <>
      <section>
        <label>
          {t('Bitcoin 地址或 scriptPubKey')}
          <input
            autoComplete="off"
            spellCheck={false}
            placeholder="1… / 3… / bc1… / tb1… / 0x…"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setNetwork(undefined)
            }}
          />
        </label>
        {script && (
          <>
            <p>{t('脚本不包含网络信息。请选择目标网络。')}</p>
            <Modes
              label="目标网络"
              options={networks.map((n) => [n, n] as const)}
              value={network ?? ''}
              onChange={(v) => {
                if (v) setNetwork(v)
              }}
            />
          </>
        )}
        <Notice message={error} />
        {data && (
          <p className="status-text" data-tone="success">
            {t(script ? '脚本转换成功' : '地址校验通过')} · {data.network} · {data.type} ·{' '}
            {data.encoding}
          </p>
        )}
      </section>
      {data && (
        <>
          <section className={css.results}>
            <Result label={t('Bitcoin 地址')} value={data.address} />
            {data.version !== undefined && (
              <>
                <Result label="Witness Version" display={String(data.version)} />
                <Result label="Witness Program" value={data.program} />
              </>
            )}
            <Result label="scriptPubKey" value={data.script} />
          </section>
          <section>
            {data.network === 'Mainnet' ? (
              <p>{t('ENS BTC 记录（Coin Type 0）使用上方的 scriptPubKey。')}</p>
            ) : (
              <Notice tone="warning" message="测试网络地址，请勿用于主网收款或 ENS BTC 记录。" />
            )}
            <div className={styles.qr}>
              <QRCodeSVG
                size={156}
                fgColor="#483c32"
                value={data.address}
                marginSize={4}
                title={t('Bitcoin 地址二维码')}
              />
              <div>
                <p>{t('二维码仅包含地址。扫码后请核对网络和完整地址。')}</p>
                <code>{data.address}</code>
              </div>
            </div>
          </section>
        </>
      )}
    </>
  )
}
function Compare() {
  const t = useText()
  const [inputs, setInputs] = useState(['', ''])
  const rows = inputs.map((v) => lookup(v))
  const a = rows[0]!.data,
    b = rows[1]!.data
  const same = a && b && a.network === b.network && a.script === b.script
  return (
    <>
      <section>
        {rows.map(({ data, error }, i) => (
          <div key={i}>
            <label>
              {t(i ? '地址 B' : '地址 A')}
              <input
                autoComplete="off"
                spellCheck={false}
                value={inputs[i]}
                onChange={(e) => setInputs(inputs.map((s, j) => (i === j ? e.target.value : s)))}
              />
            </label>
            <Notice message={error} />
            {data && (
              <p>
                {data.network} · {data.type}
              </p>
            )}
          </div>
        ))}
      </section>
      {a && b && (
        <section>
          <h2 className="status-text" data-tone={same ? 'success' : 'danger'}>
            {t(same ? '地址相同' : '地址不同')}
          </h2>
          {a.network !== b.network && (
            <Notice
              message={
                a.script === b.script
                  ? '网络不同，底层脚本相同，请勿混用。'
                  : '网络不同，请勿混用。'
              }
            />
          )}
          <div className={styles.compare}>
            {[a, b].map(({ address }, i) => (
              <div key={i}>
                {[...address].map((c, j) =>
                  a.address[j] === b.address[j] ? c : <mark key={j}>{c}</mark>,
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
function Batch() {
  const t = useText()
  const [input, setInput] = useState('')
  const [sort, setSort] = useState(false)
  const { data, error } = useMemo(() => {
    try {
      return { data: extractBitcoin(input, sort) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [input, sort])
  return (
    <>
      <section>
        <div className="row">
          <h2>{t('批量提取')}</h2>
          <button className="quiet" onClick={() => setInput('')}>
            <Eraser />
            {t('清空')}
          </button>
        </div>
        <textarea
          aria-label={t('批量文本')}
          rows={5}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('粘贴包含多个地址的文本…')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <label className={css.check}>
          <input type="checkbox" checked={sort} onChange={() => setSort(!sort)} />
          {t('按地址升序排列')}
        </label>
        <p>
          {t('仅提取独立的 Bitcoin 地址，按网络分组并去重。校验失败数仅统计识别到的候选地址。')}
        </p>
        <Notice message={error} />
        {data && (
          <>
            <p>
              {t('有效地址 ·')} {data.count} · {t('重复')} {data.duplicates} · {t('校验失败')}{' '}
              {data.invalid}
            </p>
            {data.groups.length > 1 && <Notice tone="warning" message="网络不同，请勿混用。" />}
          </>
        )}
      </section>
      {data?.groups.map((g) => (
        <section key={g.network}>
          <div className="row">
            <h2>
              {g.network} · {g.count}
            </h2>
            <CopyButton label={t('复制地址') + ' · ' + g.network} value={g.result} />
          </div>
          <p>{g.counts.map(([type, n]) => type + ' × ' + n).join(' · ')}</p>
          <textarea aria-label={g.network} rows={5} readOnly value={g.result} spellCheck={false} />
        </section>
      ))}
    </>
  )
}
export default function BitcoinPanel({ mode }: { mode: 'single' | 'compare' | 'batch' }) {
  return mode === 'single' ? <Single /> : mode === 'compare' ? <Compare /> : <Batch />
}

import { useState, useMemo } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Eraser } from 'lucide-react'
import { Header, CopyButton } from '../../ui/Controls'
import { Notice, Result, Workbench, Modes, css } from '../../ui/Workbench'
import { address, extract } from './address'
import styles from './Addresses.module.css'

function parse(input: string) {
  try {
    return input.trim() ? { data: address(input) } : {}
  } catch (e) {
    return { error: (e as Error).message }
  }
}
function lookup(input: string, name: string, update: (v: string) => void) {
  const { data, error } = parse(input)
  return {
    data,
    field: (
      <>
        <label>
          {name}
          <input
            autoComplete="off"
            spellCheck={false}
            value={input}
            placeholder="0x…"
            onChange={(e) => update(e.target.value)}
          />
        </label>
        <Notice message={error} />
        {data && (
          <p className="status-text" data-tone={data.verified ? 'success' : undefined}>
            {data.verified ? '与 EIP-55 校验格式一致' : '地址格式有效，已生成 EIP-55 大小写'}
          </p>
        )}
      </>
    ),
  }
}

function Single() {
  const [input, setInput] = useState('')
  const { data, field } = lookup(input, '地址或 bytes32', setInput)
  return (
    <>
      <section>{field}</section>
      <section className={css.results}>
        <Result label="EIP-55" value={data?.checksum} />
        <Result label="全小写" value={data?.lower} />
        <Result label="全大写" value={data?.upper} />
        <Result label="bytes32" value={data?.padded} />
      </section>
      {data && (
        <section>
          <h2>地址二维码</h2>
          <div className={styles.qr}>
            <QRCodeSVG
              size={156}
              fgColor="#483c32"
              value={data.checksum}
              marginSize={4}
              title="EIP-55 地址二维码"
            />
            <div>
              <p>仅包含校验和地址，不含链 ID 或金额。扫码后请核对完整地址。</p>
              <code>{data.checksum}</code>
            </div>
          </div>
        </section>
      )}
    </>
  )
}
function Compare() {
  const [first, setFirst] = useState(''),
    [second, setSecond] = useState('')
  const a = lookup(first, '地址 A', setFirst),
    b = lookup(second, '地址 B', setSecond)
  const left = a.data?.lower,
    right = b.data?.lower
  const differences = left && right ? [...left].filter((v, i) => v !== right[i]).length : 0
  return (
    <>
      <section>
        {a.field}
        {b.field}
      </section>
      {left && right && (
        <section>
          <h2 className="status-text" data-tone={differences ? 'danger' : 'success'}>
            {differences ? '地址不同 · ' + differences + ' 处差异' : '地址相同'}
          </h2>
          {differences > 0 && <p>按小写比较，反色及下划线标出不同字符。</p>}
          <div className={styles.compare}>
            {[left, right].map((v, j) => (
              <div key={j}>
                {[...v].map((c, i) => (left[i] === right[i] ? c : <mark key={i}>{c}</mark>))}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
function Batch() {
  const [input, setInput] = useState(''),
    [sort, setSort] = useState(false)
  const { data, error } = useMemo(() => {
    try {
      return { data: extract(input, sort) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [input, sort])
  return (
    <>
      <section>
        <div className="row">
          <h2>批量提取</h2>
          <button className="quiet" onClick={() => setInput('')}>
            <Eraser />
            清空
          </button>
        </div>
        <textarea
          aria-label="批量文本"
          rows={5}
          value={input}
          autoComplete="off"
          spellCheck={false}
          placeholder="粘贴包含多个地址的文本…"
          onChange={(e) => setInput(e.target.value)}
        />
        <label className={css.check}>
          <input type="checkbox" checked={sort} onChange={(e) => setSort(e.target.checked)} />
          按地址升序排列
        </label>
        <p>提取独立的 40 位十六进制地址，按地址去重，跳过校验错误的混合大小写地址。</p>
        <Notice message={error} />
      </section>
      {data && (
        <section>
          <div className="row">
            <h2>有效地址 · {data.count}</h2>
            {data.result && <CopyButton label="复制全部地址" value={data.result} />}
          </div>
          <p className="status-text" data-tone={data.invalid ? 'warning' : undefined}>
            重复 {data.duplicates} 条 · 校验失败 {data.invalid} 条
          </p>
          <textarea
            aria-label="提取结果"
            rows={5}
            readOnly
            value={data.result}
            placeholder="未提取到有效地址"
          />
        </section>
      )}
    </>
  )
}

export default function Addresses() {
  const [mode, setMode] = useState<'single' | 'compare' | 'batch'>('single')
  return (
    <>
      <Header title="地址工具" subtitle="校验 Ethereum 地址，转换格式或逐位比较。">
        <p>
          允许全小写或全大写地址。混合大小写须符合 EIP-55。地址按 ABI address 规则左补 12
          个零字节得到 bytes32。
        </p>
        <p>本工具不查询账户归属、合约状态或资金安全性。</p>
      </Header>
      <Workbench>
        <Modes
          options={[
            ['single', '校验与转换'],
            ['compare', '地址比较'],
            ['batch', '批量处理'],
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'single' ? <Single /> : mode === 'compare' ? <Compare /> : <Batch />}
      </Workbench>
    </>
  )
}

import { useState } from 'react'
import { ArrowLeftRight, ArrowRight, Eraser } from 'lucide-react'
import { Header, CopyButton, Select } from '../../ui/Controls'
import { names, targets, convert, type Format, type Source } from './convert'
import styles from './Converter.module.css'

function run(input: string, from: Source, to: Format, strip: boolean) {
  if (!input) return {}
  try {
    return { result: convert(input, from, to, strip) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '转换失败' }
  }
}
const option = (key: Format) => [key, names[key]] as const
export default function Converter() {
  const [from, setFrom] = useState<Source>('hex')
  const [to, setTo] = useState<Format>('utf8')
  const [input, setInput] = useState('')
  const [strip, setStrip] = useState(false)
  const textOutput = to === 'utf8' || to === 'ascii'
  const { result, error } = run(input, from, to, textOutput && strip)
  const reverse = to === 'uint256' ? 'bytes32' : to
  const preview = result?.value.replace(/[\p{Cc}\uFEFF]/gu, (c) =>
    c === '\0'
      ? '\\0'
      : JSON.stringify(c).slice(1, -1) === c
        ? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
        : JSON.stringify(c).slice(1, -1),
  )
  function swap() {
    if (!result) return
    setInput(result.value)
    setFrom(reverse)
    setTo(from === 'bytes32' && reverse === 'decimal' ? 'uint256' : from)
    setStrip(false)
  }
  return (
    <>
      <Header title="Web3 类型转换" subtitle="在文本、十六进制字节和无符号整数之间实时转换。">
        <p>先选择输入类型，再粘贴内容。例如，文本 42 转为 0x3432，整数 42 转为 0x2a。</p>
        <p>
          Hex 每字节两位，前缀 0x 可选。文本和字节转 bytes32 时右补零，整数转 uint256
          时左补零。交换方向会使用完整结果，去零或转为整数后可能无法恢复原始字节。
        </p>
        <p>输入上限 64 KiB，整数上限 2²⁵⁶ − 1。复制结果时保留原始控制字符。</p>
      </Header>
      <div className={styles.types}>
        <div>
          <div className="label">来源类型</div>
          <Select
            name="来源类型"
            value={from}
            options={(Object.keys(targets) as Source[]).map(option)}
            onChange={(v) => {
              const next = v as Source
              setFrom(next)
              setStrip(false)
              if (!targets[next].includes(to)) setTo(targets[next][0]!)
            }}
          />
        </div>
        <button
          className="icon border"
          aria-label="交换类型和结果"
          title="交换类型和结果"
          onClick={swap}
          disabled={!result?.value}
        >
          <ArrowLeftRight />
        </button>
        <div>
          <div className="label">目标类型</div>
          <Select
            name="目标类型"
            value={to}
            options={targets[from].map(option)}
            onChange={(v) => {
              setTo(v as Format)
              setStrip(false)
            }}
          />
        </div>
      </div>
      <section className={styles.box}>
        <div className="row">
          <h2>输入</h2>
          <button className="quiet" disabled={!input} onClick={() => setInput('')}>
            <Eraser />
            清空
          </button>
        </div>
        <textarea
          aria-label="输入"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          value={input}
          placeholder={'输入或粘贴 ' + names[from] + '…'}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className={styles.options}>
          {error ? <span role="alert">{error}</span> : <span>{result?.size ?? 0} 字节</span>}
          {textOutput && (
            <label>
              <input type="checkbox" checked={strip} onChange={(e) => setStrip(e.target.checked)} />
              去掉尾部 00（有损）
            </label>
          )}
          {to === 'bytes32' && '右补零至 32 字节'}
          {to === 'uint256' && '左补零至 32 字节'}
        </div>
      </section>
      <section className={styles.box}>
        <div className="row">
          <h2>结果</h2>
          {result ? (
            <CopyButton value={result.value} label="复制结果" />
          ) : (
            <span className={styles.hint}>
              {names[from]} <ArrowRight /> {names[to]}
            </span>
          )}
        </div>
        <textarea
          aria-label="结果"
          readOnly
          value={preview ?? ''}
          placeholder={result ? '空字符串' : '转换结果将在这里显示'}
        />
        {result && preview !== result.value && <p>控制字符已转义显示，复制时保留原值。</p>}
      </section>
    </>
  )
}

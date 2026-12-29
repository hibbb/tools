import { useText } from '../../ui/language'
import { useMemo, useRef, useState } from 'react'
import { Header, Select } from '../../ui/Controls'
import { css, Modes, Notice, Result, Workbench } from '../../ui/Workbench'
import { definitions, encode, decode, maxSize, type Definition, type Mode } from './codec'

const signature = 'transfer(address,uint256)'
const sample = '["0x0000000000000000000000000000000000000001", "42"]'
const defaults = {
  function: signature,
  params: 'uint256, string',
  event: 'Transfer(address indexed from, address indexed to, uint256 value)',
  json: '',
}
const labels = { function: '函数签名', params: '参数类型', event: '事件签名', json: 'JSON ABI' }

function Values({ def, initial }: { def?: Definition; initial: string }) {
  const t = useText()

  const [action, setAction] = useState<'encode' | 'decode'>('encode')
  const [values, setValues] = useState(initial)
  const [data, setData] = useState('')
  const encoding = action === 'encode'
  const fn = def?.kind === 'function'
  const { output, decoded, error } = useMemo(() => {
    if (!def) return {}
    try {
      if (encoding) return values.trim() ? { output: encode(def, values) } : {}
      return data.trim() ? { decoded: decode(def, data) } : {}
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [def, values, data, encoding])
  const encoded = output?.calldata ?? output?.encoded
  function change(next: typeof action) {
    if (next === action) return
    if (next === 'decode') setData(encoded ?? '')
    else setValues(decoded ?? '')
    setAction(next)
  }
  if (!def) return null
  return (
    <>
      <section>
        <div className="row">
          <Modes
            label={t('操作')}
            options={[
              ['encode', '编码'],
              ['decode', '解码'],
            ]}
            value={action}
            onChange={change}
          />
          <button
            className="quiet"
            onClick={() => {
              setData('')
              setValues('')
            }}
          >
            {t('清空数据')}
          </button>
        </div>
        {encoding ? (
          <>
            <label>
              {t('参数值（JSON 数组）')}
              <textarea
                rows={3}
                value={values}
                spellCheck={false}
                autoComplete="off"
                placeholder={t('按签名顺序填写参数，无参数时填写 []')}
                onChange={(e) => setValues(e.target.value)}
              />
            </label>
            <p>{t('大整数请加双引号。数组和元组按顺序嵌套，地址和字节串以 0x 开头。')}</p>
          </>
        ) : (
          <label>
            {fn ? 'Calldata' : t('ABI 数据')}
            <textarea
              value={data}
              spellCheck={false}
              rows={4}
              autoComplete="off"
              placeholder={fn ? t('0x…（包含函数选择器）') : t('0x…（不含选择器）')}
              onChange={(e) => setData(e.target.value)}
            />
          </label>
        )}
        <Notice message={error} />
      </section>
      {encoding ? (
        <>
          <section className={css.results}>
            {fn && <Result label="Calldata" value={output?.calldata} />}
            <Result label="abi.encode" value={output?.encoded} />
            <Result
              label="abi.encodePacked"
              value={output?.packed}
              display={output && !output.packed ? t('此类型组合暂不支持 Packed 编码') : undefined}
            />
          </section>
          <p>
            {t(
              'Packed 不保留完整的类型和长度信息，多个动态值可能产生相同结果。这里只解码标准 ABI 数据。',
            )}
          </p>
        </>
      ) : (
        <section className={css.results}>
          <Result label={t('解码结果')} value={decoded} />
        </section>
      )}
    </>
  )
}

function Editor({ mode }: { mode: Mode }) {
  const t = useText()

  const [source, setSource] = useState(defaults[mode])
  const [selected, setSelected] = useState('0')
  const [fileError, setFileError] = useState('')
  const version = useRef(0)
  function update(text: string) {
    version.current++
    setSource(text)
    setFileError('')
    setSelected('0')
  }
  async function read(file: File) {
    update('')
    const id = version.current
    if (file.size > maxSize) {
      setFileError('文件不能超过 256 KiB。')
      return
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (id === version.current) update(text)
    } catch {
      if (id === version.current) setFileError('无法读取文件，请选择 UTF-8 编码的 JSON 文件。')
    }
  }
  const { items, error } = useMemo(() => {
    if (!source.trim() && mode !== 'params') return {}
    try {
      return { items: definitions(mode, source) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [mode, source])
  const def = items?.[Number(selected)]
  return (
    <>
      <section className={css.definition}>
        {mode === 'json' && (
          <label>
            {t('从文件导入')}
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void read(f)
              }}
            />
          </label>
        )}
        <label>
          {t(labels[mode])}
          <textarea
            rows={mode === 'json' ? 5 : 2}
            placeholder={
              mode === 'json'
                ? t('粘贴 ABI 数组、单个函数或事件、包含 abi 的 JSON 对象')
                : defaults[mode]
            }
            spellCheck={false}
            autoComplete="off"
            value={source}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        {items && mode === 'json' && (
          <Select
            name={t('函数或事件')}
            options={items.map((item, i) => [String(i), item.kind + ' ' + item.signature])}
            value={selected}
            onChange={setSelected}
          />
        )}
        <Notice message={fileError || error} />
        {def && def.kind !== 'params' && (
          <div>
            <Result label={t('标准签名')} value={def.signature} />
            {def.anonymous ? (
              <p>{t('匿名事件没有签名主题。')}</p>
            ) : (
              <Result label={def.kind === 'event' ? 'Topic 0' : 'Selector'} value={def.selector} />
            )}
          </div>
        )}
      </section>
      {(mode === 'function' || mode === 'params' || def?.kind === 'function') && (
        <Values
          key={selected}
          def={def}
          initial={
            mode === 'function' && source === signature
              ? sample
              : mode === 'params' && source === defaults.params
                ? '["42", "Tools"]'
                : ''
          }
        />
      )}
    </>
  )
}
export default function Abi() {
  const t = useText()

  const [mode, setMode] = useState<Mode>('function')
  return (
    <>
      <Header
        title={t('ABI 编解码')}
        subtitle={t('生成或解析合约调用数据，计算函数选择器和事件主题。')}
      >
        <p>
          {t(
            '函数调用包含前 4 字节选择器。要单独处理参数或返回值，选择「ABI 参数」并填写类型列表。解码时会重新编码核对原始字节。',
          )}
        </p>
        <p>
          {t(
            '例如 (address,uint256)[] 表示元组数组。Packed 模式不支持元组、嵌套数组及 string、bytes 数组。事件主题只计算非匿名事件的签名哈希。',
          )}
        </p>
        <p>{t('切换编码和解码时会带入有效结果。所有操作均在浏览器完成，不发送交易。')}</p>
      </Header>
      <Workbench>
        <Modes
          options={[
            ['function', '函数调用'],
            ['params', 'ABI 参数'],
            ['event', '事件主题'],
            ['json', '导入 ABI'],
          ]}
          value={mode}
          onChange={setMode}
        />
        <Editor key={mode} mode={mode} />
      </Workbench>
    </>
  )
}

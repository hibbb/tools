import { countText, useText } from '../../ui/language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Header } from '../../ui/Controls'
import { css, Modes, Notice, Result, Workbench } from '../../ui/Workbench'
import { algorithms, digest, toBytes, type InputMode } from './digest'

type FileResult = { file: File; progress?: number; values?: string[]; failed?: boolean }
function useFileHash(file?: File) {
  const [state, set] = useState<FileResult>()
  useEffect(() => {
    if (!file) {
      set(undefined)
      return
    }
    let worker: Worker
    const failed = () => set({ file, failed: true })
    try {
      worker = new Worker(new URL('./file.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e) => set({ file, ...e.data })
      worker.onerror = failed
      worker.onmessageerror = failed
      worker.postMessage(file)
    } catch {
      failed()
    }
    return () => worker?.terminate()
  }, [file])
  return state?.file === file ? state : undefined
}
export default function Hash() {
  const t = useText()

  const [mode, setMode] = useState<InputMode>('utf8')
  const [input, setInput] = useState('')
  const [file, setFile] = useState<File>()
  const [expected, setExpected] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const state = useFileHash(file)
  const { values, error, size } = useMemo(() => {
    if (mode === 'file')
      return {
        values: state?.values,
        size: file?.size,
        error: state?.failed ? '文件读取或计算失败，请重新选择。' : undefined,
      }
    try {
      const bytes = toBytes(mode, input)
      return { values: digest(bytes), size: bytes.length }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [mode, input, state, file])
  const check = expected.trim().replace(/^0x/i, '').toLowerCase()
  const match = values?.indexOf('0x' + check) ?? -1
  return (
    <>
      <Header title={t('哈希计算')} subtitle={t('对同一份数据计算四种哈希，或核对文件摘要。')}>
        <p>
          {t(
            'Ethereum 常用 Keccak-256。它和 NIST SHA3-256 的填充规则不同，得到的摘要也不同。文本按 UTF-8 编码，保留空格及换行。',
          )}
        </p>
        <p>{t('空输入会计算空字节串的哈希。文件在本地分块读取，不会上传。')}</p>
      </Header>
      <Workbench>
        <Modes
          value={mode}
          options={[
            ['utf8', 'UTF-8'],
            ['hex', 'Hex'],
            ['bytes', 'Bytes'],
            ['file', '文件'],
          ]}
          onChange={(m) => {
            if (m !== mode) {
              setInput('')
              setFile(undefined)
              setMode(m)
            }
          }}
        />
        <section>
          <div className="row">
            <h2>{mode === 'file' ? t('选择文件') : t('输入数据')}</h2>
            <span className={css.chip}>
              {size === undefined
                ? '—'
                : countText(t, size, '字节', 'byte', 'bytes', size.toLocaleString())}
            </span>
          </div>
          {mode === 'file' ? (
            <>
              <input
                aria-label={t('选择文件')}
                type="file"
                ref={fileInput}
                onChange={(e) => setFile(e.target.files?.[0])}
              />
              {file && (
                <div className="row">
                  <p>
                    {t('计算进度 ·')}{' '}
                    {values ? t('已完成') : error ? t('计算中断') : (state?.progress ?? 0) + '%'}
                  </p>
                  <button
                    className="quiet"
                    onClick={() => {
                      if (fileInput.current) fileInput.current.value = ''
                      setFile(undefined)
                    }}
                  >
                    {values || error ? t('移除') : t('取消')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <textarea
              aria-label={t('输入数据')}
              rows={4}
              autoComplete="off"
              spellCheck={false}
              placeholder={
                mode === 'utf8'
                  ? t('输入文本，例如 abc')
                  : mode === 'hex'
                    ? '0x616263'
                    : '97, 98, 99'
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          )}
          <Notice message={error} />
        </section>
        <section className={css.results}>
          {algorithms.map((name, i) => (
            <Result key={name} label={name} value={values?.[i]} />
          ))}
        </section>
        <section className={css.support}>
          <label>
            {t('核对哈希')}
            <input
              value={expected}
              spellCheck={false}
              autoComplete="off"
              placeholder={t('粘贴预期摘要，自动匹配算法')}
              onChange={(e) => setExpected(e.target.value)}
            />
          </label>
          {expected.trim() && values && (
            <p
              role="status"
              className="status-text"
              data-tone={match === -1 ? 'danger' : 'success'}
            >
              {!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(check)
                ? t('请输入 40 或 64 位十六进制摘要。')
                : match === -1
                  ? t('没有匹配的摘要')
                  : t('匹配 ' + algorithms[match])}
            </p>
          )}
        </section>
      </Workbench>
    </>
  )
}

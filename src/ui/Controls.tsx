import { useText } from './language'
import { useLayoutEffect, useRef, useState, useEffect, type ReactNode } from 'react'
import { Check, Copy, BookOpen, X, ChevronDown } from 'lucide-react'

export function Header({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  const t = useText()

  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <header>
      <h1>{title}</h1>
      <button className="quiet" onClick={() => dialog.current?.showModal()}>
        <BookOpen />
        {t('使用说明')}
      </button>
      <p>{subtitle}</p>
      <dialog ref={dialog} aria-label={t('使用说明')}>
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label={t('关闭')} onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {children}
      </dialog>
    </header>
  )
}

export function CopyButton({
  value,
  label,
  compact = false,
}: {
  value: string
  label?: string
  compact?: boolean
}) {
  const t = useText()

  const caption = label ?? t('复制')
  const [message, setMessage] = useState('')
  const revision = useRef(0)
  const [writing, setWriting] = useState(false)
  useLayoutEffect(() => {
    setMessage('')
    return () => {
      revision.current++
    }
  }, [value])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 2200)
    return () => clearTimeout(timer)
  }, [message])
  async function copy() {
    if (writing) return
    setWriting(true)
    const id = revision.current
    setMessage('')
    try {
      await navigator.clipboard.writeText(value)
      if (revision.current === id) setMessage('已复制')
    } catch {
      if (revision.current === id) setMessage('复制失败，请手动选择')
    } finally {
      setWriting(false)
    }
  }
  return (
    <span className="copy">
      <button
        type="button"
        className={compact ? 'icon' : 'quiet'}
        data-tone={message === '已复制' ? 'success' : undefined}
        disabled={writing}
        title={caption}
        aria-label={caption}
        onClick={copy}
      >
        {message === '已复制' ? <Check /> : <Copy />}
        {!compact && (message === '已复制' ? t(message) : caption)}
      </button>
      <span
        role="status"
        data-tone={message === '已复制' ? 'success' : message ? 'danger' : undefined}
      >
        {compact && message && message !== '已复制' ? t('复制失败') : t(message)}
      </span>
    </span>
  )
}

export function Select({
  className,
  name,
  value,
  options,
  onChange,
}: {
  name: string
  value: string
  className?: string
  options: ReadonlyArray<readonly [string, string]>
  onChange: (value: string) => void
}) {
  return (
    <span className="select">
      <select
        className={className}
        aria-label={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown />
    </span>
  )
}

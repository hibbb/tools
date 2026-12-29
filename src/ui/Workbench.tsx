import { useText } from './language'
import type { ReactNode } from 'react'
import { CopyButton } from './Controls'
import css from './Workbench.module.css'

export function Workbench({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={`${css.work} ${className}`}>{children}</div>
}

export function Modes<K extends string>({
  options,
  value,
  onChange,
  label = '功能',
}: {
  options: ReadonlyArray<readonly [K, string]>
  value: K
  onChange: (key: K) => void
  label?: string
}) {
  const t = useText()
  return (
    <div className={css.modes} role="group" aria-label={t(label)}>
      {options.map(([key, text]) => (
        <button key={key} aria-pressed={key === value} onClick={() => onChange(key)}>
          {t(text)}
        </button>
      ))}
    </div>
  )
}

export function Result({
  label,
  value,
  display,
  tone,
}: {
  label: string
  value?: string
  display?: ReactNode
  tone?: 'warning' | 'danger' | 'success'
}) {
  const t = useText()

  return (
    <div className={css.result} data-tone={tone}>
      <span>{label}</span>
      <code>{display ?? value ?? '—'}</code>
      {value !== undefined && <CopyButton compact label={t('复制') + label} value={value} />}
    </div>
  )
}

export function Notice({
  message,
  tone = 'danger',
}: {
  message?: string
  tone?: 'warning' | 'danger'
}) {
  const t = useText()
  return message ? (
    <div role="alert" data-tone={tone}>
      {t(message)}
    </div>
  ) : null
}
export { css }

import type { ReactNode } from 'react'
import { CopyButton } from './Controls'
import css from './Workbench.module.css'

export function Workbench({ children }: { children: ReactNode }) {
  return <div className={css.work}>{children}</div>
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
  return (
    <div className={css.modes} role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} aria-pressed={key === value} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Result({
  label,
  value,
  display,
}: {
  label: string
  value?: string
  display?: ReactNode
}) {
  return (
    <div className={css.result}>
      <span>{label}</span>
      <code>{display ?? value ?? '—'}</code>
      {value !== undefined && <CopyButton compact label={'复制' + label} value={value} />}
    </div>
  )
}

export function Notice({ message }: { message?: string }) {
  return message ? <div role="alert">{message}</div> : null
}
export { css }

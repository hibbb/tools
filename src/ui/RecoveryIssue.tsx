import { useState } from 'react'
import { useText } from './language'

type RecoveryStore = {
  inspect(): { issue?: 'unavailable' | 'damaged' }
  removeDamaged(): void
}
export function RecoveryIssue({ store }: { store: RecoveryStore }) {
  const t = useText()
  const [failed, setFailed] = useState(false)
  const { issue } = store.inspect()
  if (!issue) return null
  if (issue === 'unavailable' || failed)
    return (
      <p role="alert" data-tone="danger">
        {t('无法访问本地交易进度，请检查存储权限并刷新页面。')}
      </p>
    )
  return (
    <div role="alert" data-tone="danger">
      {t('本工具的交易进度损坏。请先核对钱包与链上记录，避免重复发送。')}
      <button
        className="quiet"
        data-tone="danger"
        onClick={() => {
          if (!confirm(t('已核对交易状态，确定仅移除本工具损坏的进度吗？'))) return
          try {
            store.removeDamaged()
            location.reload()
          } catch {
            setFailed(true)
          }
        }}
      >
        {t('移除损坏的进度')}
      </button>
    </div>
  )
}

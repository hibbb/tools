import { useText } from '../ui/language'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, RefreshCw, Wallet as WalletIcon, X } from 'lucide-react'
import { discover, watchWallets } from './discovery'
import type { WalletOption } from './provider'
import css from './WalletPicker.module.css'

function Icon({ wallet }: { wallet: WalletOption }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={css.icon}>
      {wallet.icon && !failed ? (
        <img
          alt=""
          referrerPolicy="no-referrer"
          src={wallet.icon}
          onError={() => setFailed(true)}
        />
      ) : (
        <WalletIcon />
      )}
    </span>
  )
}

export function WalletPicker({
  onSelect,
  disabled = false,
  label = '连接钱包',
}: {
  onSelect: (option: WalletOption) => void
  label?: string
  disabled?: boolean
}) {
  const t = useText()

  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<WalletOption[]>([])
  useEffect(() => {
    if (!open) return
    return watchWallets(setChoices)
  }, [open])
  function show() {
    setChoices([])
    setOpen(true)
    dialog.current?.showModal()
  }
  return (
    <>
      <button className="primary" disabled={disabled} onClick={show} aria-haspopup="dialog">
        <WalletIcon />
        {t(label)}
      </button>
      <dialog
        ref={dialog}
        aria-label={t('选择钱包')}
        onClose={() => setOpen(false)}
        className={css.dialog}
      >
        <div className="row">
          <h2>{t('选择钱包')}</h2>
          <button
            className="icon"
            aria-label={t('关闭钱包选择')}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <div className={css.list}>
          {choices.map((wallet) => (
            <button
              key={wallet.id}
              disabled={disabled}
              className={css.choice}
              onClick={() => {
                if (!dialog.current?.open || disabled) return
                dialog.current.close()
                onSelect(wallet)
              }}
            >
              <Icon wallet={wallet} />
              <span className={css.identity}>
                <bdi>{wallet.name}</bdi>
                <small>{wallet.rdns ?? 'window.ethereum'}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!choices.length && (
            <p role="alert">{t('未检测到浏览器钱包。请启用钱包扩展或使用钱包内置浏览器。')}</p>
          )}
        </div>
        <div className="row">
          <span className={css.note}>{t('名称和图标由扩展提供，请核对钱包弹窗。')}</span>
          <button className="quiet" onClick={discover}>
            <RefreshCw />
            {t('重新检测')}
          </button>
        </div>
      </dialog>
    </>
  )
}

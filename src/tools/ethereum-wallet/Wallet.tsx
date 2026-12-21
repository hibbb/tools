import { useText, useLocale } from '../../ui/language'
import { useState } from 'react'
import {
  ChevronDown,
  Dices,
  Eye,
  EyeOff,
  GitBranch,
  ListTree,
  Minus,
  Plus,
  SlidersHorizontal,
  Trash2,
  WalletMinimal,
  RotateCw,
  ShieldAlert,
} from 'lucide-react'
import { Header, CopyButton, Select } from '../../ui/Controls'
import { defaults, validate, pathFor, type Fields, type Words, type Secret } from './model'
import { useWallet } from './useWallet'
import eth from './ethereum.svg'
import css from './Wallet.module.css'

function Stepper({
  name,
  value,
  max,
  min = 0,
  onChange,
}: {
  name: string
  value: string
  max: number
  min?: number
  onChange: (v: string) => void
}) {
  const t = useText()

  return (
    <div>
      <div className="label">{t(name)}</div>
      <div className={css.stepper}>
        <button
          type="button"
          className="icon"
          aria-label={t('减少' + name)}
          disabled={!/^\d+$/.test(value) || Number(value) <= min || Number(value) > max}
          onClick={() => onChange(String(Number(value) - 1))}
        >
          <Minus />
        </button>
        <input
          type="text"
          inputMode="numeric"
          aria-label={t(name)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="icon"
          aria-label={t('增加' + name)}
          disabled={!/^\d*$/.test(value) || Number(value) >= max}
          onClick={() => onChange(String(Number(value) + 1))}
        >
          <Plus />
        </button>
      </div>
    </div>
  )
}

export default function Wallet({ onSession }: { onSession: (active: boolean) => void }) {
  const t = useText()

  const locale = useLocale()
  const { batch, busy, secret, submit, hide, clear, error } = useWallet(onSession)
  const [words, setWords] = useState<Words>(12)
  const [fields, setFields] = useState(defaults)
  const [advanced, setAdvanced] = useState(false)
  const [selected, setSelected] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const validation = validate(fields)
  const params = validation.params
  const dirty =
    batch &&
    (!params ||
      batch.words !== words ||
      pathFor(batch.params) !== pathFor(params) ||
      batch.params.count !== params.count)
  const accounts = !busy && !dirty ? batch?.accounts : undefined
  const current = accounts?.[selected] ?? accounts?.[0]
  const canDerive = batch && batch.words === words && dirty
  function change(key: keyof Fields, value: string) {
    hide()
    setFields({ ...fields, [key]: value })
  }
  function generate() {
    if (!params) return
    if (batch && !canDerive && !confirm(t('重新生成会丢失当前助记词及所有派生账户，确定继续吗？')))
      return
    if (canDerive) submit({ type: 'derive', params })
    else submit({ type: 'generate', words, params })
    setSelected(0)
  }
  function reveal(field: Secret, name: string) {
    if (!current) return null
    const active = secret?.field === field
    return (
      <div className={css.reveal}>
        <button
          className="quiet"
          data-tone={active ? undefined : 'warning'}
          onClick={() =>
            active ? hide() : submit({ type: 'reveal', field, index: current.index })
          }
        >
          {active ? <EyeOff /> : <Eye />}
          {active ? t('隐藏') : t('查看')}
          {t(name)}
        </button>
        {active && (
          <>
            <div className={css.notice}>{t('30 秒后隐藏。剪贴板可能保留或同步副本。')}</div>
            {field === 'mnemonic' ? (
              <ol className={css.words}>
                {secret.value.split(' ').map((word, i) => (
                  <li key={i}>{word}</li>
                ))}
              </ol>
            ) : (
              <code>{secret.value}</code>
            )}
            <CopyButton value={secret.value} label={t('复制' + name)} />
          </>
        )}
      </div>
    )
  }
  return (
    <>
      <Header
        title={t('Ethereum 测试钱包')}
        subtitle={t('在本地生成以太坊钱包，仅供开发与测试使用。')}
      >
        <p>
          {t(
            '选择 12 或 24 个英文单词和生成数量，点击生成。多个账户共用一组助记词。默认使用空附加口令。',
          )}
        </p>
        <p>
          {t(
            '点击「调整路径」可修改账户号和分支。修改起始索引或数量后，点击「重新派生」沿用同一助记词。调整词数或重新生成会替换整组密钥。',
          )}
        </p>
        <p>
          {t(
            '选择账户后，在生成过程里查看助记词、公钥和私钥。离开页面或清空后无法恢复。任何获得助记词的人都能控制全部派生账户，请勿转入真实资产。',
          )}
        </p>
      </Header>
      <section className={css.hero} aria-label={t('生成配置')}>
        <img src={eth} alt="" />
        <fieldset disabled={busy}>
          <div className={css.controls}>
            <div>
              <div className="label">{t('助记词长度')}</div>
              <div className={css.segment}>
                {([12, 24] as const).map((n) => (
                  <button
                    key={n}
                    aria-pressed={words === n}
                    onClick={() => {
                      hide()
                      setWords(n)
                    }}
                  >
                    {n} {t('词')}
                  </button>
                ))}
              </div>
            </div>
            <Stepper
              name={t('起始索引')}
              value={fields.start}
              max={2147483647}
              onChange={(v) => change('start', v)}
            />
            <Stepper
              name={t('生成数量')}
              value={fields.count}
              min={1}
              max={20}
              onChange={(v) => change('count', v)}
            />
          </div>
          <div className={css.path}>
            <GitBranch />
            {t('派生路径')} <code>{params ? pathFor(params) : '—'}</code>
            <button
              className="quiet"
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
            >
              <SlidersHorizontal />
              {advanced ? t('收起设置') : t('调整路径')}
            </button>
          </div>
          {advanced && (
            <div className={css.advanced}>
              <Stepper
                name={t('账户号')}
                value={fields.account}
                max={2147483647}
                onChange={(v) => change('account', v)}
              />
              <div>
                <div className="label">{t('分支')}</div>
                <Select
                  name={t('分支')}
                  value={fields.change}
                  onChange={(v) => change('change', v)}
                  options={[
                    ['0', t('0 · 外部地址')],
                    ['1', t('1 · 内部地址')],
                  ]}
                />
              </div>
              <button
                className="quiet"
                onClick={() => {
                  hide()
                  setFields(defaults)
                }}
              >
                {t('恢复默认')}
              </button>
            </div>
          )}
          {(validation.error || error) && <div role="alert">{t(validation.error || error)}</div>}
          <div className={css.buttons}>
            <button
              className="primary"
              data-tone={batch && !canDerive ? 'warning' : undefined}
              disabled={!params}
              onClick={generate}
            >
              {canDerive ? <RotateCw /> : <Dices />}
              {busy
                ? t('计算中…')
                : canDerive
                  ? t('重新派生')
                  : batch
                    ? t('重新生成')
                    : t('生成测试钱包')}
            </button>
            {batch && (
              <button
                className="quiet"
                data-tone="danger"
                onClick={() => {
                  if (confirm(t('清空后无法恢复当前钱包，确定清空吗？'))) {
                    clear()
                    setExpanded(false)
                  }
                }}
              >
                <Trash2 />
                {t('清空')}
              </button>
            )}
          </div>
        </fieldset>
      </section>
      <section className={css.results}>
        <div className="row">
          <h2>
            {t('派生账户')} <span className={css.badge}>{accounts?.length ?? 0}</span>
          </h2>
          {accounts && (
            <CopyButton
              label={t('复制全部地址')}
              value={accounts.map((a) => a.address).join('\n')}
            />
          )}
        </div>
        <div className={css.list}>
          {!accounts ? (
            <div className={css.empty} role="status">
              <WalletMinimal />
              <strong>{busy ? t('正在计算…') : dirty ? t('配置已修改') : t('暂无账户')}</strong>
              <span>
                {busy
                  ? t('请稍候')
                  : dirty
                    ? canDerive
                      ? t('重新派生以更新账户')
                      : t('更换词数需要重新生成钱包')
                    : t('点击「生成测试钱包」后，账户将显示在这里')}
              </span>
            </div>
          ) : (
            accounts.map((a, i) => (
              <div key={a.path} className={css.account} data-selected={a === current}>
                <button
                  aria-pressed={a === current}
                  onClick={() => {
                    hide()
                    setSelected(i)
                    setExpanded(true)
                  }}
                >
                  <span>#{a.index}</span>
                  <code>{a.address}</code>
                </button>
                <CopyButton value={a.address} label={t('复制地址')} compact />
              </div>
            ))
          )}
        </div>
        {batch && (
          <p className={css.warning}>
            <ShieldAlert />
            {t('离开此页将清空钱包。请勿转入真实资产或分享密钥。')}
          </p>
        )}
      </section>
      <section className={css.process}>
        <button
          className={css.toggle}
          aria-expanded={expanded}
          onClick={() => {
            hide()
            setExpanded(!expanded)
          }}
        >
          <ListTree />
          {t('生成过程与密钥')} {current && <span>#{current.index}</span>}
          <ChevronDown />
        </button>
        {expanded && (
          <ol className={css.steps}>
            <li>
              <strong>{t('随机熵')}</strong>
              <p>
                Web Crypto · {words === 12 ? 128 : 256} {locale === 'en' ? 'bits' : 'bit'}
              </p>
              {reveal('entropy', '随机熵')}
            </li>
            <li>
              <strong>{t('助记词')}</strong>
              <p>
                BIP-39 · {words === 12 ? 4 : 8}
                {locale === 'zh-CN' && ' '}
                {t('位校验 ·')} {words} {t('个英文单词')}
              </p>
              {reveal('mnemonic', '助记词')}
            </li>
            <li>
              <strong>{t('种子')}</strong>
              <p>{t('PBKDF2-HMAC-SHA512 · 2048 次迭代 · 64 字节')}</p>
            </li>
            <li>
              <strong>{t('派生路径')}</strong>
              <p>
                BIP-32 / BIP-44 · <code>{current?.path ?? (params ? pathFor(params) : '—')}</code>
              </p>
            </li>
            <li>
              <strong>{t('私钥与公钥')}</strong>
              <p>{t('secp256k1 · 32 字节私钥 · 65 字节未压缩公钥')}</p>
              {reveal('privateKey', '私钥')}
              {current && (
                <>
                  <code>{current.publicKey}</code>
                  <CopyButton label={t('复制公钥')} value={current.publicKey} />
                </>
              )}
            </li>
            <li>
              <strong>{t('Ethereum 地址')}</strong>
              <p>{t('Keccak-256 末 20 字节 · EIP-55 大小写校验')}</p>
              {current && <code>{current.address}</code>}
            </li>
          </ol>
        )}
      </section>
    </>
  )
}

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
import { Modes } from '../../ui/Workbench'
import {
  types,
  purposes,
  bitcoinPath,
  type Network,
  defaults,
  validate,
  pathFor,
  type Fields,
  type Words,
  type Secret,
} from './model'
import { useWallet } from './useWallet'
import bitcoin from './bitcoin.svg'
import eth from './ethereum.svg'
import css from './Wallet.module.css'

const processText = {
  44: 'P2PKH · HASH160 → Base58Check',
  49: 'P2SH-P2WPKH · HASH160 → Redeem script → HASH160 → Base58Check',
  84: 'P2WPKH · HASH160 → Witness v0 → Bech32',
  86: 'P2TR · x-only → TapTweak → Witness v1 → Bech32m',
}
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
  const [network, setNetwork] = useState<Network>()
  const btc = !!network
  const { batch, busy, secret, submit, hide, clear, error } = useWallet(onSession, network)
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
      batch.params.account !== params.account ||
      batch.params.change !== params.change ||
      batch.params.start !== params.start ||
      batch.params.count !== params.count)
  const accounts = !busy && !dirty ? batch?.accounts : undefined
  const current = accounts?.[selected] ?? accounts?.[0]
  const purpose = current?.btc?.purpose ?? 84
  const visible = accounts?.filter((a) => !network || a.btc?.purpose === purpose)
  const path = params ? (network ? bitcoinPath(params, network, purpose) : pathFor(params)) : '—'
  function switchTo(next?: Network) {
    if (next === network) return
    hide()
    if ((batch || busy) && !confirm(t('切换将清空当前钱包，确定继续吗？'))) return
    clear()
    setExpanded(false)
    setSelected(0)
    setFields(defaults)
    setNetwork(next)
  }
  const canDerive = batch && batch.words === words && dirty
  function clearWallet() {
    if (batch && !confirm(t('清空后无法恢复当前钱包，确定清空吗？'))) return
    clear()
    setExpanded(false)
  }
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
    setSelected(btc ? purposes.indexOf(84) : 0)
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
            active
              ? hide()
              : submit({ type: 'reveal', field, index: current.index, target: current })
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
        title={t('测试钱包')}
        subtitle={
          btc
            ? t('离线派生四种 Bitcoin 单签地址，仅供测试。')
            : t('在本地生成以太坊钱包，仅供开发与测试使用。')
        }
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
        {btc && (
          <p>
            {t(
              '每组按四条路径派生不同密钥。请记录路径，钱包可能跳过未使用的地址区间。Testnet 地址格式也用于 Signet。',
            )}
          </p>
        )}
      </Header>
      <div className={css.switches}>
        <Modes
          label={t('币种')}
          options={
            [
              ['eth', 'Ethereum'],
              ['btc', 'Bitcoin'],
            ] as const
          }
          value={btc ? 'btc' : 'eth'}
          onChange={(v) => switchTo(v === 'eth' ? undefined : (network ?? 'Mainnet'))}
        />
        {network && (
          <Modes
            label={t('网络')}
            options={
              [
                ['Mainnet', 'Mainnet'],
                ['Testnet', 'Testnet'],
              ] as const
            }
            value={network}
            onChange={switchTo}
          />
        )}
      </div>
      {network && (
        <p className={css.warning} data-tone="danger">
          <ShieldAlert />
          {network} ·{' '}
          {network === 'Mainnet'
            ? t('仅供测试。主网地址可以接收真实 BTC，请勿转入资金。')
            : t('仅使用测试币。切换网络将清空钱包。')}
        </p>
      )}
      <section className={css.hero} aria-label={t('生成配置')}>
        <img src={btc ? bitcoin : eth} alt="" />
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
              name={btc ? t('地址组数') : t('生成数量')}
              value={fields.count}
              min={1}
              max={20}
              onChange={(v) => change('count', v)}
            />
          </div>
          <div className={css.path}>
            <GitBranch />
            {t(btc ? '派生路径' : '起始路径')} <code>{btc ? (current?.path ?? path) : path}</code>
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
              <button className="quiet" data-tone="danger" onClick={clearWallet}>
                <Trash2 />
                {t('清空')}
              </button>
            )}
          </div>
        </fieldset>
        {busy && (
          <button className="quiet" onClick={clearWallet}>
            {t('取消计算')}
          </button>
        )}
      </section>
      <section className={css.results}>
        <div className="row">
          <h2>
            {btc ? network + ' · ' + t('地址组') : t('派生账户')}{' '}
            <span className={css.badge}>{visible?.length ?? 0}</span>
          </h2>
          {visible && (
            <CopyButton
              label={btc ? t('复制') + types[purpose] + ' × ' + visible.length : t('复制全部地址')}
              value={visible.map((a) => a.address).join('\n')}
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
              <div
                key={a.path}
                className={css.account}
                data-btc={!!a.btc}
                data-selected={a === current}
              >
                <button
                  aria-pressed={a === current}
                  onClick={() => {
                    hide()
                    setSelected(i)
                    setExpanded(true)
                  }}
                >
                  <span>#{a.index}</span>
                  {a.btc && (
                    <strong>
                      {types[a.btc.purpose]} · BIP-{a.btc.purpose}
                      <small>{a.path}</small>
                    </strong>
                  )}
                  <code>{a.address}</code>
                </button>
                <CopyButton
                  value={a.address}
                  label={a.btc ? t('复制') + types[a.btc.purpose] + ' #' + a.index : t('复制地址')}
                  compact
                />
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
          {t('生成过程与密钥')}{' '}
          {current && (
            <span>
              #{current.index}
              {current.btc && ' · ' + types[current.btc.purpose]}
            </span>
          )}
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
              {btc && <p>{t('将熵与 SHA-256 校验位拼接，每 11 位对应一个英文单词。')}</p>}
              {reveal('mnemonic', '助记词')}
            </li>
            <li>
              <strong>{t('种子')}</strong>
              {btc && <p>{t('空附加口令。种子用于生成 BIP-32 主密钥，不显示种子或主私钥。')}</p>}
              <p>{t('PBKDF2-HMAC-SHA512 · 2048 次迭代 · 64 字节')}</p>
            </li>
            <li>
              <strong>{t('派生路径')}</strong>
              <p>
                BIP-32 / BIP-{btc ? purpose : 44} · <code>{current?.path ?? path}</code>
              </p>
            </li>
            <li>
              <strong>{t('私钥与公钥')}</strong>
              <p>
                {btc
                  ? t('secp256k1 · 32 字节私钥 · 33 字节压缩公钥')
                  : t('secp256k1 · 32 字节私钥 · 65 字节未压缩公钥')}
              </p>
              {btc && <p>{t('WIF 不包含路径或脚本类型。Taproot 显示未调整的内部私钥。')}</p>}
              {reveal('privateKey', btc ? '私钥 Hex' : '私钥')}
              {btc && reveal('wif', 'WIF')}
              {current && (
                <>
                  <code>{current.publicKey}</code>
                  <CopyButton label={t('复制公钥')} value={current.publicKey} />
                </>
              )}
            </li>
            <li>
              {btc ? (
                <>
                  <strong>
                    {network} · {types[purpose]}
                  </strong>
                  <p>{processText[purpose]}</p>
                  <p>
                    {purpose === 86
                      ? t('内部公钥经无脚本树的 TapTweak 调整，输出公钥作为 32 字节见证程序。')
                      : 'HASH160 = RIPEMD-160(SHA-256(data))'}
                  </p>
                  {current?.btc && (
                    <>
                      {purpose === 86 && (
                        <>
                          <p>{t('内部公钥')}</p>
                          <code>{current.publicKey.slice(2)}</code>
                        </>
                      )}
                      {current.btc.redeem && (
                        <>
                          <p>Redeem script · 0014 + HASH160</p>
                          <code>{current.btc.redeem}</code>
                        </>
                      )}
                      <p>{purpose === 86 ? t('输出公钥') : 'HASH160'}</p>
                      <code>{current.btc.program}</code>
                      <p>scriptPubKey</p>
                      <code>{current.btc.script}</code>
                      <p>Bitcoin · {network}</p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <strong>{t('Ethereum 地址')}</strong>
                  <p>{t('Keccak-256 末 20 字节 · EIP-55 大小写校验')}</p>
                </>
              )}
              {current && <code>{current.address}</code>}
            </li>
          </ol>
        )}
      </section>
    </>
  )
}

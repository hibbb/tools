import styles from './Ens.module.css'
import { useText } from '../../ui/language'
import { useEffect, useRef, useState } from 'react'
import { Header } from '../../ui/Controls'
import { css, Workbench, Notice, Result, Modes } from '../../ui/Workbench'
import { attempt } from '../../chain/inputs'
import { Mainnet } from '../../chain/Mainnet'
import { QueryError } from '../../chain/read'
import { target, resolve } from './resolve'
import { resolvio } from './resolvio'
import type { Profile } from './records'

function Details({ profile, remote = false }: { profile: Profile; remote?: boolean }) {
  const t = useText()

  return (
    <>
      <section className={css.results}>
        {profile.reverse && (
          <>
            <Result
              label={remote ? t('主名称 · 资料匹配') : t('主名称 · 已复核')}
              value={profile.name}
            />
            <Result label="Namehash" value={profile.hash} />
          </>
        )}
        <Result
          label={t('ETH 地址')}
          value={profile.address}
          display={profile.address ? undefined : t('未返回 ETH 记录')}
        />
        {profile.resolver && <Result label={t('解析器')} value={profile.resolver} />}
        {profile.content && (
          <Result label={remote ? 'Contenthash' : 'Contenthash · Hex'} value={profile.content} />
        )}
      </section>
      {profile.addresses.length > 0 && (
        <section>
          <h2>{t('其他链地址')}</h2>
          <div>
            {profile.addresses.map((row) =>
              row.unverified ? (
                <Result
                  key={row.label}
                  tone="danger"
                  label={row.label + ' ' + t('未验证，勿用于收款')}
                  display={row.value}
                />
              ) : (
                <Result key={row.label} {...row} />
              ),
            )}
          </div>
        </section>
      )}
      {profile.texts.length > 0 && (
        <section>
          <h2>{t('文本记录')}</h2>
          <div>
            {profile.texts.map((row) => (
              <Result key={row.label} {...row} />
            ))}
          </div>
        </section>
      )}
      {profile.failed > 0 ? (
        <Notice message={`${profile.failed} 项附加记录读取失败或格式无效，已保留其他结果。`} />
      ) : (
        <p>{t('仅展示本次查到的常用记录。头像和链接不会自动加载。')}</p>
      )}
    </>
  )
}

function Remote({
  input,
  disabled,
  action,
  children,
}: {
  children: React.ReactNode
  input: string
  disabled: boolean
  action: string
}) {
  const t = useText()

  const [profile, setProfile] = useState<Profile>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function cancel() {
    active.current?.abort()
    active.current = null
    setBusy(false)
  }
  async function query() {
    if (disabled || active.current) return
    const controller = new AbortController()
    active.current = controller
    setError(undefined)
    setProfile(undefined)
    setBusy(true)
    try {
      const result = await resolvio(input, controller.signal)
      if (!controller.signal.aborted) setProfile(result)
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof QueryError ? e.message : 'Resolvio 返回的数据无效或服务不可用，请稍后重试。',
        )
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  return (
    <>
      <div className={styles.action}>
        {busy ? (
          <button className="quiet" onClick={cancel}>
            {t('查询中 · 取消')}
          </button>
        ) : (
          <button className="primary" disabled={disabled} onClick={() => void query()}>
            {t(action)}
          </button>
        )}
      </div>
      {children}
      <section className={styles.policy}>
        <div className="row">
          <h2>Resolvio</h2>
          <span className={css.chip}>{t('公共 API · 无需钱包')}</span>
        </div>
        <p>
          {t(
            '点击查询会把名称或地址发送至 api.resolvio.xyz。结果可能来自缓存，未通过你的钱包节点独立核验。',
          )}
        </p>
        <Notice message={error} />
      </section>
      {profile && <Details profile={profile} remote />}
    </>
  )
}

export default function Ens() {
  const t = useText()

  const [input, setInput] = useState('')
  const [source, setSource] = useState<'resolvio' | 'wallet'>('resolvio')
  const { value, error } = input.trim() ? attempt(() => target(input)) : {}
  const action = value?.address ? '反查主名称' : '解析地址'
  const summary = (
    <>
      <Notice message={error} />
      {value && (
        <section className={css.results}>
          {value.name && (
            <>
              <Result label={t('规范化名称')} value={value.name} />
              <Result label="Namehash" value={value.hash} />
            </>
          )}
          {value.address && <Result label={t('校验和地址')} value={value.address} />}
        </section>
      )}
    </>
  )
  return (
    <>
      <Header
        title={t('ENS 查询')}
        subtitle={t('一次查询 ETH 地址、多链地址、内容哈希和常用文本记录。')}
      >
        <p>
          {t(
            '名称按 ENSIP-15 在本地规范化。默认使用 Resolvio，无需钱包。反查时核对第三方资料中的 ETH 地址。',
          )}
        </p>
        <p>
          {t(
            '切换到钱包节点后，在 Ethereum 主网同一区块核对正反向记录，不访问外部 CCIP Read 网关。非 EVM 地址和内容哈希以原始 Hex 显示。查询失败不会自动切换来源。',
          )}
        </p>
        <p>
          {t(
            '查询范围为 ETH、Base、Arbitrum、Optimism、Polygon、Celo、Bitcoin、Solana 及 12 个常用文本键，不包含任意自定义键。记录由名称持有人设置，请核对完整地址。',
          )}
        </p>
      </Header>
      <Workbench className={source === 'resolvio' ? styles.lookup : undefined}>
        <Modes
          label={t('查询来源')}
          options={[
            ['resolvio', 'Resolvio'],
            ['wallet', '钱包节点'],
          ]}
          value={source}
          onChange={setSource}
        />
        <label className={styles.input}>
          {t('ENS 名称或地址')}
          <input
            placeholder={t('vitalik.eth 或 0x…')}
            spellCheck={false}
            autoComplete="off"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        {source === 'wallet' ? (
          <>
            {summary}
            <Mainnet identity={input} query={resolve(input)} disabled={!value} action={t(action)}>
              {(profile) => <Details profile={profile} />}
            </Mainnet>
          </>
        ) : (
          <Remote key={input} input={input} action={t(action)} disabled={!value}>
            {summary}
          </Remote>
        )}
      </Workbench>
    </>
  )
}

import { onTransactionPage } from '../../app/routes'
import { RecoveryIssue } from '../../ui/RecoveryIssue'
import { useLocale, countText, useText } from '../../ui/language'
import { useEffect, useRef, useState } from 'react'
import { formatEther, getAddress, zeroAddress, type Address, type Hex } from 'viem'
import { Header, CopyButton } from '../../ui/Controls'
import { TransactionHashLink } from '../../ui/TransactionHash'
import { transactionPreviewMinutes } from '../../chain/transactionTiming'
import { css, Modes, Notice, Result, Workbench } from '../../ui/Workbench'
import {
  useWalletConnection,
  WalletError,
  WalletPicker,
  type Provider,
  type WalletOption,
} from '../../wallet'
import {
  canonicalRecords,
  exportRecords,
  contracts,
  identity,
  UpgradeError,
  HistoryConflict,
  PreparedResolverRequired,
  type RecordSelector,
} from './contracts'
import {
  ApprovalRisk,
  type Approvals,
  separateManager,
  type MigrationChoice,
  type ReceiptPlan,
} from './inspect'
import { ensSessions, loadDraft, saveDraft, clearDraft, type Draft } from './session'
import {
  transactionHash,
  validTransactionHash,
  type TransactionSession,
} from '../../chain/transactionSession'
import { inspectName, type NameInfo } from './nameInfo'
import { alchemyEnabled, alchemyProvider, publicProvider } from './publicProvider'
import { addressSummary, AddressChanges, RecordEditor, RecordList } from './RecordEditor'
import { defaultCoin, supportedResolver } from './records'
import { confirm, preview, request, type Review } from './transaction'
import styles from './Upgrade.module.css'

function OperatorWarning({
  approvals,
  onLeave,
  onRetry,
}: {
  approvals: Approvals
  onLeave?: () => void
  onRetry?: () => void
}) {
  const t = useText()

  if (!approvals.operators.length) return null
  return (
    <div className={styles.approvals}>
      <h3>
        {t('V2 全局授权 · Ethereum 主网 · 区块')} {String(approvals.block)}
      </h3>
      <div className={styles.compact}>
        <Result label={t('授权账户')} value={approvals.owner} />
        <Result label="Registry" value={getAddress(approvals.registry)} />
        {approvals.operators.map((operator, i) => (
          <div key={operator}>
            <Result label={'Operator ' + (i + 1)} value={operator} />
            <a
              href={`https://revoke.cash/address/${approvals.owner}?chainId=1&spenderSearch=${operator}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onLeave}
              onAuxClick={onLeave}
            >
              {t('前往 Revoke.cash 核对并撤销此操作员授权 ↗')}
            </a>
          </div>
        ))}
      </div>
      <p className="status-note" data-tone="danger">
        {t(
          '这些操作员可在持有人权限范围内转移名称、更换解析器，影响该账户在此 Registry 持有的所有名称，包括本次迁移的名称。迁移不会撤销授权。',
        )}
      </p>
      <p>
        {t(
          '链接按操作员筛选，可能列出多个合约。请核对上方 Registry 完整地址，逐项撤销，等待上链后返回重新检查。',
        )}
      </p>
      {onRetry && (
        <div>
          <button className="quiet" onClick={onRetry}>
            {t('重新检查授权并预览')}
          </button>
        </div>
      )}
    </div>
  )
}

type Pending = {
  approvals?: Approvals
  session: TransactionSession<ReceiptPlan>
  provider?: Provider
  status: 'waiting' | 'paused' | 'included' | 'failed' | 'success'
  restored?: boolean
  note?: string
}
function message(e: unknown) {
  return e instanceof UpgradeError || e instanceof WalletError
    ? e.message
    : '未能验证链上数据，请检查钱包节点后重试。'
}
function date(seconds: bigint, locale: string) {
  return new Date(Number(seconds) * 1000).toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
function packaging(info: Pick<NameInfo, 'wrapped' | 'fuses'>) {
  return info.wrapped ? (info.fuses & 1 ? '已包装 · 已锁定' : '已包装 · 未锁定') : '未包装'
}

function AddressResult({
  label,
  address,
  empty = '未设置',
}: {
  label: string
  address: Address
  empty?: string
}) {
  const t = useText()
  return address === zeroAddress ? (
    <Result label={label} display={t(empty)} />
  ) : (
    <Result label={label} value={address} />
  )
}

function Details({ review }: { review: Review }) {
  const t = useText()

  const { plan, fee, gas } = review
  const preparing = plan.action === 'prepare'
  return (
    <section>
      <div className={styles.summaryTitle}>
        <h2>
          {preparing ? t('部署解析器') : plan.prepared ? t('迁移名称（第 2 笔）') : t('迁移名称')}
        </h2>
        <span className={css.chip}>{plan.name.name}</span>
      </div>
      <div className={styles.compact}>
        <Result label={t('迁移后所有者')} value={plan.owner} />
        <Result
          tone={plan.destination !== plan.oldDestination ? 'warning' : undefined}
          label={t('迁移后 ETH 地址')}
          display={t(addressSummary(plan.records, 60n))}
          value={plan.destination === zeroAddress ? undefined : plan.destination}
        />
        {plan.records.length > 0 && <AddressChanges plan={plan} />}
        {plan.oldDestination !== plan.destination && (
          <AddressResult
            label={t('原 ETH 地址')}
            address={plan.oldDestination}
            empty={t('未设置或未核实')}
          />
        )}
        <AddressResult
          label={preparing ? t('预计解析器地址') : t('V2 解析器')}
          address={plan.nextResolver}
          empty={t('无')}
        />
        {!plan.approvals.operators.length && (
          <Result
            label={t('V2 全局授权')}
            display={t(`未发现有效授权 · 区块 ${plan.approvals.block}`)}
          />
        )}
        <Result label={t('交易目标')} value={plan.tx.to} />
        {!preparing && <Result label={t('代币接收方')} value={getAddress(contracts.receiver)} />}
        <Result label={t('交易金额')} display="0 ETH" />
        <Result label={t('最高网络费')} display={formatEther(gas * fee) + ' ETH'} />
      </div>
      {separateManager(plan) && (
        <p className="status-note" data-tone="warning">
          {t('原管理者权限将移除。')}
          {plan.destination === plan.manager ? t('ETH 收款地址仍属于原管理者，请核对。') : ''}
        </p>
      )}
      {plan.delegate && (
        <p className="status-text" data-tone="warning">
          {t('已核验 MetaMask EIP-7702 委托。若钱包要求授权新的委托，请取消。')}
        </p>
      )}
      {plan.primary && <p>{t('该名称是收款地址的主名称，迁移后将复核。')}</p>}
      {plan.primary === undefined && <p>{t('正向 ETH 地址已核对，反向主名称暂未核实。')}</p>}
      <p className="status-note" data-tone="warning">
        {preparing
          ? t('本笔仅部署解析器，部署成功后再迁移。')
          : t('迁移不可逆，原 V1 代币进入 Graveyard。')}
        {plan.choice.mode === 'discard' ? t(' 所有原解析记录将被放弃。') : ''}
      </p>
      {!!plan.records.length && (
        <>
          <p>{t('新解析器由当前持有人管理，日后转让名称时权限不会自动转移。')}</p>
          <h3>
            {t('迁移后记录 ·')} {countText(t, plan.records.length, '条', 'record')}
          </h3>
          <RecordList records={plan.records} />
        </>
      )}
    </section>
  )
}

function NameSummary({ info }: { info: NameInfo }) {
  const t = useText()

  const locale = useLocale()
  const v1 = info.status === 'v1'
  const different = v1 && separateManager(info)
  return (
    <>
      <div className={styles.summaryTitle}>
        <h2>
          <bdi>{info.name.name}</bdi>
        </h2>
        <span
          className="status-text"
          data-tone={info.status === 'v2' ? 'success' : v1 ? 'warning' : undefined}
        >
          {v1 ? t('V1 待迁移') : info.status === 'v2' ? t('V2 已注册') : t('无可迁移保留位')}
        </span>
        {v1 && (
          <span className="status-text" data-tone={(info.fuses & 1) !== 0 ? 'warning' : undefined}>
            {t(packaging(info))}
          </span>
        )}
      </div>
      <div className={styles.compact}>
        <AddressResult label={t('所有者')} address={info.owner} />
        {v1 && (
          <Result
            label={t('管理者')}
            value={different ? info.manager : undefined}
            display={
              info.wrapped
                ? t('同所有者（NameWrapper）')
                : info.manager === zeroAddress
                  ? t('未设置')
                  : different
                    ? undefined
                    : t('同所有者')
            }
          />
        )}
        <Result
          label={v1 ? t('V1 到期（本地）') : t('到期（本地）')}
          display={info.expiry ? date(info.expiry, locale) : t('无')}
        />
        {v1 && (
          <Result label={t('迁移后到期（本地）')} display={date(info.reservedExpiry, locale)} />
        )}
        <AddressResult label={t('解析器')} address={info.resolver} />
      </div>
      {different && (
        <p className="status-text" data-tone="warning">
          {t('迁移后原管理者的权限会被移除。')}
        </p>
      )}
      {v1 && (info.fuses & 1) !== 0 && (
        <Notice tone="warning" message="此名称已锁定，请使用 ENS App 迁移。" />
      )}
    </>
  )
}

export default function Upgrade({ onSession }: { onSession: (active: boolean) => void }) {
  const t = useText()

  const [initial] = useState(() => ({ session: ensSessions.read(), draft: loadDraft() }))
  const savedProof =
    initial.session?.phase === 'prepared'
      ? initial.session.hash
      : (initial.session?.payload.prepared ?? initial.draft?.proof)
  const [draft, setDraft] = useState<Draft>(() => ({
    input: initial.session?.payload.name.name ?? initial.draft?.input ?? '',
    proof: savedProof ?? '',
    entries: initial.session?.payload.records ?? initial.draft?.entries ?? [],
    mode: initial.session
      ? initial.session.payload.records.length
        ? 'preserve'
        : 'discard'
      : (initial.draft?.mode ?? 'discard'),
  }))
  const initialDraft = useRef(draft)
  const { input, mode, entries, proof } = draft
  const [needsProof, setNeedsProof] = useState(false)
  const resumeDraft = useRef(!!initial.session || !!initial.draft)
  const [review, setReview] = useState<Review>()
  const [operatorConsent, setOperatorConsent] = useState<Review>()
  const [blocked, setBlocked] = useState<Approvals>()
  const [accepted, setAccepted] = useState(false)
  const [removeManager, setRemoveManager] = useState(false)
  const needsConsent = review?.plan.action === 'migrate' && separateManager(review.plan)
  const [info, setInfo] = useState<NameInfo>()
  const [allowPartial, setAllowPartial] = useState(false)
  const [extraSelectors, setExtraSelectors] = useState<RecordSelector[]>([])
  const ready =
    accepted &&
    (!review?.plan.approvals.operators.length || operatorConsent === review) &&
    (!needsConsent || removeManager)
  const [error, setError] = useState('')
  const [previewFeedback, setPreviewFeedback] = useState(false)
  const [busy, setBusy] = useState('')
  const [tracking, setTracking] = useState<Pending | undefined>(() =>
    initial.session
      ? {
          session: initial.session,
          status:
            initial.session.phase === 'prepared' && initial.session.payload.action === 'prepare'
              ? 'success'
              : 'paused',
          restored: true,
          note:
            initial.session.phase === 'prepared'
              ? undefined
              : '已恢复本地交易进度，请连接原钱包后核验。',
        }
      : undefined,
  )
  const [manualHash, setManualHash] = useState('')
  const activeRun = useRef<{ controller: AbortController; signing: boolean } | undefined>(undefined)
  const included = tracking?.status === 'included'
  const locked = tracking?.status === 'waiting' || tracking?.status === 'paused' || included
  const guarded = (locked && !included) || busy === '等待钱包确认'
  const done = tracking?.status === 'success'
  const prepared = done && tracking.session.payload.action === 'prepare'
  function updateDraft(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }))
  }
  function clear(reason = '') {
    setOperatorConsent(undefined)
    setBlocked(undefined)
    setReview(undefined)
    setAccepted(false)
    setRemoveManager(false)
    setError(reason)
    setPreviewFeedback(false)
  }
  const { wallet, connect, disconnect, connecting } = useWalletConnection((reason) => {
    const active = activeRun.current
    active?.controller.abort()
    if (active && !active.signing) {
      activeRun.current = undefined
      setBusy('')
    }
    setTracking((pending) =>
      pending?.status === 'waiting' && pending.session.hash
        ? {
            ...pending,
            status: 'paused',
            provider: undefined,
            note: reason || '请重新连接原钱包。',
          }
        : pending,
    )
    if (info) {
      setInfo(undefined)
      resumeDraft.current = true
    }
    clear(reason)
  })
  const disabled = !!busy || connecting || locked
  useEffect(() => {
    if (done && !prepared) clearDraft()
    else if (draft !== initialDraft.current) saveDraft(draft)
  }, [draft, done, prepared])
  useEffect(
    () => () => {
      activeRun.current?.controller.abort()
      activeRun.current = undefined
    },
    [],
  )
  useEffect(() => {
    onSession(guarded)
    if (!guarded) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [guarded, onSession])
  useEffect(
    () =>
      ensSessions.subscribe(() => {
        const saved = ensSessions.read()
        if (!tracking || tracking.status !== 'paused' || !saved || saved.id !== tracking.session.id)
          return
        if (saved.phase === 'prepared' && saved.payload.action === 'prepare') {
          restorePrepared(saved)
          setTracking({ ...tracking, session: saved, status: 'success', restored: true })
        } else if (saved.hash && saved.hash !== tracking.session.hash) {
          setTracking({ ...tracking, session: saved, note: '已恢复交易哈希，请核验原交易。' })
        }
      }),
    [tracking],
  )
  useEffect(() => {
    if (!review) return
    function expire() {
      if (Date.now() >= review!.expires) clear('预览已过期，请重新检查。')
    }
    const timer = setTimeout(expire, Math.max(0, review.expires - Date.now()))
    document.addEventListener('visibilitychange', expire)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', expire)
    }
  }, [review])
  useEffect(() => {
    if (!tracking || tracking.status !== 'waiting' || !tracking.session.hash || !tracking.provider)
      return
    const pending = tracking,
      hash = tracking.session.hash,
      provider = tracking.provider
    const controller = new AbortController()
    let stopped = false,
      count = 0,
      timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        let approvals: Approvals | undefined
        const status = await confirm(
          provider,
          hash,
          pending.session.payload,
          controller.signal,
          (result) => {
            approvals = result
          },
        )
        if (stopped) return
        if (status === 'pending' && ++count < 24) {
          timer = setTimeout(poll, 5000)
          return
        }
        let saved = pending.session
        if (status === 'success' && saved.payload.action === 'prepare') {
          try {
            saved = ensSessions.update(saved, 'prepared', hash)
          } catch {
            setError('本地保存失败，请复制部署交易哈希和记录清单。')
          }
          restorePrepared(saved)
        } else if (status === 'included') {
          saved = saveHash(saved, hash)
        } else if (status === 'success' || status === 'failed') {
          try {
            ensSessions.remove(saved.id)
          } catch {
            /* receipt has been verified */
          }
        }
        setTracking({
          ...pending,
          approvals,
          session: saved,
          status: status === 'pending' ? 'paused' : status,
          restored: false,
        })
      } catch (e) {
        if (!stopped)
          setTracking({
            ...pending,
            approvals: e instanceof ApprovalRisk ? e.approvals : undefined,
            status: 'paused',
            note: message(e),
          })
      }
    }
    void poll()
    return () => {
      stopped = true
      controller.abort()
      clearTimeout(timer)
    }
  }, [tracking])

  function restorePrepared(saved: TransactionSession<ReceiptPlan>) {
    updateDraft({ proof: saved.hash ?? '', entries: saved.payload.records, mode: 'preserve' })
    resumeDraft.current = true
  }
  function saveHash(saved: TransactionSession<ReceiptPlan>, hash: Hex) {
    try {
      return ensSessions.update(saved, 'pending', hash)
    } catch {
      setError('保存交易哈希失败，请保留交易哈希。')
      return { ...saved, hash, phase: 'pending' as const }
    }
  }

  async function run(
    label: string,
    action: (valid: () => boolean, signal: AbortSignal, markSigning: () => void) => Promise<void>,
    atPreview = false,
  ) {
    if (disabled || activeRun.current) return
    const active = { controller: new AbortController(), signing: false }
    activeRun.current = active
    const valid = () => !active.controller.signal.aborted
    setBusy(label)
    clear()
    setPreviewFeedback(atPreview)
    if (!prepared) setTracking(undefined)
    setManualHash('')
    try {
      await action(valid, active.controller.signal, () => {
        active.signing = true
      })
    } catch (e) {
      if (valid()) {
        if (e instanceof ApprovalRisk) setBlocked(e.approvals)
        if (e instanceof PreparedResolverRequired) setNeedsProof(true)
        setError(message(e))
      }
    } finally {
      if (activeRun.current === active) {
        activeRun.current = undefined
        setBusy('')
      }
    }
  }
  function checkInfo(discover = false, selectors = extraSelectors, keepMode = false) {
    void run(discover ? '正在查找解析记录' : '正在读取名称信息', async (valid, signal) => {
      const provider = wallet?.provider ?? (alchemyEnabled ? alchemyProvider : publicProvider)
      const keys = [...selectors]
      if (prepared) {
        keys.push(...entries)
        for (const coin of tracking.session.payload.coins) keys.push({ kind: 'address', coin })
      }
      const result = await inspectName(provider, input, discover, keys, signal).catch((error) => {
        if (valid() && error instanceof HistoryConflict) setInfo(undefined)
        throw error
      })
      if (valid()) {
        const supports = !!supportedResolver(result.resolver)
        if (prepared && (!supports || result.status !== 'v1')) {
          setInfo(undefined)
          throw new UpgradeError('原名称或解析器已变化，请核对已部署的清单及链上状态。')
        }
        setInfo(result)
        const restoring = (resumeDraft.current || prepared) && entries.length > 0
        const strategy = keepMode || restoring ? mode : 'preserve'
        updateDraft({
          entries: restoring && mode === 'preserve' && supports ? entries : result.records,
          mode: supports ? strategy : 'discard',
        })
        resumeDraft.current = false
        setAllowPartial(false)
        setExtraSelectors(selectors)
      }
    })
  }
  function checkName() {
    if (!wallet || !info) return
    void run(
      '正在检查名称并模拟交易',
      async (valid, signal) => {
        const choice: MigrationChoice = {
          mode,
          info,
          records: mode === 'preserve' ? canonicalRecords(entries) : [],
          allowPartial,
        }
        exportRecords(choice.records)
        const result = await preview(wallet, input, proof, undefined, choice, signal)
        if (valid()) setReview(result)
      },
      true,
    )
  }
  function send() {
    if (!review || !wallet || !ready) return
    void run('正在重新核验', async (valid, signal, markSigning) => {
      const checked = await preview(wallet, input, proof, review, undefined, signal)
      if (!valid() || document.hidden || !onTransactionPage('ens-upgrade'))
        throw new UpgradeError('页面状态已变化，请重新预览。')
      const tx = request(checked, operatorConsent)
      const provider = wallet.provider
      const previous = prepared ? tracking.session : undefined
      let saved: TransactionSession<ReceiptPlan>
      try {
        saved = await ensSessions.begin(checked.plan, previous?.id)
      } catch (e) {
        throw new UpgradeError(e instanceof Error ? e.message : '无法保存本地交易进度。')
      }
      if (
        !valid() ||
        Date.now() >= checked.expires ||
        document.hidden ||
        !onTransactionPage('ens-upgrade')
      ) {
        ensSessions.cancel(saved, previous)
        throw new UpgradeError('页面状态已变化，请重新预览。')
      }
      markSigning()
      setTracking({ session: saved, provider, status: 'waiting' })
      setBusy('等待钱包确认')
      try {
        const hash = transactionHash(
          await provider.request({
            method: 'eth_sendTransaction',
            params: [tx],
          }),
        )
        if (!hash) throw Error()
        saved = saveHash(saved, hash)
        setTracking({
          session: saved,
          provider: valid() ? provider : undefined,
          status: valid() ? 'waiting' : 'paused',
          note: valid() ? undefined : '钱包连接已变化，请重新连接原钱包核验交易。',
        })
      } catch (e) {
        if ((e as { code?: number })?.code === 4001) {
          try {
            ensSessions.cancel(saved, previous)
          } catch {
            /* storage unavailable */
          }
          setTracking(previous ? { session: previous, provider, status: 'success' } : undefined)
          setError('已取消交易，请重新检查后再试。')
        } else setTracking({ session: saved, provider, status: 'paused' })
      }
    })
  }
  async function connectWallet(option: WalletOption) {
    if (activeRun.current || busy || connecting || tracking?.status === 'waiting') return
    clear()
    if (!locked && !prepared) {
      setTracking(undefined)
      setManualHash('')
    }
    try {
      const next = await connect(option)
      if ((locked || prepared) && tracking?.session.payload.owner !== next.account)
        disconnect('请连接该交易的原持有人钱包。')
    } catch (e) {
      setError(message(e))
    }
  }
  function resumeTransaction() {
    if (!tracking || !wallet || wallet.account !== tracking.session.payload.owner) return
    const hash = transactionHash(manualHash.trim() || tracking.session.hash)
    if (!hash) return
    setTracking({
      ...tracking,
      session: tracking.session.hash
        ? { ...tracking.session, hash }
        : saveHash(tracking.session, hash),
      provider: wallet.provider,
      status: 'waiting',
      note: undefined,
    })
  }
  function discardProgress() {
    if (!tracking) return
    const text = prepared
      ? '清除本地进度不会撤销已部署的解析器。确定清除吗？'
      : '请先在钱包或区块浏览器确认交易结果。确定清除本地进度吗？'
    if (!window.confirm(t(text))) return
    try {
      ensSessions.remove(tracking.session.id)
    } catch {
      setError('无法清除本地进度。')
      return
    }
    clearDraft()
    setTracking(undefined)
    setDraft({ input: '', proof: '', entries: [], mode: 'discard' })
    setNeedsProof(false)
    setInfo(undefined)
    clear()
  }
  let normalized = '',
    invalid = ''
  if (input.trim())
    try {
      normalized = identity(input).name
    } catch (e) {
      invalid = message(e)
    }
  return (
    <>
      <Header
        title={t('ENS 升级')}
        subtitle={t('将一个二级 .eth 名称从 ENSv1 升级到 ENSv2，持有人保持不变。')}
      >
        <p>
          {t(
            '支持本人持有的未包装或未锁定二级 .eth。升级不可逆，锁定名称及复杂子名称请使用 ENS App。',
          )}
        </p>
        <p>
          {t('保留解析需先部署解析器、再迁移，共两笔交易。放弃解析只需一笔。预览有效期')}{' '}
          {transactionPreviewMinutes}{' '}
          {t('分钟，应用单笔请求上限为 0.01 ETH，实际费用上限请在钱包核对。')}
        </p>
        <p>{t('如第一笔部署成功后中断，可以用部署交易哈希和同一记录清单恢复，无需重复部署。')}</p>
        <p>
          {t(
            '第三方查询服务可能看到 IP、名称哈希和公开地址。V2 全局授权使用 ENS 官方 Subgraph 发现操作员，并通过主网 RPC 补查近期事件及当前权限。打开 Revoke.cash 链接会向该站点提供账户和操作员地址。',
          )}
        </p>
        <p>
          <a href="https://app.ens.domains/" target="_blank" rel="noopener noreferrer">
            ENS App ↗
          </a>
        </p>
      </Header>
      {!tracking && <RecoveryIssue store={ensSessions} />}
      <Workbench>
        <div className={styles.layout}>
          <section>
            <div className="row">
              <h2>{t('Ethereum 主网')}</h2>
              {wallet ? (
                <button
                  className="quiet"
                  disabled={busy === '等待钱包确认'}
                  onClick={() => disconnect()}
                >
                  {t('断开连接')}
                </button>
              ) : (
                <WalletPicker
                  disabled={!!busy || connecting || tracking?.status === 'waiting'}
                  onSelect={(option) => void connectWallet(option)}
                />
              )}
            </div>
            {wallet && (
              <div className={styles.compact}>
                <Result label={t('钱包账户')} value={wallet.account} />
              </div>
            )}
            <div className={styles.queryRow}>
              <label>
                {t('ENS 名称')}
                <input
                  value={input}
                  disabled={disabled || prepared}
                  placeholder="example.eth"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    resumeDraft.current = false
                    setDraft({ input: e.target.value, mode: 'discard', entries: [], proof: '' })
                    setInfo(undefined)
                    setExtraSelectors([])
                    clear()
                    setTracking(undefined)
                    setNeedsProof(false)
                  }}
                />
              </label>
              <button
                className="primary"
                disabled={disabled || !normalized}
                onClick={() => {
                  setInfo(undefined)
                  if (!resumeDraft.current && !prepared) updateDraft({ entries: [] })
                  checkInfo()
                }}
              >
                {t('检查名称')}
              </button>
            </div>
            {!done && !locked && input && (
              <div className={styles.inline}>
                <p>{t('名称及拟写入记录保存在本机，最后编辑 7 天后不再恢复。')}</p>
                <button
                  className="quiet"
                  disabled={disabled || !!review}
                  onClick={() => {
                    if (!window.confirm(t('确定清空名称及本地草稿吗？'))) return
                    clearDraft()
                    resumeDraft.current = false
                    setDraft({ input: '', entries: [], proof: '', mode: 'discard' })
                    setInfo(undefined)
                    setExtraSelectors([])
                    setNeedsProof(false)
                    clear()
                  }}
                >
                  {t('清空草稿')}
                </button>
              </div>
            )}
            {normalized && normalized !== input && (
              <p>
                {t('规范化名称 ·')} <bdi>{normalized}</bdi>
              </p>
            )}
            <Notice message={invalid} />

            {!previewFeedback && (connecting || busy) && (
              <p role="status">{connecting ? t('正在连接钱包') : t(busy)}…</p>
            )}
            {!previewFeedback && <Notice message={error} />}
          </section>
          {info && (
            <>
              <section>
                <NameSummary info={info} />
                {info.status === 'v1' &&
                  info.resolver !== zeroAddress &&
                  (mode === 'discard' || (info.fuses & 1) !== 0) && (
                    <>
                      <h3>
                        {t('原解析记录 ·')} {countText(t, info.records.length, '条', 'record')}
                        {info.complete ? '' : t('（可能不完整）')}
                      </h3>
                      <RecordList records={info.records} />
                    </>
                  )}
              </section>
              {info.status === 'v1' && !(info.fuses & 1) && (!done || prepared) && !review && (
                <section>
                  <h2>
                    {supportedResolver(info.resolver)
                      ? t('迁移策略')
                      : info.resolver === zeroAddress
                        ? t('直接迁移')
                        : t('放弃原解析')}
                  </h2>
                  {!disabled && !prepared && supportedResolver(info.resolver) && (
                    <Modes
                      label={t('迁移策略')}
                      options={
                        [
                          ['discard', '放弃解析'],
                          ['preserve', '保留解析'],
                        ] as const
                      }
                      value={mode}
                      onChange={(value) => {
                        updateDraft({ mode: value, proof: '' })
                        setAllowPartial(false)
                        setNeedsProof(false)
                        clear()
                      }}
                    />
                  )}
                  {mode === 'discard' ? (
                    <p
                      className={info.resolver !== zeroAddress ? 'status-note' : undefined}
                      data-tone={info.resolver !== zeroAddress ? 'warning' : undefined}
                    >
                      {info.resolver === zeroAddress
                        ? t('未设置直接解析器，迁移只需一笔交易。请确认无父级或链下解析依赖。')
                        : t('迁移只需一笔交易，原解析记录及相关服务可能失效。')}
                      {!supportedResolver(info.resolver) && info.resolver !== zeroAddress
                        ? t(' 当前解析器暂不支持自动复制，如需保留请使用 ENS App。')
                        : ''}
                    </p>
                  ) : !supportedResolver(info.resolver) ? (
                    <Notice
                      tone="warning"
                      message="原解析器暂不支持自动复制，请选择放弃解析或使用 ENS App。"
                    />
                  ) : (
                    <>
                      <div className={styles.inline}>
                        <p role="status">
                          {t('已查到')} {countText(t, info.records.length, '条记录', 'record')}
                          {info.complete ? '' : t(' · 可能不完整')}
                        </p>
                        <button
                          className="quiet"
                          title={
                            prepared
                              ? t('复查原解析，已部署的清单保持不变')
                              : t('重新读取并重置拟写入清单')
                          }
                          disabled={disabled}
                          onClick={() => checkInfo(true, extraSelectors, true)}
                        >
                          {prepared ? t('复查全部原记录') : t('发现全部记录')}
                        </button>
                      </div>
                      <Notice message={info.failed.join('，')} />
                      {!!info.unsupported.length && (
                        <Notice
                          tone="warning"
                          message={'暂不能自动复制：' + info.unsupported.join('，')}
                        />
                      )}

                      <p>
                        {prepared
                          ? t('已部署清单只读。请核对与原解析的差异，再迁移名称。')
                          : t('部署新解析器并迁移，共两笔交易。')}
                      </p>
                      {!info.complete &&
                        entries.some((r) => r.kind === 'address' && r.coin === defaultCoin) && (
                          <Notice
                            tone="warning"
                            message="存在默认 EVM 地址。遗漏或移除其他链的独立地址可能改变收款人。"
                          />
                        )}
                      <RecordEditor
                        records={entries}
                        original={info.records}
                        disabled={disabled || prepared}
                        onLookup={(item) =>
                          checkInfo(info.complete, [...extraSelectors, item], true)
                        }
                        onChange={(value) => {
                          updateDraft({ entries: value })
                          clear()
                        }}
                      />
                      {info.addressFailure ? (
                        <Notice message="地址或清单读取失败，请重新检查后再保留解析。" />
                      ) : (
                        !info.complete && (
                          <label className={css.check}>
                            <input
                              type="checkbox"
                              checked={allowPartial}
                              disabled={disabled}
                              onChange={(e) => {
                                clear()
                                setAllowPartial(e.target.checked)
                              }}
                            />
                            {t('理解当前清单可能不完整，仅保留已确认的记录。')}
                          </label>
                        )
                      )}
                    </>
                  )}
                  {mode === 'preserve' && !prepared && (needsProof || !!proof) && (
                    <label>
                      {t('解析器部署交易哈希')}
                      <input
                        disabled={disabled}
                        value={proof}
                        placeholder="0x…"
                        autoComplete="off"
                        onChange={(e) => {
                          updateDraft({ proof: e.target.value })
                          clear()
                          setTracking(undefined)
                        }}
                      />
                    </label>
                  )}
                  <div className={styles.inline}>
                    {!locked && (
                      <button
                        className="primary"
                        onClick={checkName}
                        disabled={
                          !wallet ||
                          wallet.account !== info.owner ||
                          disabled ||
                          (mode === 'preserve' &&
                            (info.addressFailure ||
                              !supportedResolver(info.resolver) ||
                              !entries.length ||
                              (!info.complete && !allowPartial))) ||
                          (!!proof.trim() && !validTransactionHash(proof.trim()))
                        }
                      >
                        {prepared ? t('预览名称升级') : t('检查并预览')}
                      </button>
                    )}
                    {!wallet && <p>{t('请连接名称所有者的钱包以预览交易。')}</p>}
                    {wallet && wallet.account !== info.owner && (
                      <p>{t('当前钱包不是名称所有者。')}</p>
                    )}
                  </div>
                  {previewFeedback && busy && <p role="status">{t(busy)}…</p>}
                  {previewFeedback && <Notice message={error} />}
                  {blocked && <OperatorWarning approvals={blocked} onRetry={checkName} />}
                </section>
              )}
            </>
          )}
          {review && (
            <>
              <Details review={review} />
              <section>
                {!!review.plan.approvals.operators.length && (
                  <>
                    <OperatorWarning
                      approvals={review.plan.approvals}
                      onLeave={() => clear('撤销上链后，请重新检查并预览。')}
                      onRetry={checkName}
                    />
                    <label className={css.check}>
                      <input
                        type="checkbox"
                        checked={operatorConsent === review}
                        onChange={(e) => setOperatorConsent(e.target.checked ? review : undefined)}
                      />
                      {t('我了解授权仍有效及其风险，仍要继续迁移')}
                    </label>
                  </>
                )}
                {needsConsent && (
                  <label className={css.check}>
                    <input
                      type="checkbox"
                      checked={removeManager}
                      onChange={(e) => setRemoveManager(e.target.checked)}
                    />
                    {t('我确认升级后不保留原管理者的权限，并已核对迁移后的收款及解析设置。')}
                  </label>
                )}
                <label className={css.check}>
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                  />
                  {review.plan.action === 'prepare'
                    ? t('已核对新解析器记录，了解准备交易会单独消耗 Gas。')
                    : review.plan.choice.mode === 'discard'
                      ? t(
                          '已确认放弃全部原解析，核对持有人及接收方，无依赖子名称，了解升级不可逆。',
                        )
                      : t('已核对持有人、新解析器记录和接收方，确认无依赖子名称，了解升级不可逆。')}
                </label>
                <div className={css.bar}>
                  <button
                    className="primary"
                    data-tone={review.plan.action === 'migrate' ? 'danger' : 'warning'}
                    disabled={!ready || disabled}
                    onClick={send}
                  >
                    {review.plan.action === 'prepare' ? t('确认准备解析器') : t('确认升级')}
                  </button>
                  <button className="quiet" onClick={() => clear()}>
                    {t('取消预览')}
                  </button>
                </div>
              </section>
            </>
          )}
          {tracking && (
            <section>
              <h2
                aria-live="polite"
                className={tracking.status === 'paused' ? undefined : 'status-text'}
                data-tone={
                  tracking.status === 'failed'
                    ? 'danger'
                    : done && !prepared
                      ? 'success'
                      : tracking.status === 'paused'
                        ? undefined
                        : 'warning'
                }
              >
                {tracking.status === 'waiting' && tracking.session.hash && (
                  <span className={styles.spinner} aria-hidden="true" />
                )}
                {tracking.status === 'waiting'
                  ? tracking.session.hash
                    ? t('等待链上核验')
                    : t('等待钱包确认')
                  : included
                    ? t('已迁移至 ENSv2')
                    : done
                      ? prepared
                        ? tracking.restored
                          ? t('已恢复解析器部署进度')
                          : t('解析器已准备，名称仍在 V1')
                        : t('迁移已完成 · 主网已最终确认')
                      : tracking.status === 'failed'
                        ? t('交易已回退')
                        : t('交易核验已暂停')}
              </h2>
              <p>
                <bdi>{tracking.session.payload.name.name}</bdi> ·{' '}
                {tracking.session.payload.action === 'prepare' ? t('准备解析器') : t('迁移名称')}
              </p>
              {tracking.status === 'paused' && tracking.session.hash && (
                <p>
                  {t('核验暂停不代表交易失败。请点击交易哈希查看链上状态，确认前请勿重复发送。')}
                </p>
              )}
              {tracking.approvals && <OperatorWarning approvals={tracking.approvals} />}
              {tracking.session.hash && (
                <Result
                  label={t('交易哈希')}
                  value={tracking.session.hash}
                  display={<TransactionHashLink hash={tracking.session.hash} />}
                />
              )}
              {prepared && (
                <>
                  <Result
                    label={tracking.restored ? t('待核验解析器') : t('已部署解析器')}
                    value={tracking.session.payload.nextResolver}
                  />
                  <div className={styles.inline}>
                    <CopyButton
                      value={exportRecords(tracking.session.payload.records)}
                      label={t('复制记录清单')}
                    />
                  </div>
                  <p>{t('已保存部署进度。返回此工具后可重新检查名称并继续迁移。')}</p>
                </>
              )}
              {prepared && (
                <button
                  className="quiet"
                  data-tone="danger"
                  disabled={!!busy}
                  onClick={discardProgress}
                >
                  {t('清除本地恢复进度')}
                </button>
              )}
              {done && !prepared && (
                <>
                  <Result label={t('已核验持有人')} value={tracking.session.payload.owner} />
                  {separateManager(tracking.session.payload) && (
                    <Result label={t('原管理者权限')} display={t('已核验 · 未保留')} />
                  )}
                  {tracking.session.payload.destination !== zeroAddress && (
                    <Result
                      label={t('已核验 ETH 收款地址')}
                      value={tracking.session.payload.destination}
                    />
                  )}
                </>
              )}
              {(tracking.status === 'paused' || included) && (
                <>
                  {included ? (
                    <p className="status-note" data-tone="warning">
                      {t(
                        '迁移结果已核验，主网最终确认状态尚未核实。请稍后点击「重新核验」，无需再次发送交易。',
                      )}
                    </p>
                  ) : (
                    <Notice
                      tone="warning"
                      message={tracking.note || '请核对钱包交易记录，确认前请勿重复发送。'}
                    />
                  )}
                  <label>
                    {tracking.session.hash
                      ? t('新交易哈希（仅在钱包中加速或替换交易后填写）')
                      : t('钱包中的交易哈希')}
                    <input
                      value={manualHash}
                      onChange={(e) => setManualHash(e.target.value)}
                      spellCheck={false}
                      placeholder="0x…"
                    />
                  </label>
                  {!wallet && <p>{t('请先连接原持有人钱包，以便核验已保存交易。')}</p>}
                  <div className={styles.inline}>
                    <button
                      className="primary"
                      disabled={
                        !wallet ||
                        wallet.account !== tracking.session.payload.owner ||
                        !validTransactionHash(manualHash.trim() || tracking.session.hash)
                      }
                      onClick={resumeTransaction}
                    >
                      {t('重新核验')}
                    </button>
                    <button className="quiet" data-tone="danger" onClick={discardProgress}>
                      {t('清除本地进度')}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </Workbench>
    </>
  )
}

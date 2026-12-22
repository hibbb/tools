import { RecoveryIssue } from '../../ui/RecoveryIssue'
import { useText } from '../../ui/language'
import { useEffect, useState } from 'react'
import { ArrowDownUp, Check, ExternalLink, LoaderCircle, RefreshCw, Unplug } from 'lucide-react'
import { formatEther } from 'viem'
import { WalletPicker } from '../../wallet'
import { Header, CopyButton } from '../../ui/Controls'
import { TransactionHash } from '../../ui/TransactionHash'
import { transactionPreviewMinutes } from '../../chain/transactionTiming'
import { wethSessions } from './session'
import { validTransactionHash } from '../../chain/transactionSession'
import { WETH, amountOf, type Direction } from './contract'
import { useWeth } from './useWeth'
import css from './Weth.module.css'

function Token({ name }: { name: string }) {
  return (
    <span className={css.token}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle
          cx="16"
          cy="16"
          r="15"
          stroke="currentColor"
          fill={name === 'ETH' ? 'var(--text)' : 'var(--surface)'}
        />
        <g fill={name === 'ETH' ? 'var(--surface)' : 'var(--text)'}>
          <path d="M16 4 9 16l7 4 7-4Z M9 17.5l7 10 7-10-7 4Z" />
          <path d="M16 4v16l7-4Zm0 17.5v6l7-10Z" fill="var(--control-line)" />
        </g>
      </svg>
      {name}
    </span>
  )
}
function ContractLink() {
  return (
    <a
      className={css.link}
      href={'https://etherscan.io/address/' + WETH + '#code'}
      target="_blank"
      rel="noreferrer"
    >
      <code>{WETH}</code>
      <ExternalLink />
    </a>
  )
}
const statusText = {
  pending: '已提交，等待区块收录。请勿重复提交。',
  paused: '暂未确认结果，请核对主网交易记录，避免重复提交。',
  failed: '交易已回退，仍可能产生网络费。',
  success: '交易已上链，合约事件、账户和金额核对一致。首次收录仍可能发生重组。',
  unknown: '交易回执与预期不符。请先在区块浏览器核实，切勿重复提交。',
}
export default function Weth({ onSession }: { onSession: (active: boolean) => void }) {
  const t = useText()

  const [initial] = useState(() => wethSessions.read())
  const [direction, setDirection] = useState<Direction>(initial?.payload.direction ?? 'wrap')
  const [input, setInput] = useState(initial ? formatEther(initial.payload.amount) : '')
  const [manualHash, setManualHash] = useState('')

  const {
    connection,
    review,
    activity,
    tracking,
    uncertain,
    locked,
    error,
    connect,
    refresh,
    prepare,
    send,
    edit,
    disconnect,
    resume,
    discardProgress,
  } = useWeth(onSession)
  const wrap = direction === 'wrap'
  const [from, to] = wrap ? ['ETH', 'WETH'] : ['WETH', 'ETH']
  const amount = amountOf(input)
  const invalid =
    input && !amount ? '请输入大于 0 的普通十进制数，最多 18 位小数，不带多余前导零。' : ''
  const eth = connection?.eth
  const weth = connection?.weth
  const action = wrap ? '包装' : '解包'
  const label =
    activity ?? (!connection ? '连接钱包' : review ? '确认并在钱包中签名' : '预览' + action)
  useEffect(() => {
    if (tracking?.status === 'success') setInput('')
  }, [tracking?.status])
  useEffect(() => setManualHash(''), [tracking?.session.id])
  function submit() {
    if (locked) return
    if (!connection) return
    if (review) return send()
    if (amount) return prepare(direction, amount)
  }
  function balance(value?: bigint) {
    return value === undefined ||
      uncertain ||
      tracking?.status === 'unknown' ||
      activity === '刷新余额中' ||
      tracking?.status === 'pending' ||
      tracking?.status === 'paused'
      ? '—'
      : formatEther(value)
  }
  return (
    <>
      <Header
        title={t('ETH 包装与解包')}
        subtitle={t('在 Ethereum 主网上，按 1 : 1 将 ETH 与 WETH 相互转换。')}
      >
        <p>
          {t(
            '选择可信的浏览器钱包并切换至 Ethereum 主网。更换钱包前请先断开。连接后，账户、余额和交易请求由钱包及其 RPC 节点处理。断开仅结束本页连接。',
          )}
        </p>
        <p>
          {t(
            '包装调用 deposit() 并附带 ETH，解包调用 withdraw(uint256) 且附带 0 ETH。两种操作都由当前账户接收，无需代币授权。',
          )}
        </p>
        <p>
          {t('预览有效期')} {transactionPreviewMinutes}{' '}
          {t(
            '分钟。预估最高网络费超过 0.01 ETH 时，本工具会停止提交。两种操作都需要 ETH 支付网络费。核对钱包中的网络、账户、合约、金额及费用，若出现授权、其他地址或不符的请求，请拒绝。',
          )}
        </p>
        <p>
          {t(
            '请勿使用测试钱包或输入助记词、私钥。已发出的交易不会因关闭页面而取消。公开交易进度保存在本机，返回后可以重新核验。',
          )}
        </p>
      </Header>
      {!tracking && <RecoveryIssue store={wethSessions} />}
      <div className={css.panel}>
        <div className="row">
          <h2>
            <span className={css.dot} />
            {t('Ethereum 主网')}
          </h2>
          {connection ? (
            <div className={css.actions}>
              <button
                className="icon"
                disabled={locked}
                aria-label={t('刷新余额')}
                title={t('刷新余额')}
                onClick={refresh}
              >
                <RefreshCw />
              </button>
              <button
                className="quiet"
                disabled={!!activity || tracking?.status === 'pending'}
                onClick={disconnect}
              >
                <Unplug />
                {t('断开')}
              </button>
            </div>
          ) : (
            <span className={css.hint}>Chain ID 1</span>
          )}
        </div>
        {connection && (
          <div className={css.address}>
            <div className={css.wallet}>
              <bdi>{connection.name}</bdi>
              <code>{connection.account}</code>
            </div>
            <CopyButton label={t('复制账户')} compact value={connection.account} />
          </div>
        )}
        <fieldset className={css.pair} disabled={locked || !!review}>
          <div className={css.asset}>
            <div className="row">
              <label htmlFor="weth-input">{t('支付')}</label>
              <span>
                {t('余额')} {balance(wrap ? eth : weth)}
                {!wrap && !!weth && (
                  <button
                    className="quiet"
                    onClick={() => {
                      edit()
                      setInput(formatEther(weth))
                    }}
                  >
                    {t('全部')}
                  </button>
                )}
              </span>
            </div>
            <div className={css.amount}>
              <input
                id="weth-input"
                autoComplete="off"
                spellCheck={false}
                inputMode="decimal"
                placeholder="0.0"
                value={input}
                onChange={(e) => {
                  edit()
                  setInput(e.target.value)
                }}
              />
              <Token name={from} />
            </div>
          </div>
          <button
            className={css.flip}
            aria-label={t('切换包装与解包')}
            title={t('切换包装与解包')}
            onClick={() => {
              edit()
              setDirection(wrap ? 'unwrap' : 'wrap')
              setInput('')
            }}
          >
            <ArrowDownUp />
          </button>
          <div className={css.asset}>
            <div className="row">
              <span>{t('收到')}</span>
              <span>
                {t('余额')} {balance(wrap ? weth : eth)}
              </span>
            </div>
            <div className={css.amount}>
              <output>{amount ? formatEther(amount) : '0.0'}</output>
              <Token name={to} />
            </div>
          </div>
        </fieldset>
        <div className={css.info}>
          <span>{t('WETH9 合约')}</span>
          <ContractLink />
          <span>{t('调用方法')}</span>
          <code>{wrap ? 'deposit()' : 'withdraw(uint256)'}</code>
          {review && (
            <>
              <span>{t('收款账户')}</span>
              <code>{review.account}</code>
              <span>{t('转换金额')}</span>
              <code>
                {formatEther(review.amount)} {from} → {formatEther(review.amount)} {to}
              </code>
              <span>{t('附带 ETH')}</span>
              <code>{wrap ? formatEther(review.amount) : '0'} ETH</code>
              <span>{t('预估最高网络费')}</span>
              <code>{formatEther(review.gas * review.fee)} ETH</code>
            </>
          )}
        </div>
        <p className={css.note}>
          {review
            ? t(`请核对钱包中的交易详情与费用。预览有效期 ${transactionPreviewMinutes} 分钟。`)
            : t('使用真实主网资产，网络费以 ETH 支付。无需代币授权。')}
        </p>
        {(invalid || error) && <div role="alert">{t(invalid || error)}</div>}
        {uncertain && (
          <div role="alert" data-tone="warning">
            {t('无法确认交易是否已发送。请先检查钱包与链上记录，切勿重复提交。')}
          </div>
        )}
        {tracking && (
          <div
            className={css.receipt}
            role="status"
            data-tone={
              tracking.status === 'success'
                ? 'success'
                : tracking.status === 'failed'
                  ? 'danger'
                  : 'warning'
            }
          >
            {tracking.status === 'success' && <Check />}{' '}
            {tracking.status === 'pending' && !tracking.session.hash && !tracking.candidate
              ? t('等待钱包确认。')
              : t(statusText[tracking.status])}
            {tracking.session.hash && <TransactionHash hash={tracking.session.hash} />}
            {tracking.candidate && tracking.candidate !== tracking.session.hash && (
              <div>
                {t('待核对交易')}
                <TransactionHash hash={tracking.candidate} />
              </div>
            )}
            {(tracking.status === 'paused' || tracking.status === 'unknown') && (
              <>
                {!tracking.session.hash && (
                  <label>
                    {t('钱包中的交易哈希')}
                    <input
                      value={manualHash}
                      onChange={(e) => setManualHash(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                )}
                {tracking.session.hash && (
                  <details>
                    <summary>{t('更换交易哈希（交易被替换时）')}</summary>
                    <p>
                      {t(
                        '仅核验相同 nonce、相同操作和金额的加速交易。若已取消，请先在钱包确认取消交易已上链，再清除本地进度。',
                      )}
                    </p>
                    <label>
                      {t('钱包中的新交易哈希')}
                      <input
                        value={manualHash}
                        onChange={(e) => setManualHash(e.target.value)}
                        spellCheck={false}
                      />
                    </label>
                  </details>
                )}
                {!connection ? (
                  <>
                    <p>{t('已恢复本地交易进度，请连接原账户。')}</p>
                    <WalletPicker disabled={!!activity} onSelect={connect} />
                  </>
                ) : (
                  <button
                    className="quiet"
                    disabled={
                      connection.account !== tracking.session.payload.account ||
                      !validTransactionHash(manualHash.trim() || tracking.session.hash)
                    }
                    onClick={() => resume(manualHash)}
                  >
                    <RefreshCw />
                    {t('重新查询')}
                  </button>
                )}
                <button
                  className="quiet"
                  data-tone="danger"
                  disabled={!!activity}
                  onClick={discardProgress}
                >
                  {t('清除本地进度')}
                </button>
              </>
            )}
          </div>
        )}
        {(!locked || activity) && (
          <div className={css.actions}>
            {review && (
              <button className="border" disabled={locked} onClick={edit}>
                {t('返回')}
              </button>
            )}
            {!connection && !activity ? (
              <WalletPicker onSelect={connect} />
            ) : (
              <button
                className="primary"
                data-tone={review ? 'warning' : undefined}
                onClick={submit}
                disabled={locked || (!!connection && !amount)}
              >
                {activity ? <LoaderCircle className={css.spin} /> : null}
                {t(label)}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}

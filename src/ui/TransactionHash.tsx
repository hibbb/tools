import { ExternalLink } from 'lucide-react'
import { CopyButton } from './Controls'
import { validTransactionHash } from '../chain/transactionSession'

export function shortenTransactionHash(hash: string) {
  return validTransactionHash(hash) ? hash.slice(0, 10) + '…' + hash.slice(-8) : hash
}
export function TransactionHashLink({ hash }: { hash: string }) {
  if (!validTransactionHash(hash)) return <code>{hash}</code>
  return (
    <a
      className="transaction-link"
      href={'https://etherscan.io/tx/' + hash}
      target="_blank"
      rel="noopener noreferrer"
      title={hash}
      aria-label={'在 Etherscan 查看交易 ' + hash}
    >
      <span>{shortenTransactionHash(hash)}</span>
      <ExternalLink />
    </a>
  )
}
export function TransactionHash({ hash }: { hash: string }) {
  return (
    <span className="transaction-hash">
      <TransactionHashLink hash={hash} />
      <CopyButton compact label="复制交易哈希" value={hash} />
    </span>
  )
}

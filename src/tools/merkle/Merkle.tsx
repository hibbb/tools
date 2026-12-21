import { countText, useText } from '../../ui/language'
import { useState } from 'react'
import { Header, Select, CopyButton } from '../../ui/Controls'
import { Workbench, Result, Notice, Modes } from '../../ui/Workbench'
import { attempt } from '../../chain/inputs'
import { build, verify, type Mode } from './tree'

function leafLabel(value: string, index: number) {
  const [leaf, amount] = value.split(/\s*,\s*|\s+/)
  const short = leaf!.slice(0, 6) + '…' + leaf!.slice(-4)
  return '#' + (index + 1) + ' · ' + short + (amount ? ' · ' + amount : '')
}
const example = [1, 2, 3].map((i) => '0x' + String(i).padStart(40, '0') + ', ' + i * 100).join('\n')

export default function Merkle() {
  const t = useText()

  const [tab, setTab] = useState<'build' | 'verify'>('build')
  const [mode, setMode] = useState<Mode>('amount')
  const [text, setText] = useState('')
  const [tree, setTree] = useState<ReturnType<typeof build>>()
  const [error, setError] = useState<string>()
  const [index, setIndex] = useState('0')
  const [root, setRoot] = useState('')
  const [hash, setHash] = useState('')
  const [proof, setProof] = useState('')
  function reset(value: string) {
    setText(value)
    setTree(undefined)
    setError(undefined)
    setIndex('0')
  }
  const entry = tree?.entries[Number(index)]
  const check = root && hash && proof ? attempt(() => verify(root, hash, proof)) : {}
  return (
    <>
      <Header
        title={t('Merkle Tree 工具')}
        subtitle={t('生成 Merkle Root 和单叶证明，或独立验证 Proof。')}
      >
        <p>
          {t(
            '采用 OpenZeppelin 标准树的排序与完全二叉树布局。地址或地址与数量按 ABI 编码后进行两次 Keccak-256，预哈希模式直接使用 bytes32。每对节点排序后拼接并哈希。',
          )}
        </p>
        <p>
          {t(
            '按输入顺序选取叶子，拒绝重复项。数量采用最小单位。验证时请从可信来源核对 Root，并确保叶子编码规则一致。',
          )}
        </p>
      </Header>
      <Workbench>
        <Modes
          value={tab}
          options={[
            ['build', '生成树'],
            ['verify', '验证 Proof'],
          ]}
          onChange={setTab}
        />
        {tab === 'build' ? (
          <>
            <section>
              <div className="row">
                <h2>{t('叶子数据')}</h2>
                <button
                  className="quiet"
                  onClick={() => {
                    setMode('amount')
                    reset(example)
                  }}
                >
                  {t('载入示例')}
                </button>
              </div>
              <Modes
                label={t('叶子格式')}
                value={mode}
                options={[
                  ['amount', '地址 + 数量'],
                  ['address', '地址'],
                  ['raw', '预哈希 bytes32'],
                ]}
                onChange={(m) => {
                  if (m !== mode) {
                    setMode(m)
                    reset(text)
                  }
                }}
              />
              <label>
                {t('每行一项，最多 1,024 项')}
                <textarea
                  rows={6}
                  value={text}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => reset(e.target.value)}
                  placeholder={
                    mode === 'amount'
                      ? t('0x… , 1000000（uint256）')
                      : mode === 'address'
                        ? t('0x…（20 字节）')
                        : t('0x…（32 字节）')
                  }
                />
              </label>
              <Notice message={error} />
              <div className="row">
                <button
                  className="primary"
                  disabled={!text.trim()}
                  onClick={() => {
                    const result = attempt(() => build(text, mode))
                    setTree(result.value)
                    setError(result.error)
                  }}
                >
                  {t('生成 Merkle Tree')}
                </button>
                <button className="quiet" onClick={() => reset('')}>
                  {t('清空')}
                </button>
              </div>
            </section>
            {tree && entry && (
              <section>
                <div className="row">
                  <h2>{countText(t, tree.entries.length, '个叶子', 'leaf', 'leaves')}</h2>
                  <CopyButton label={t('复制完整 JSON')} value={JSON.stringify(tree, null, 2)} />
                </div>
                <Result label="Merkle Root" value={tree.root} />
                <Select
                  name={t('选择叶子')}
                  value={index}
                  options={tree.entries.map(({ value }, i) => [String(i), leafLabel(value, i)])}
                  onChange={setIndex}
                />
                <div>
                  <Result label={t('叶子原文')} value={entry.value} />
                  <Result label="Leaf Hash" value={entry.hash} />
                  <Result label="Proof" value={JSON.stringify(entry.proof, null, 2)} />
                </div>
                <div>
                  <button
                    className="quiet"
                    onClick={() => {
                      setHash(entry.hash)
                      setProof(JSON.stringify(entry.proof, null, 2))
                      setRoot(tree.root)
                      setTab('verify')
                    }}
                  >
                    {t('带入验证 →')}
                  </button>
                </div>
              </section>
            )}
          </>
        ) : (
          <section>
            <label>
              Merkle Root
              <input
                value={root}
                placeholder="0x…"
                spellCheck={false}
                onChange={(e) => setRoot(e.target.value)}
              />
            </label>
            <label>
              Leaf Hash
              <input
                value={hash}
                placeholder="0x…"
                spellCheck={false}
                onChange={(e) => setHash(e.target.value)}
              />
            </label>
            <label>
              Proof
              <textarea
                rows={5}
                value={proof}
                placeholder='["0x…", "0x…"]'
                spellCheck={false}
                onChange={(e) => setProof(e.target.value)}
              />
            </label>
            <Notice message={check.error} />
            {check.value && (
              <>
                <h2
                  role="status"
                  className="status-text"
                  data-tone={check.value.ok ? 'success' : 'danger'}
                >
                  {check.value.ok ? t('验证通过') : t('验证失败，根哈希不一致')}
                </h2>
                <Result label={t('计算得到的 Root')} value={check.value.calculated} />
              </>
            )}
          </section>
        )}
      </Workbench>
    </>
  )
}

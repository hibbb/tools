import { TextContext, english, original, languageKey, initialLanguage } from '../ui/language'
import {
  Component,
  type ReactNode,
  StrictMode,
  Suspense,
  Fragment,
  lazy,
  useEffect,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpCircle,
  Factory,
  TreePine,
  Fuel,
  ListChecks,
  AtSign,
  Clock3,
  Scaling,
  Fingerprint,
  Braces,
  Hash,
  ArrowLeftRight,
  Layers,
  Network,
  Wallet,
  Menu,
  Languages,
  X,
  ShieldCheck,
} from 'lucide-react'
import mark from './mark.svg'
import '../styles/base.css'

const shortNames: Partial<Record<string, string>> = {
  weth: 'ETH ↔ WETH',
  'ethereum-wallet': 'Test wallet',
  'type-converter': 'Type converter',
  timestamp: 'Timestamp',
  create2: 'CREATE2',
  hash: 'Hash',
  abi: 'ABI codec',
}
const tools = [
  {
    group: '链上查询',
    id: 'gas',
    title: 'Gas Tracker',
    icon: Fuel,
    Page: lazy(() => import('../tools/gas/Gas')),
  },
  {
    group: '链上查询',
    id: 'balances',
    title: '批量余额查询',
    icon: ListChecks,
    Page: lazy(() => import('../tools/balances/Balances')),
  },
  {
    group: '链上查询',
    id: 'ens',
    title: 'ENS 查询',
    icon: AtSign,
    Page: lazy(() => import('../tools/ens/Ens')),
  },
  {
    group: '钱包与账户',
    id: 'ethereum-wallet',
    title: 'Ethereum 测试钱包',
    icon: Wallet,
    Page: lazy(() => import('../tools/ethereum-wallet/Wallet')),
  },
  {
    group: '钱包与账户',
    id: 'addresses',
    title: '地址工具',
    icon: Fingerprint,
    Page: lazy(() => import('../tools/addresses/Addresses')),
  },
  {
    group: '数据转换',
    id: 'type-converter',
    title: 'Web3 类型转换',
    icon: ArrowLeftRight,
    Page: lazy(() => import('../tools/type-converter/Converter')),
  },
  {
    group: '数据转换',
    id: 'units',
    title: 'Ethereum 单位转换',
    icon: Scaling,
    Page: lazy(() => import('../tools/units/Units')),
  },
  {
    group: '数据转换',
    id: 'timestamp',
    title: '时间戳转换',
    icon: Clock3,
    Page: lazy(() => import('../tools/timestamp/Timestamp')),
  },
  {
    group: '数据转换',
    id: 'hash',
    title: '哈希计算',
    icon: Hash,
    Page: lazy(() => import('../tools/hash/Hash')),
  },
  {
    group: '合约开发',
    id: 'abi',
    title: 'ABI 编解码',
    icon: Braces,
    Page: lazy(() => import('../tools/abi/Abi')),
  },
  {
    group: '合约开发',
    id: 'create2',
    title: 'CREATE2 地址计算器',
    icon: Factory,
    Page: lazy(() => import('../tools/create2/Create2')),
  },
  {
    group: '合约开发',
    id: 'merkle',
    title: 'Merkle Tree 工具',
    icon: TreePine,
    Page: lazy(() => import('../tools/merkle/Merkle')),
  },
  {
    group: '链上交互',
    id: 'weth',
    title: 'ETH 包装与解包',
    icon: Layers,
    Page: lazy(() => import('../tools/weth/Weth')),
  },
  {
    group: '链上交互',
    id: 'ens-upgrade',
    title: 'ENS 升级',
    icon: ArrowUpCircle,
    Page: lazy(() => import('../tools/ens-upgrade/Upgrade')),
  },
] as const

// Remount this boundary on navigation, even while the next lazy module is loading.
class ToolBoundary extends Component<{ children: ReactNode }> {
  static contextType = TextContext
  declare context: typeof english
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section role="alert">
        <h1>{this.context('工具暂时无法打开')}</h1>
        <p>{this.context('请检查网络后重新加载，或从导航切换到其他工具。')}</p>
        <button className="primary" onClick={() => location.reload()}>
          {this.context('重新加载页面')}
        </button>
      </section>
    )
  }
}

function currentTool() {
  return tools.find((t) => location.hash === '#/' + t.id) ?? tools[0]
}
function App() {
  const [language, setLanguage] = useState(initialLanguage)
  const isEnglish = language === 'en'
  const languageHint = isEnglish ? '切换到中文' : 'Switch to English'
  const t = isEnglish ? english : original
  function switchLanguage() {
    const next = isEnglish ? 'zh-CN' : 'en'
    setLanguage(next)
    try {
      localStorage.setItem(languageKey, next)
    } catch {
      /* Keep the choice in memory. */
    }
  }

  const [tool, setTool] = useState(currentTool)
  const [open, setOpen] = useState(false)
  const [guarded, setGuarded] = useState(false)
  useEffect(() => {
    document.documentElement.lang = language
    document.title = t(tool.title) + ' · Tools'
  }, [tool, language, t])
  useEffect(() => {
    const path = '#/' + tool.id
    if (location.hash !== path) history.replaceState(null, '', path)
    const route = () => {
      if (
        currentTool() !== tool &&
        guarded &&
        !confirm(
          t(
            tool.group === '链上交互'
              ? '离开会暂停交易跟踪。本地保留恢复进度，钱包请求和链上交易仍可能继续。确定离开吗？'
              : '离开会清空当前钱包及密钥，确定继续吗？',
          ),
        )
      ) {
        history.replaceState(null, '', path)
        return
      }
      if (currentTool() !== tool) setGuarded(false)
      window.scrollTo(0, 0)
      setTool(currentTool())
      setOpen(false)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [tool, guarded, t])
  return (
    <TextContext.Provider value={t}>
      <aside
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
        }}
      >
        <div className="brand">
          <img src={mark} alt="" /> Tools
          <button
            className="icon language"
            type="button"
            lang={isEnglish ? 'zh-CN' : 'en'}
            aria-label={languageHint}
            title={languageHint}
            onClick={switchLanguage}
          >
            <Languages aria-hidden="true" />
          </button>
          <button
            className="icon menu"
            aria-expanded={open}
            aria-label={t('工具导航')}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
        <nav className={open ? 'open' : ''} aria-label={t('工具')}>
          {tools.map(({ group, id, title, icon: Icon }, index) => (
            <Fragment key={id}>
              {tools[index - 1]?.group !== group && <div className="nav-title">{t(group)}</div>}
              <a
                href={'#/' + id}
                onClick={() => setOpen(false)}
                aria-current={id === tool.id ? 'page' : undefined}
              >
                <Icon />
                {isEnglish ? (shortNames[id] ?? t(title)) : title}
              </a>
            </Fragment>
          ))}
        </nav>
        <div className="privacy">
          {tool.group === '链上交互' || tool.group === '链上查询' ? (
            <>
              <Network />
              {tool.id === 'ens'
                ? t('ENS 只读查询')
                : tool.id === 'gas'
                  ? t('主网 Gas 只读查询')
                  : tool.id === 'ens-upgrade'
                    ? t('主网查询与钱包迁移')
                    : t('通过钱包访问主网')}
            </>
          ) : (
            <>
              <ShieldCheck />
              {t('浏览器本地计算')}
            </>
          )}
        </div>
      </aside>
      <main>
        <ToolBoundary key={tool.id}>
          <Suspense fallback={<p>{t('加载中…')}</p>}>
            <tool.Page onSession={setGuarded} />
          </Suspense>
        </ToolBoundary>
      </main>
    </TextContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

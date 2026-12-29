import { currentPath, paths } from './routes'
import { TextContext, english, original, languageKey, initialLanguage } from '../ui/language'
import {
  Component,
  type ReactNode,
  StrictMode,
  Suspense,
  Fragment,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpCircle,
  Fuel,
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
  Info,
  X,
  ShieldCheck,
} from 'lucide-react'
import mark from './mark.svg'
import '../styles/base.css'

declare const __TOOLS_VERSION__: string
declare const __TOOLS_BUILT_AT__: number | null

function VersionInfo({ english }: { english: boolean }) {
  const [visible, setVisible] = useState(false)
  const label = english ? 'Version information' : '版本信息'
  return (
    <div className="version" onMouseLeave={() => setVisible(false)}>
      <button
        type="button"
        className="icon"
        aria-label={label}
        aria-describedby={visible ? 'build-info' : undefined}
        onMouseEnter={() => setVisible(true)}
        onFocus={() => setVisible(true)}
        onClick={() => setVisible(true)}
        onBlur={() => setVisible(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setVisible(false)
        }}
      >
        <Info aria-hidden="true" />
      </button>
      {visible && (
        <div id="build-info" role="tooltip">
          Tools v{__TOOLS_VERSION__}
          {__TOOLS_BUILT_AT__ ? (
            <>
              <br />
              {english ? 'Deployment build' : '部署构建时间'}
              <br />
              {new Date(__TOOLS_BUILT_AT__).toLocaleString(english ? 'en-GB' : 'zh-CN', {
                dateStyle: 'medium',
                timeStyle: 'long',
              })}
            </>
          ) : (
            <>
              <br />
              {english ? 'Local development' : '本地开发'}
            </>
          )}
        </div>
      )}
    </div>
  )
}

const shortNames: Partial<Record<string, string>> = {
  weth: 'ETH ↔ WETH',
  'type-converter': 'Type converter',
  timestamp: 'Timestamp',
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
    id: 'ens',
    title: 'ENS 查询',
    icon: AtSign,
    Page: lazy(() => import('../tools/ens/Ens')),
  },
  {
    group: '钱包与账户',
    id: 'ethereum-wallet',
    title: '测试钱包',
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
    group: '数据转换',
    id: 'abi',
    title: 'ABI 编解码',
    icon: Braces,
    Page: lazy(() => import('../tools/abi/Abi')),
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

function toolAt(path: string) {
  return tools.find((t) => paths[t.id] === path) ?? tools[0]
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

  const [path, setPath] = useState(currentPath)
  const tool = toolAt(path)
  const position = useRef<number>(history.state?.position ?? 0)
  const [open, setOpen] = useState(false)
  const [guarded, setGuarded] = useState(false)
  useEffect(() => {
    document.documentElement.lang = language
    document.title = t(tool.title) + ' · Tools'
  }, [tool, language, t])
  function canLeave(next: string) {
    return (
      toolAt(next) === tool ||
      !guarded ||
      confirm(
        t(
          tool.group === '链上交互'
            ? '离开会暂停交易跟踪。本地保留恢复进度，钱包请求和链上交易仍可能继续。确定离开吗？'
            : '离开会清空当前钱包及密钥，确定继续吗？',
        ),
      )
    )
  }
  function show(next: string) {
    if (toolAt(next) !== tool) setGuarded(false)
    setPath(next)
    setOpen(false)
    window.scrollTo(0, 0)
  }

  useLayoutEffect(() => {
    history.replaceState({ position: position.current }, '', currentPath())
  }, [])

  useLayoutEffect(() => {
    const replace = (url: string) => history.replaceState({ position: position.current }, '', url)
    function traverse() {
      const next = currentPath()
      const index = history.state?.position
      if (!canLeave(next)) {
        // Undo a back/forward traversal without overwriting its destination.
        if (Number.isSafeInteger(index) && index !== position.current)
          history.go(position.current - index)
        else replace(path)
        return
      }
      position.current = index ?? position.current + 1
      if (location.hash || location.search || location.pathname !== next || index == null)
        replace(next)
      if (next !== path) show(next)
    }
    function bookmark() {
      if (location.hash) traverse()
    }
    window.addEventListener('popstate', traverse)
    window.addEventListener('hashchange', bookmark)
    return () => {
      window.removeEventListener('popstate', traverse)
      window.removeEventListener('hashchange', bookmark)
    }
  })
  return (
    <TextContext.Provider value={t}>
      <aside
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
        }}
      >
        <div className="brand">
          <img src={mark} alt="" />
          <div className="brand-title">
            Tools
            <VersionInfo english={isEnglish} />
          </div>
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
                href={paths[id]}
                onClick={(event) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return
                  event.preventDefault()
                  const next = paths[id]
                  setOpen(false)
                  if (next === path || !canLeave(next)) return
                  history.pushState({ position: position.current + 1 }, '', next)
                  position.current++
                  show(next)
                }}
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

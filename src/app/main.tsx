import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeftRight, Layers, Network, Wallet, Menu, X, ShieldCheck } from 'lucide-react'
import mark from './mark.svg'
import '../styles/base.css'

const tools = [
  {
    id: 'ethereum-wallet',
    title: 'Ethereum 测试钱包',
    icon: Wallet,
    Page: lazy(() => import('../tools/ethereum-wallet/Wallet')),
  },
  {
    id: 'type-converter',
    title: 'Web3 类型转换',
    icon: ArrowLeftRight,
    Page: lazy(() => import('../tools/type-converter/Converter')),
  },
  {
    id: 'weth',
    title: 'ETH 包装与解包',
    icon: Layers,
    Page: lazy(() => import('../tools/weth/Weth')),
  },
] as const

function currentTool() {
  return tools.find((t) => location.hash === '#/' + t.id) ?? tools[0]
}
function App() {
  const [tool, setTool] = useState(currentTool)
  const [open, setOpen] = useState(false)
  const [guarded, setGuarded] = useState(false)
  useEffect(() => {
    document.title = tool.title + ' · Tools'
    const path = '#/' + tool.id
    if (location.hash !== path) history.replaceState(null, '', path)
    const route = () => {
      if (
        currentTool() !== tool &&
        guarded &&
        !confirm(
          tool.id === 'weth'
            ? '离开会停止跟踪交易，但无法取消钱包请求或链上交易。确定离开吗？'
            : '离开会清空当前钱包及密钥，确定继续吗？',
        )
      ) {
        history.replaceState(null, '', path)
        return
      }
      if (currentTool() !== tool) setGuarded(false)
      setTool(currentTool())
      setOpen(false)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [tool, guarded])
  return (
    <>
      <aside
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
        }}
      >
        <div className="brand">
          <img src={mark} alt="" /> Tools
          <button
            className="icon menu"
            aria-expanded={open}
            aria-label="工具导航"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
        <nav className={open ? 'open' : ''} aria-label="工具">
          <div className="nav-title">工具箱</div>
          {tools.map(({ id, title, icon: Icon }) => (
            <a
              key={id}
              href={'#/' + id}
              onClick={() => setOpen(false)}
              aria-current={id === tool.id ? 'page' : undefined}
            >
              <Icon />
              {title}
            </a>
          ))}
        </nav>
        <div className="privacy">
          {tool.id === 'weth' ? (
            <>
              <Network />
              通过钱包访问主网
            </>
          ) : (
            <>
              <ShieldCheck />
              浏览器本地计算
            </>
          )}
        </div>
      </aside>
      <main>
        <Suspense fallback={<p>加载中…</p>}>
          <tool.Page onSession={setGuarded} />
        </Suspense>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

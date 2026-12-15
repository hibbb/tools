import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeftRight, Wallet, Menu, X, ShieldCheck } from 'lucide-react'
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
] as const

function currentTool() {
  return tools.find((t) => location.hash === '#/' + t.id) ?? tools[0]
}
function App() {
  const [tool, setTool] = useState(currentTool)
  const [open, setOpen] = useState(false)
  const [hasWallet, setHasWallet] = useState(false)
  useEffect(() => {
    document.title = tool.title + ' · Tools'
    const path = '#/' + tool.id
    if (location.hash !== path) history.replaceState(null, '', path)
    const route = () => {
      if (
        currentTool() !== tool &&
        hasWallet &&
        !confirm('离开会清空当前钱包及密钥，确定继续吗？')
      ) {
        history.replaceState(null, '', path)
        return
      }
      if (currentTool() !== tool) setHasWallet(false)
      setTool(currentTool())
      setOpen(false)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [tool, hasWallet])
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
          <ShieldCheck />
          仅在本地运行
        </div>
      </aside>
      <main>
        <Suspense fallback={<p>加载中…</p>}>
          <tool.Page onSession={setHasWallet} />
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

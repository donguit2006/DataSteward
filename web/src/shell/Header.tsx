import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { AccountMenu } from '../account/AccountMenu'
import { useLoginUrl } from '../account/next'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { SOURCE_URL } from '../lib/links'
import './shell.css'

function Logo() {
  return (
    <Link className="logo" to="/" aria-label="DataSteward, về trang giới thiệu">
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <rect x="2" y="11" width="9" height="13" rx="2.6" fill="currentColor" />
        <rect x="14" y="2" width="9" height="22" rx="2.6" fill="var(--wrong)" />
      </svg>
      <span>DataSteward</span>
    </Link>
  )
}

const SPLIT_PAGES = ['/login', '/signup', '/forgot', '/welcome']

/** Đầu trang của landing, giới thiệu, đăng nhập và đăng ký. */
export function SiteHeader() {
  const { moved, away } = useScrollState()
  const replayMode = useReplayMode()
  const session = useSession()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  // Các trang này chia đôi màn hình, thanh mục đặt ở giữa sẽ đè lên mép tờ giấy.
  const split = SPLIT_PAGES.includes(pathname)
  const signedOut = !replayMode && session?.account === null
  const close = () => setOpen(false)
  const links = (
    <>
      <Link to="/#dieu-tra" onClick={close}>
        Cách tìm lỗi
      </Link>
      <Link to="/#ket-qua" onClick={close}>
        Kết quả đo
      </Link>
      <NavLink to="/about" onClick={close}>
        Giới thiệu
      </NavLink>
    </>
  )
  return (
    <header
      className={`top top-wide ${split ? 'top-split' : ''} ${moved || open ? 'top-solid' : ''} ${away && !open ? 'top-away' : ''}`}
    >
      <div className="top-bar">
        <Logo />
        <nav className="top-links" aria-label="Trang chính">
          {links}
        </nav>
        <div className="top-side">
          {signedOut && (
            <>
              <Link className="top-login" to="/login">
                Đăng nhập
              </Link>
              <Link className="btn btn-small" to="/signup">
                Tạo tài khoản
              </Link>
            </>
          )}
          {session?.account && <AccountMenu account={session.account} />}
          {replayMode && (
            <Link className="btn btn-small" to="/overview">
              Mở bản demo
            </Link>
          )}
          <button className="menu-button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
            <span className="sr-only">Danh mục</span>
            <i aria-hidden="true" />
          </button>
        </div>
        {open && (
          <nav className="menu" id="menu" aria-label="Danh mục">
            {links}
            <Link to="/overview">Mở bản demo</Link>
            {signedOut && <Link to="/login">Đăng nhập</Link>}
          </nav>
        )}
      </div>
    </header>
  )
}

/** `pages`: các trang cùng nằm trong mục này. */
const APP_LINKS = [
  { to: '/overview', label: 'Tổng quan', icon: <path d="M2 11h5v9H2zM8.5 6h5v14h-5zM15 13h5v7h-5z" /> },
  { to: '/quality', label: 'Chất lượng', icon: <path d="M8.7 18.6 1.8 11.7l3-3 3.9 3.9L17.2 4l3 3z" /> },
  { to: '/incidents', label: 'Sự cố', icon: <path d="M3 11h9v9H3zM11 2h8v8h-2V4h-6z" /> },
  {
    to: '/tables',
    pages: ['/tables', '/lineage', '/runs'],
    label: 'Dữ liệu',
    icon: <path d="M2 3h18v4H2zM2 9h18v4H2zM2 15h18v4H2z" />,
  },
  { to: '/revenue', label: 'Doanh thu', icon: <path d="M2 16h18v4H2zM2 10.5h13v4H2zM2 5h7v4H2z" /> },
  { to: '/evaluation', label: 'Đánh giá', icon: <path d="M2 2h8v8H2zM12 2h8v8h-8zM2 12h8v8H2zM14 14h4v4h-4z" /> },
]

/** Đầu trang của phần làm việc. Trên điện thoại, các mục xuống thành thanh dưới đáy màn hình. */
export function AppHeader() {
  const replayMode = useReplayMode()
  const session = useSession()
  const loginUrl = useLoginUrl()
  const { away } = useScrollState()
  const { pathname } = useLocation()
  return (
    <header className={`top top-solid ${away ? 'top-away' : ''}`}>
      <div className="top-bar">
        <Logo />
        <SlidingNav>
          {APP_LINKS.map(({ to, pages = [to], label, icon }) => (
            <Link
              key={to}
              to={to}
              aria-current={pages.some((page) => `${pathname}/`.startsWith(`${page}/`)) ? 'page' : undefined}
            >
              <svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true">
                {icon}
              </svg>
              {label}
            </Link>
          ))}
        </SlidingNav>
        <div className="top-side">
          {replayMode ? (
            <>
              <span className="top-note">Bản phát lại, chỉ xem được</span>
              <a className="top-source" href={SOURCE_URL}>
                Mã nguồn
              </a>
            </>
          ) : session?.account ? (
            <AccountMenu account={session.account} />
          ) : (
            session && (
              <Link className="btn btn-small" to={loginUrl}>
                Đăng nhập
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  )
}

/** Nền của mục đang mở trượt từ mục cũ sang mục mới, để mắt theo được vừa chuyển đi đâu. */
function SlidingNav({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    const nav = ref.current!
    const measure = () => {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]')
      nav.style.setProperty('--x', `${active?.offsetLeft ?? 0}px`)
      nav.style.setProperty('--w', `${active?.offsetWidth ?? 0}px`)
    }
    measure()
    void document.fonts?.ready.then(measure) // font tải xong thì bề ngang chữ đổi
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [pathname])
  return (
    <nav className="app-links" aria-label="Điều hướng chính" ref={ref}>
      {children}
    </nav>
  )
}

/** Rời khỏi đầu trang thì thanh có nền; đang cuộn xuống thì thanh trốn đi cho rộng chỗ. */
function useScrollState() {
  const [state, setState] = useState({ moved: false, away: false })
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const moved = y > 40
      const away = y > last && y > window.innerHeight * 0.5
      if (Math.abs(y - last) > 4 || !moved) {
        last = y
        setState((old) => (old.moved === moved && old.away === away ? old : { moved, away }))
      }
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return state
}

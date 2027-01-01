import './sections.css'
import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useKeys } from '../keys.ts'
import { IconButton } from './IconButton.tsx'
import { usePopups } from './popups.tsx'

interface Props {
  menu?: ReactNode
  search?: ReactNode
  add?: ReactNode
  children: ReactNode
}

export function SectionPage({ menu, search, add, children }: Props) {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const { pathname, search: query } = useLocation()
  const go = (to: string) => {
    // Going to where we are would leave a Back press that does nothing.
    if (to !== pathname + query) void navigate(to)
  }
  useKeys({ '1': () => go('/'), '2': () => go('/jam'), '3': () => go('/tools') })

  return (
    <div className="page sections">
      <header className="topbar">
        {menu}
        {/* On a phone the search box takes the name's place. */}
        <h1 className={search ? 'wide-only' : undefined}>Tabrega</h1>
        <nav aria-label="Sections">
          <NavLink to="/" end>
            Songs
          </NavLink>
          <NavLink to="/jam">Jam</NavLink>
          <NavLink to="/tools">Tools</NavLink>
        </nav>
        {search}
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
        {add}
      </header>
      {children}
    </div>
  )
}

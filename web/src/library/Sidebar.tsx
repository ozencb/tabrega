import { Link } from 'react-router'
import { useSetlists, useSongs, useSources } from '../queries.ts'
import { NewSetlist, SetlistMenu, SourceMenu } from './SidebarMenus.tsx'
import type { View } from './view.ts'

interface Props {
  view: View
  open: boolean
  onNavigate(): void
}

export function Sidebar({ view, open, onNavigate }: Props) {
  const songs = useSongs().data ?? []
  const sources = useSources().data ?? []
  const setlists = useSetlists().data ?? []

  const link = (to: string, name: string, count: number, current: boolean) => (
    <Link to={to} aria-current={current ? 'page' : undefined} onClick={onNavigate}>
      <span className="grow">{name}</span> <small>{count}</small>
    </Link>
  )

  return (
    <nav className={`sidebar ${open ? 'open' : ''}`} aria-label="Library">
      {link('/', 'All songs', songs.length, view.kind === 'all')}
      {link('/?view=favorites', 'Favorites', songs.filter(song => song.favorite).length, view.kind === 'favorites')}
      <hr />
      <Link to="/jam">Jam</Link>
      <Link to="/tools">Tools</Link>

      <div className="sidebar-row">
        <h2 className="grow">Setlists</h2>
        <NewSetlist onCreated={onNavigate} />
      </div>
      {setlists.map(list => (
        <div className="sidebar-row" key={list.id}>
          {link(`/?setlist=${list.id}`, list.name, list.songIds.length, view.kind === 'setlist' && view.id === list.id)}
          <SetlistMenu list={list} />
        </div>
      ))}

      <h2>Sources</h2>
      {sources
        .filter(source => source.kind !== 'files' || source.songCount > 0)
        .map(source => (
          <div className="sidebar-row" key={source.id}>
            {link(`/?source=${source.id}`, source.name, source.songCount, view.kind === 'source' && view.id === source.id)}
            <SourceMenu source={source} />
          </div>
        ))}
    </nav>
  )
}

import './library.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { api } from '../api.ts'
import { isDemo } from '../demo.ts'
import { useKeys } from '../keys.ts'
import { refreshLibrary, useLastPlayed, useSetlists, useSongs } from '../queries.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { AddMenu } from './AddMenu.tsx'
import { ContinueStrip } from './ContinueStrip.tsx'
import { Sidebar } from './Sidebar.tsx'
import { SongList } from './SongList.tsx'
import { search, songsInView, viewFrom } from './view.ts'

let checkedStaleSources = false

function useBackgroundRefresh(): boolean {
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: ['status'],
    queryFn: api.status,
    refetchInterval: query => (query.state.data?.scanning ? 1000 : false),
  })
  const scanning = data?.scanning ?? false

  useEffect(() => {
    if (scanning) return () => void refreshLibrary(client)
  }, [client, scanning])

  useEffect(() => {
    if (checkedStaleSources) return
    checkedStaleSources = true
    api.refreshStale().then(
      ({ refreshed }) => {
        if (refreshed) void refreshLibrary(client)
      },
      () => {},
    )
  }, [client])

  return scanning
}

export function LibraryPage() {
  const [params] = useSearchParams()
  const [query, setQuery] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const scanning = useBackgroundRefresh()
  const { openSettings } = usePopups()
  const view = viewFrom(params)
  const songs = useSongs(view.kind === 'source' ? view.id : undefined)
  const setlists = useSetlists()

  const { kind } = view
  const id = 'id' in view ? view.id : 0
  const inView = useMemo(
    () => songsInView(songs.data ?? [], { kind, id } as typeof view, setlists.data ?? []),
    [songs.data, setlists.data, kind, id],
  )
  const deferredQuery = useDeferredValue(query)
  const found = useMemo(() => search(inView, deferredQuery), [inView, deferredQuery])

  const navigate = useNavigate()
  const searchBox = useRef<HTMLInputElement>(null)
  const last = useLastPlayed().data
  useKeys(
    {
      '/': () => searchBox.current?.focus(),
      r: () => (last ? void navigate(`/songs/${last.song.id}`) : false),
      n: () => document.querySelector<HTMLElement>('[data-hotkey="n"]')?.click(),
      Escape: () => {
        if (drawerOpen) setDrawerOpen(false)
        else if (document.activeElement === searchBox.current) searchBox.current?.blur()
        else return false
      },
    },
    ['Escape'],
  )

  const setlist = kind === 'setlist' ? (setlists.data?.find(list => list.id === id) ?? null) : null

  const first = setlist ? inView.find(entry => !entry.song.unavailable)?.song : undefined

  function content() {
    if (songs.isPending) return null
    if (songs.isError) return <Notice title="The library could not be loaded">{songs.error.message}</Notice>
    if (found.length) return <SongList songs={found} setlist={setlist} canReorder={!query} resetKey={`${kind}-${id}-${query}`} />
    if (inView.length) return <Notice title="No songs match">Try another title, artist or tag.</Notice>
    if (kind === 'favorites') return <Notice title="No favorites yet">Use the heart on a song to keep it here.</Notice>
    if (kind === 'setlist') return <Notice title="This setlist is empty">Add songs to it from the menu on each song.</Notice>
    if (scanning) return null
    return <Notice title="No songs yet">Upload files, link a collection, or write a new song.</Notice>
  }

  return (
    <div className="page">
      <header className="topbar">
        <IconButton className="menu-button" icon="menu" label="Open menu" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)} />
        <h1 className="grow wide-only">Tabrega</h1>
        <label className="search">
          <Icon name="search" />
          <input ref={searchBox} type="search" aria-label="Search songs" placeholder="Search songs" value={query} onChange={event => setQuery(event.target.value)} />
          <Key k="/" />
        </label>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
        {!isDemo && <AddMenu />}
      </header>
      {!query && <ContinueStrip />}
      <div className="library">
        <Sidebar view={view} open={drawerOpen} onNavigate={() => setDrawerOpen(false)} />
        <button type="button" className="backdrop" aria-label="Close menu" onClick={() => setDrawerOpen(false)} />
        <main className="song-panel">
          {scanning && <p className="scanning">Reading your library folder. Songs appear here as they are found.</p>}
          {setlist && first && (
            <Link className="button primary play-setlist" to={`/songs/${first.id}?setlist=${setlist.id}&play=1&at=${setlist.songIds.indexOf(first.id)}`}>
              <Icon name="play" />
              Play setlist
            </Link>
          )}
          {content()}
        </main>
      </div>
    </div>
  )
}

function Notice({ title, children }: { title: string; children: string }) {
  return (
    <div className="notice">
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  )
}

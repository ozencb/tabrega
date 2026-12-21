import type { Setlist, Song } from '@tabrega/shared/api'
import { useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../api.ts'
import { useChange, useFavorite } from '../queries.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { useToast } from '../ui/Toast.tsx'
import { SongMenu } from './SongMenu.tsx'
import { whyUnavailable, type ListedSong } from './view.ts'

const phone = matchMedia('(max-width: 699px)')
const usePhone = () =>
  useSyncExternalStore(
    callback => {
      phone.addEventListener('change', callback)
      return () => phone.removeEventListener('change', callback)
    },
    () => phone.matches,
  )

interface RowProps {
  song: Song
  setlistId: number | undefined
  onRemoveFromSetlist: (() => void) | undefined
}

function SongRow({ song, setlistId, onRemoveFromSetlist }: RowProps) {
  const toast = useToast()
  const favorite = useFavorite()
  const save = useChange(api.saveCopy, copy => toast(`Saved ${copy.title} to your library`))
  const from = song.unavailable ? `${song.sourceName}, unavailable` : song.sourceName
  const title = (
    <>
      <span className="song-title">{song.title}</span>
      <small>{[song.artist, from].filter(Boolean).join(', ')}</small>
    </>
  )
  const explain = () => toast(whyUnavailable(song))

  return (
    <>
      {song.unavailable ? (
        <button type="button" className="song-main" onClick={explain}>
          {title}
        </button>
      ) : (
        <Link className="song-main" to={`/songs/${song.id}${setlistId ? `?setlist=${setlistId}` : ''}`}>
          {title}
        </Link>
      )}
      <span className="song-cell wide-only">{song.artist}</span>
      <span className="song-cell muted wide-only">{from}</span>
      {song.unavailable ? (
        <IconButton icon="warning" label={`Why ${song.title} is unavailable`} onClick={explain} />
      ) : song.linked ? (
        <IconButton icon="save" label={`Save ${song.title} to my library`} disabled={save.isPending} onClick={() => save.mutate(song.id)} />
      ) : (
        <span />
      )}
      <IconButton
        icon="heart"
        label={`Favorite ${song.title}`}
        className={song.favorite ? 'active' : ''}
        aria-pressed={song.favorite}
        onClick={() => favorite.mutate(song)}
      />
      <SongMenu song={song} onRemoveFromSetlist={onRemoveFromSetlist} />
    </>
  )
}

function withMoved<T>(items: T[], from: number, to: number): T[] {
  const next = items.filter((_, index) => index !== from)
  next.splice(to, 0, items[from]!)
  return next
}

/** A song can be in a setlist twice, so rows are told apart by song and occurrence. */
function rowKeys(songs: ListedSong[]): string[] {
  const seen = new Map<number, number>()
  return songs.map(({ song }) => {
    const count = seen.get(song.id) ?? 0
    seen.set(song.id, count + 1)
    return `${song.id}-${count}`
  })
}

interface Props {
  songs: ListedSong[]
  setlist: Setlist | null
  canReorder: boolean
}

export function SongList({ songs, setlist, canReorder }: Props) {
  const client = useQueryClient()
  const scroller = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ from: number; startY: number; offset: number } | null>(null)
  const change = useChange((songIds: number[]) => api.updateSetlist(setlist!.id, { songIds }))
  const rowHeight = usePhone() ? 62 : 50
  const movable = setlist !== null && canReorder && songs.length === setlist.songIds.length
  const keys = useMemo(() => rowKeys(songs), [songs])
  const virtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  })

  function update(songIds: number[]) {
    client.setQueryData<Setlist[]>(['setlists'], lists => lists?.map(list => (list.id === setlist!.id ? { ...list, songIds } : list)))
    change.mutate(songIds)
  }
  const move = (from: number, to: number) => {
    if (from !== to && to >= 0 && to < songs.length) update(withMoved(setlist!.songIds, from, to))
  }
  const target = drag && Math.min(Math.max(drag.from + Math.round(drag.offset / rowHeight), 0), songs.length - 1)

  function offsetOf(index: number): number {
    if (!drag || target === null) return 0
    if (index === drag.from) return drag.offset
    if (index > drag.from && index <= target) return -rowHeight
    if (index < drag.from && index >= target) return rowHeight
    return 0
  }

  const handle = (index: number, song: Song) => (
    <IconButton
      icon="drag"
      className="move"
      label={`Move ${song.title}`}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        move(index, index + (event.key === 'ArrowUp' ? -1 : 1))
      }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrag({ from: index, startY: event.clientY, offset: 0 })
      }}
      onPointerMove={event => drag && setDrag({ ...drag, offset: event.clientY - drag.startY })}
      onPointerUp={() => {
        if (drag && target !== null) move(drag.from, target)
        setDrag(null)
      }}
      onPointerCancel={() => setDrag(null)}
    />
  )

  return (
    <>
      <div className={`song-row song-head wide-only ${movable ? 'movable' : ''}`} aria-hidden="true">
        {movable && <span />}
        <span>Title</span>
        <span>Artist</span>
        <span>Source</span>
      </div>
      <div className="song-scroll" ref={scroller}>
        <ul aria-label="Songs" style={{ height: songs.length * rowHeight, position: 'relative' }}>
          {virtualizer
            .getVirtualItems()
            .filter(item => item.index < songs.length)
            .map(item => {
              const { song } = songs[item.index]!
              const { index } = item
              return (
                <li
                  key={keys[index]}
                  className={`song-row ${movable ? 'movable' : ''} ${drag?.from === index ? 'moving' : ''} ${song.unavailable ? 'unavailable' : ''}`}
                  aria-setsize={songs.length}
                  aria-posinset={index + 1}
                  style={{ position: 'absolute', insetInline: 0, height: rowHeight, top: index * rowHeight, transform: `translateY(${offsetOf(index)}px)` }}
                >
                  {movable && handle(index, song)}
                  <SongRow
                    song={song}
                    setlistId={setlist?.id}
                    onRemoveFromSetlist={movable ? () => update(setlist.songIds.filter((_, position) => position !== index)) : undefined}
                  />
                </li>
              )
            })}
        </ul>
      </div>
    </>
  )
}

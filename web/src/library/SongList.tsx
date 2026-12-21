import type { Song } from '@tabrega/shared/api'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { api } from '../api.ts'
import { useChange, useFavorite } from '../queries.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { useToast } from '../ui/Toast.tsx'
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

function SongRow({ song, setlist }: { song: Song; setlist: number | null }) {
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
        <Link className="song-main" to={`/songs/${song.id}${setlist ? `?setlist=${setlist}` : ''}`}>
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
    </>
  )
}

export function SongList({ songs, setlist }: { songs: ListedSong[]; setlist: number | null }) {
  const scroller = useRef<HTMLDivElement>(null)
  const rowHeight = usePhone() ? 62 : 50
  const virtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  })

  return (
    <>
      <div className="song-row song-head wide-only" aria-hidden="true">
        <span>Title</span>
        <span>Artist</span>
        <span>Source</span>
      </div>
      <div className="song-scroll" ref={scroller}>
        <ul aria-label="Songs" style={{ height: songs.length * rowHeight, position: 'relative' }}>
          {virtualizer.getVirtualItems().map(item => {
            const { song } = songs[item.index]!
            return (
              <li
                key={setlist ? `${song.id}-${item.index}` : song.id}
                className={`song-row ${song.unavailable ? 'unavailable' : ''}`}
                aria-setsize={songs.length}
                aria-posinset={item.index + 1}
                style={{ position: 'absolute', insetInline: 0, height: rowHeight, transform: `translateY(${item.index * rowHeight}px)` }}
              >
                <SongRow song={song} setlist={setlist} />
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

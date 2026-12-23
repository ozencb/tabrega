import './jam.css'
import { Link, useNavigate } from 'react-router'
import { useKeys } from '../keys.ts'
import { useSongs } from '../queries.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { usePopups } from '../ui/popups.tsx'
import { JAM_ARTIST, STYLES } from './backing.ts'
import { keyName, SCALES } from './theory.ts'
import { BUILT_IN } from './tracks.ts'

export function JamStartPage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const saved = (useSongs().data ?? []).filter(song => !song.linked && !song.unavailable && song.path.startsWith(`${JAM_ARTIST}/`))
  useKeys({ Escape: () => void navigate('/') })

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/" aria-label="Back to library" title="Back to library">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Jam</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="jam-start">
        <p className="muted">Play over a backing track, and see on the neck which notes fit.</p>
        <p>
          <Link className="button outline" to="/jam/new">
            <Icon name="plus" />
            Blank jam
          </Link>
        </p>
        {saved.length > 0 && (
          <section aria-label="Saved">
            <h2>Saved</h2>
            <ul>
              {saved.map(song => (
                <li key={song.id}>
                  <Link to={`/jam/songs/${song.id}`}>
                    <strong>{song.title}</strong>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {Object.values(STYLES).map(style => (
          <section key={style.id}>
            <h2>{style.name}</h2>
            <ul>
              {BUILT_IN.filter(({ jam }) => jam.style === style.id).map(({ slug, jam }) => (
                <li key={slug}>
                  <Link to={`/jam/tracks/${slug}`}>
                    <strong>{jam.title}</strong>
                    <small className="muted">{`${keyName(jam.key, jam.scale)} ${SCALES.find(({ id }) => id === jam.scale)!.name}, ${jam.tempo} bpm`}</small>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  )
}

import { Link } from 'react-router'
import { useLastPlayed } from '../queries.ts'
import { Icon } from '../ui/Icon.tsx'
import { Key } from '../ui/Key.tsx'
import { describeProgress } from './view.ts'

export function ContinueStrip() {
  const { data } = useLastPlayed()
  if (!data) return null
  return (
    <section className="continue" aria-label="Continue practicing">
      <div className="grow">
        <h2>{data.song.title}</h2>
        <p>{describeProgress(data.state)}</p>
      </div>
      <Link className="button primary" to={`/songs/${data.song.id}`}>
        <Icon name="play" />
        Resume
        <Key k="R" />
      </Link>
    </section>
  )
}

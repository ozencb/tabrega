import './tools.css'
import { Link, useNavigate } from 'react-router'
import { useKeys } from '../keys.ts'
import { SectionPage } from '../ui/SectionPage.tsx'

export function ToolsPage() {
  const navigate = useNavigate()
  useKeys({ Escape: () => void navigate('/') })

  return (
    <SectionPage>
      <main className="tools">
        <ul>
          <li>
            <Link to="/tools/tuner">
              <strong>Tuner</strong>
              <small className="muted">Tune by microphone or by ear.</small>
            </Link>
          </li>
          <li>
            <Link to="/tools/metronome">
              <strong>Metronome</strong>
              <small className="muted">A steady click with accents, subdivisions and tap tempo.</small>
            </Link>
          </li>
          <li>
            <Link to="/tools/chords">
              <strong>Chord finder</strong>
              <small className="muted">Shapes for any chord in your tuning, and names for the ones you play.</small>
            </Link>
          </li>
          <li>
            <Link to="/tools/fretboard">
              <strong>Fretboard quiz</strong>
              <small className="muted">Learn where every note is on the neck.</small>
            </Link>
          </li>
          <li>
            <Link to="/tools/ear">
              <strong>Ear training</strong>
              <small className="muted">Recognize intervals and chords, and play back what you hear.</small>
            </Link>
          </li>
        </ul>
      </main>
    </SectionPage>
  )
}

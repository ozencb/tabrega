export function SpeedPanel({ speed, onChange }: { speed: number; onChange(speed: number): void }) {
  return (
    <>
      <h2>Speed {speed}%</h2>
      <input type="range" aria-label="Speed" min={25} max={150} step={5} value={speed} onChange={event => onChange(Number(event.target.value))} />
      <div className="presets">
        {[50, 75, 100].map(preset => (
          <button key={preset} type="button" className="button outline" aria-pressed={speed === preset} onClick={() => onChange(preset)}>
            {preset}%
          </button>
        ))}
      </div>
    </>
  )
}

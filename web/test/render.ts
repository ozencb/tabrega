import { importer, midi, Settings, synth } from '@coderline/alphatab'

const silentEvent = () => ({ on: () => () => {}, off() {}, trigger() {} })

/** Plays alphaTex through alphaTab's real synthesizer, as fast as it can. */
export function renderTex(text: string, sounds: Uint8Array): Float32Array {
  const settings = new Settings()
  const reader = new importer.AlphaTexImporter()
  reader.initFromString(text, settings)
  const file = new midi.MidiFile()
  new midi.MidiFileGenerator(reader.readScore(), settings, new midi.AlphaSynthMidiFileHandler(file)).generate()
  const output = {
    sampleRate: 44_100, ready: silentEvent(), samplesPlayed: silentEvent(), sampleRequest: silentEvent(),
    open() {}, play() {}, pause() {}, destroy() {}, activate() {}, addSamples() {}, resetSamples() {},
  }
  const player = new synth.AlphaSynth(output as never, 500)
  const options = { soundFonts: [sounds], sampleRate: 44_100, useSyncPoints: false, masterVolume: 3, metronomeVolume: 0, trackVolume: new Map(), trackTranspositionPitches: new Map(), trackProgram: new Map(), trackBalance: new Map() }
  const exporter = player.exportAudio(options, file, [], new Map())
  const chunks: Float32Array[] = []
  for (let chunk = exporter.render(1000); chunk; chunk = exporter.render(1000)) chunks.push(chunk.samples)
  const samples = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    samples.set(chunk, at)
    at += chunk.length
  }
  return samples
}

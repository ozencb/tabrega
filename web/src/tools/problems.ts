import type { MicProblem } from './mic.ts'
import type { MidiProblem } from './midi.ts'

/** For pages with a neck to tap instead. */
export const MIC_PROBLEMS: Record<MicProblem, string> = {
  insecure: 'Browsers allow the microphone only over HTTPS. You can still tap the neck.',
  denied: "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  missing: 'No microphone could be opened. Check that one is connected and not in use.',
  lost: 'The microphone was disconnected.',
}

export const MIDI_PROBLEMS: Record<MidiProblem, string> = {
  insecure: 'Browsers allow MIDI only over HTTPS. You can still tap the neck.',
  unsupported: 'This browser has no MIDI. Safari does not offer it. You can still tap the neck.',
  denied: "MIDI is blocked. Allow it for this site in your browser's settings, then try again.",
}

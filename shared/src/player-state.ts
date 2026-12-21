import { z } from 'zod'

// Apart from its types, this file is for the server only: it would add zod to the web app.

const barIndex = z.number().int().min(0)

export const playerStateSchema = z.object({
  speed: z.number().min(25).max(150),
  loop: z
    .object({ startBar: barIndex, endBar: barIndex })
    .refine(loop => loop.endBar >= loop.startBar)
    .nullable(),
  tracks: z.array(z.object({ mute: z.boolean(), solo: z.boolean(), volume: z.number().min(0).max(100) })).max(200),
  shownTracks: z.array(z.number().int().min(0)).min(1).max(200),
  staff: z.enum(['tab', 'notes', 'both']),
  click: z.boolean(),
  countIn: z.boolean(),
})

export type PlayerState = z.infer<typeof playerStateSchema>

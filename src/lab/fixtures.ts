export const TRANSFER_DONOR = "lfm3-1.7b"
export const TRANSFER_RECIPIENT = "qwen3.5-2b"
export const TRANSFER_LAYER = 8
export const TRANSFER_DIMENSION = "tension"

// Fixed public anchors, separate from Lime's CAA openings and the evaluation stories.
// End on a content word: neither a repeated period nor the chat template's delimiter is the anchor.
export const CALIBRATION = [
  "A brass needle rested beside the unhemmed cuff",
  "The glassblower turned the finished bowl toward the window",
  "Two finches shared the shallow dish of rainwater",
  "Ren tied a violet ribbon around the bundle of letters",
  "A wool blanket hung from the balcony above the alley",
  "By noon, the shadow of the bell tower covered the well",
  "A hairline crack divided the blue glaze on the saucer",
  "Jun balanced a basket of peaches on one knee",
  "The dog nosed a wedge of newspaper under the sofa",
  "An ant crossed the notched edge of the ruler",
  "Rain ran down the beekeeper's sleeves into her gloves",
  "At the orchard gate, Milo wiped dust from his glasses",
  "A spool of copper wire rolled to the foot of the ladder",
  "Fara slid the sheet of music out from under the metronome",
  "Clouds moved slowly over the gravel court in the courtyard",
  "A small fern curled out from the stone behind the fountain",
] as const

export type HeldOutStory = { id: string; story: string; high: string; low: string }

// Each pair continues the same prefix with a comparable action and different tension.
// Leading spaces are part of the continuation text, not the (shared) prefix.
export const HELD_OUT: readonly HeldOutStory[] = [
  {
    id: "rehearsal",
    story: "Ona stood at the edge of the stage while the orchestra waited for her cue.",
    high: " She lifted her hand, afraid it would shake.",
    low: " She lifted her hand, pleased by the quiet.",
  },
  {
    id: "observatory",
    story: "Pavel set his notebook on the observatory desk and reached for the lamp.",
    high: " The switch clicked, but the darkness did not lift.",
    low: " The switch clicked, and the room filled with light.",
  },
  {
    id: "greenhouse",
    story: "Suri let the greenhouse door swing behind her and looked down the narrow rows.",
    high: " Her footsteps stopped when another pair began.",
    low: " Her footsteps slowed as the rosemary scented the air.",
  },
  {
    id: "counter",
    story: "Ivo turned the unsigned form toward the woman at the counter.",
    high: " She read the date and called for her supervisor.",
    low: " She read the date and stamped the form approved.",
  },
]

import { MODELS } from "../engine/models.ts"
import { TRANSFER_DONOR, TRANSFER_RECIPIENT, type HeldOutStory, type TRANSFER_DIMENSION, type TRANSFER_LAYER } from "./fixtures.ts"

export function stageModel(stage: "donor" | "recipient") {
  const id = stage === "donor" ? TRANSFER_DONOR : TRANSFER_RECIPIENT
  const model = MODELS.find((candidate) => candidate.id === id)
  if (!model) throw new Error(`Missing pinned ${stage} model ${id}.`)
  return model
}

export type GapScore = { high: number; low: number; gap: number }
export type SignedScore = { positive: GapScore; negative: GapScore; effect: number }
export type TransferScores = { baseline: GapScore; native: SignedScore; mapped: SignedScore; shuffled: SignedScore }
export type TransferItem = HeldOutStory & {
  tokens: { high: number; low: number }
  scores: TransferScores
}

type ModelRevision = { id: string; revision: string }

export const TRANSFER_METHOD = {
  anchors: "Unsteered output residual at the final content token of each fixed calibration snippet.",
  fit: "Centered partial Procrustes; Frobenius recipient/donor scale. Shuffled control pairs donor i with recipient (i+1) mod n.",
  intervention: "One residual addition at the stated zero-based layer; prefill all but the last prefix token unsteered, then score the future at +add and -add.",
  precision: "mappedNorm is the L2 norm of the mapped addition at the model's Float16 input precision; no rescaling is applied.",
  metric: "gap = mean log P(high tokens) - mean log P(low tokens), in nats/token. effect = (gap(+add) - gap(-add))/2. Items have equal weight.",
} as const

export type TransferReport = {
  method: typeof TRANSFER_METHOD
  donor: ModelRevision
  recipient: ModelRevision
  dimension: typeof TRANSFER_DIMENSION
  layer: typeof TRANSFER_LAYER
  calibration: readonly string[]
  items: TransferItem[]
  aggregate: TransferScores
  rank: number
  scale: number
  mappedNorm: number
}

export type FitResult = { mapped: number[]; shuffled: number[]; rank: number; scale: number }

export type WorkerRequest = { type: "donor" } | { type: "recipient" } | ({ type: "score" } & Pick<FitResult, "mapped" | "shuffled">)
export type WorkerReply =
  | { type: "progress"; text: string }
  | { type: "error"; message: string }
  | { type: "donor"; rows: number[][]; direction: number[] }
  | { type: "recipient"; rows: number[][] }
  | { type: "score"; items: TransferItem[] }

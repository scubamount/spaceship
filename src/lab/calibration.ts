import type { Engine } from "../engine/model.ts"
import { CALIBRATION, TRANSFER_LAYER } from "./fixtures.ts"

const ANCHOR_BATCH = 4

/** Read [batch, sequence, hidden] at each row's own last content token, never at the padding. */
export function lastContentRows(residual: Float16Array, lengths: number[], stride: number, hidden: number): number[][] {
  if (residual.length !== lengths.length * stride * hidden) throw new Error("Unexpected calibration residual shape.")
  return lengths.map((length, row) => {
    const end = (row * stride + length) * hidden
    const state = Array.from(residual.subarray(end - hidden, end))
    if (!state.every(Number.isFinite)) throw new Error("Non-finite calibration residual.")
    return state
  })
}

export async function captureAnchors(engine: Engine, progress: (text: string) => void): Promise<number[][]> {
  const rows: number[][] = []
  for (let i = 0; i < CALIBRATION.length; i += ANCHOR_BATCH) {
    // storyTokens appends the content to the reply prompt, with no EOS or turn delimiter.
    const batch = CALIBRATION.slice(i, i + ANCHOR_BATCH).map((text) => engine.storyTokens(text).ids)
    const lengths = batch.map((tokens) => tokens.length)
    const stride = Math.max(...lengths)
    const padded = batch.map((tokens) => tokens.concat(Array<number>(stride - tokens.length).fill(tokens.at(-1)!)))
    const { residuals } = await engine.forward(padded, { residuals: true })
    rows.push(...lastContentRows(residuals[TRANSFER_LAYER], lengths, stride, engine.hidden))
    progress(`${engine.name}: captured ${rows.length}/${CALIBRATION.length} public anchors.`)
  }
  return rows
}

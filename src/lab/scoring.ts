import type { Engine } from "../engine/model.ts"
import { TRANSFER_LAYER, type HeldOutStory } from "./fixtures.ts"
import type { GapScore, SignedScore, TransferItem, TransferScores } from "./transfer-protocol.ts"

// Bounds the [1, continuation tokens, vocabulary] log-probability calculation on a browser GPU.
const MAX_CONTINUATION_TOKENS = 24

type Additions = { native: Float32Array; mapped: Float32Array; shuffled: Float32Array }

function suffix(prefix: number[], whole: number[]) {
  if (whole.length <= prefix.length || prefix.some((id, i) => id !== whole[i])) {
    throw new Error("A held-out continuation is empty or tokenization changes the shared story prefix.")
  }
  const length = whole.length - prefix.length
  if (length > MAX_CONTINUATION_TOKENS) throw new Error(`Held-out continuation exceeds ${MAX_CONTINUATION_TOKENS} tokens; not truncating a score.`)
  return whole.slice(prefix.length)
}

/** Exactly Lime's generation boundary: prefill all but the last prefix token unsteered. Its logits predict the first future token. */
export function continuationPass(prefix: number[], fullHigh: number[], fullLow: number[]) {
  function candidate(whole: number[]) {
    const targets = suffix(prefix, whole)
    return { targets, inputs: [prefix.at(-1)!, ...targets.slice(0, -1)] }
  }
  return { prefill: prefix.slice(0, -1), high: candidate(fullHigh), low: candidate(fullLow) }
}

function gap(high: number, low: number): GapScore {
  return { high, low, gap: high - low }
}

function signed(positive: GapScore, negative: GapScore): SignedScore {
  return { positive, negative, effect: (positive.gap - negative.gap) / 2 }
}

export async function scoreStories(engine: Engine, stories: readonly HeldOutStory[], additions: Additions, progress: (text: string) => void) {
  const controls = (["native", "mapped", "shuffled"] as const).map((name) => {
    const positive = additions[name]
    return { name, positive, negative: positive.map((x) => -x) }
  })
  const items: TransferItem[] = []
  for (const item of stories) {
    progress(`${engine.name}: scoring held-out story ${items.length + 1}/${stories.length} (${item.id}).`)
    const ids = (text: string) => engine.storyTokens(text).ids
    // Tokenize the entire concatenation; a BPE token spanning the split must not be silently scored as a future token.
    const pass = continuationPass(ids(item.story), ids(item.story + item.high), ids(item.story + item.low))
    const prefix = engine.emptyCache(1)
    try {
      await engine.forward([pass.prefill], { cache: prefix })
      const baseline = await measure("baseline")
      const signs: SignedScore[] = []
      for (const { name, positive, negative } of controls) {
        signs.push(signed(await measure(`${name} +1`, positive), await measure(`${name} -1`, negative)))
      }
      const [native, mapped, shuffled] = signs
      items.push({ ...item, tokens: { high: pass.high.targets.length, low: pass.low.targets.length }, scores: { baseline, native, mapped, shuffled } })
    } finally {
      engine.release(prefix)
    }

    async function measure(condition: string, add?: Float32Array) {
      const steer = add && { [TRANSFER_LAYER]: [add] }
      // Qwen's GroupQueryAttention requires batch=1 when multiple input tokens follow a cached prefix.
      // Both candidates start from exactly the same unsteered cache and consume only their true target tokens.
      return gap(await scoreCandidate("high"), await scoreCandidate("low"))

      async function scoreCandidate(pole: "high" | "low") {
        const { inputs, targets } = pass[pole]
        const label = `${engine.name}: ${item.id}, ${condition}, ${pole} continuation (${targets.length} tokens)`
        progress(label)
        let cache: typeof prefix | undefined
        try {
          cache = await engine.forkCache(prefix, 1)
          const { scored } = await engine.forward([inputs], { cache, targets: [targets], steer })
          if (scored?.length !== targets.length) throw new Error("Unexpected continuation score shape.")
          const total = scored.reduce((sum, value) => sum + value, 0)
          if (!Number.isFinite(total)) throw new Error("Non-finite model log-probability.")
          return total / targets.length
        } catch (cause) {
          throw new Error(`${label}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
        } finally {
          if (cache) engine.release(cache)
        }
      }
    }
  }
  return items
}

/** First average tokens within each continuation, then give each held-out item equal weight. */
export function aggregateScores(items: TransferItem[]): TransferScores {
  function average(of: (s: TransferScores) => GapScore) {
    let high = 0
    let low = 0
    for (const { scores } of items) {
      const score = of(scores)
      high += score.high
      low += score.low
    }
    return gap(high / items.length, low / items.length)
  }
  const control = (key: keyof Additions) => signed(average((s) => s[key].positive), average((s) => s[key].negative))
  return { baseline: average((s) => s.baseline), native: control("native"), mapped: control("mapped"), shuffled: control("shuffled") }
}

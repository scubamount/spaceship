import assert from "node:assert/strict"
import test from "node:test"
import { lastContentRows } from "./calibration.ts"
import { TRANSFER_LAYER } from "./fixtures.ts"
import { aggregateScores, continuationPass, scoreStories } from "./scoring.ts"

test("unpadded anchor ends come from their own batch row, not a neighboring row or padding", () => {
  // [2 rows, 3 positions, width 2]; the first row ends at the second position.
  const packed = Float32Array.of(1, 2, 3, 4, -9, -9, 11, 12, 13, 14, 15, 16)
  assert.deepEqual(lastContentRows(packed, [2, 3], 3, 2), [[3, 4], [15, 16]])
})

test("a BPE token crossing the story split is rejected, not attributed to a continuation", () => {
  assert.throws(() => continuationPass([1, 2], [1, 20, 3], [1, 2, 4]), /tokenization changes/)
})

// A five-token causal distribution whose next-token odds depend on the entire prior sequence and any earlier intervention.
// The reference recomputes each target from scratch; the scorer must obtain the same result using legal Qwen cache shapes.
const vocabulary = [0, 1, 2, 3, 4]
const prefix = [0, 1, 2]
const high = [4, 4]
const low = [1, 1, 1, 1]
const advance = (state, input, add) => state / 2 + (input - 2) / 8 + add
function logProbability(state, target) {
  return target * state - Math.log(vocabulary.reduce((z, token) => z + Math.exp(token * state), 0))
}

function directMean(tokens, add) {
  let sum = 0
  for (let i = 0; i < tokens.length; i++) {
    const history = [...prefix, ...tokens.slice(0, i)]
    const state = history.reduce((s, input, j) => advance(s, input, j < prefix.length - 1 ? 0 : add), 0)
    sum += logProbability(state, tokens[i])
  }
  return sum / tokens.length
}

const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-5, `${label}: expected ${expected}, got ${actual}`)

test("future-only signed means match a causal oracle that rejects cached multirow, multitoken Qwen attention", async () => {
  const item = { id: "example", story: "prefix", high: " high", low: " low" }
  const tokenized = new Map([[item.story, prefix], [item.story + item.high, [...prefix, ...high]], [item.story + item.low, [...prefix, ...low]]])
  const engine = {
    name: "five-token oracle",
    storyTokens(text) { return { ids: tokenized.get(text) } },
    emptyCache: (rows) => ({ states: Array(rows).fill(0), length: 0 }),
    forkCache: (cache, rows) => ({ states: Array(rows).fill(cache.states[0]), length: cache.length }),
    release(cache) { cache.states.length = 0 },
    async forward(rows, { cache, steer, targets }) {
      if (cache.length && rows.length > 1 && rows[0].length > 1) {
        throw new Error("Qwen GroupQueryAttention: batch_size must be 1 when sequence_length > 1 and past context is given.")
      }
      const values = []
      rows.forEach((row, r) => {
        const additions = steer?.[TRANSFER_LAYER]
        const add = additions?.[r % additions.length][0] ?? 0
        row.forEach((input, t) => {
          cache.states[r] = advance(cache.states[r], input, add)
          if (targets) values.push(logProbability(cache.states[r], targets[r][t]))
        })
      })
      cache.length += rows[0].length
      return { scored: Float32Array.from(values) }
    },
  }
  const vector = (x) => Float32Array.of(x)
  const [result] = await scoreStories(engine, [item], { native: vector(0.3), mapped: vector(0), shuffled: vector(-0.3) }, () => { })
  assert.deepEqual(result.tokens, { high: high.length, low: low.length })
  const scores = result.scores
  const check = (s, add, label) => {
    close(s.high, directMean(high, add), `${label}/high`)
    close(s.low, directMean(low, add), `${label}/low`)
    close(s.gap, directMean(high, add) - directMean(low, add), `${label}/gap`)
  }
  check(scores.baseline, 0, "baseline")
  for (const [name, add] of [["native", 0.3], ["mapped", 0], ["shuffled", -0.3]]) {
    const s = scores[name]
    check(s.positive, add, `${name} +1`)
    check(s.negative, -add, `${name} -1`)
    close(s.effect, (s.positive.gap - s.negative.gap) / 2, `${name} effect`)
  }
  assert.ok(scores.native.effect > 0)
  assert.equal(scores.mapped.effect, 0)
  assert.ok(scores.shuffled.effect < 0)
  const reversed = { ...item, high: item.low, low: item.high }
  const [other] = await scoreStories(engine, [reversed], { native: vector(0.3), mapped: vector(0), shuffled: vector(-0.3) }, () => { })
  close(aggregateScores([result, other]).native.effect, 0, "reversed pair aggregate")
})

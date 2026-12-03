import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"
import { realization } from "../src/engine/analysis.ts"
import { createHost } from "../src/engine/host.ts"
import { MODELS } from "../src/engine/models.ts"
import { findVectors, measureTensionWitness } from "../src/engine/steering.ts"
import { loadTensionPreset, saveTensionPreset } from "../src/engine/transfer-preset.ts"
import { TRANSFER_DIMENSION, TRANSFER_DONOR, TRANSFER_LAYER, TRANSFER_RECIPIENT } from "../src/lab/fixtures.ts"
import { CATALOG } from "../src/text/dimension.ts"
import { modeOf, reloadAs } from "../src/text/live-mode.ts"

const recipient = MODELS.find(({ id }) => id === TRANSFER_RECIPIENT)
const donor = MODELS.find(({ id }) => id === TRANSFER_DONOR)
const tension = CATALOG.find(({ name }) => name === TRANSFER_DIMENSION)
const pace = CATALOG.find(({ name }) => name === "pace")

test("a saved push crosses page/worker URL bases; bad saves, damaged bytes and stale pins cannot activate", async (t) => {
  const storage = cacheFixture(t)
  const mapped = new Array(recipient.hidden).fill(0)
  mapped[0] = 0.3125
  await saveTensionPreset(mapped)
  storage.base = "https://example.test/spaceship/assets/worker.js"
  const [key] = storage.entries.keys()
  const original = storage.entries.get(key)
  const check = async () => assert.deepEqual((await loadTensionPreset(recipient)).mapped, Float32Array.from(mapped))
  await check()
  await assert.rejects(loadTensionPreset(donor), /requires/)
  for (const value of [NaN, Infinity, "1", 1e20, 1e-25, 0]) {
    const invalid = mapped.with(0, value)
    await assert.rejects(saveTensionPreset(invalid), /tension preset/)
  }
  await assert.rejects(saveTensionPreset(mapped.slice(1)), /values/)
  await check()
  storage.entries.set(key, new Response("{}", { headers: original.headers }))
  await assert.rejects(loadTensionPreset(recipient), /corrupt/)
  // These are complete, checksummed assets, not random bit flips: the schema and both model pins must still be checked.
  for (const [path, replacement] of [
    [["version"], 0],
    [["dimension"], "pace"],
    [["layer"], TRANSFER_LAYER + 1],
    [["donor", "id"], "another"],
    [["donor", "revision"], "old"],
    [["donor", "hidden"], 1],
    [["recipient", "id"], "another"],
    [["recipient", "revision"], "old"],
    [["recipient", "hidden"], 1],
    [["mapped"], [1]],
    [["mapped", 0], null],
    [["mapped", 0], 0],
  ]) {
    const asset = await original.clone().json()
    const target = path.length === 1 ? asset : asset[path[0]]
    target[path.at(-1)] = replacement
    const text = JSON.stringify(asset)
    const headers = new Headers(original.headers)
    headers.set("X-Spaceship-Preset-SHA256", createHash("sha256").update(text).digest("hex"))
    storage.entries.set(key, new Response(text, { headers }))
    await assert.rejects(loadTensionPreset(recipient), /format|pinned models|values|nonnumeric|zero/, path.join("."))
  }
})

test("the worker rejects a missing preset or wrong recipient before fetching; an ordinary load does not require a preset", async (t) => {
  cacheFixture(t)
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("network disabled in test")
  })
  const host = createHost()
  const load = (body) => Array.fromAsync(host.answer("load", body, new AbortController().signal))
  await assert.rejects(load({ model: donor.id, transferredTension: true }), /requires/)
  await assert.rejects(load({ model: recipient.id, transferredTension: true }), /no transferred tension preset/)
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(Array.fromAsync(host.answer("layers", {}, new AbortController().signal)), /no model loaded/)
  await assert.rejects(load({ model: recipient.id }), /network disabled in test/)
})

test("leaving the transferred cockpit cannot carry the opt-in into the next ordinary local launch", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "location")
  const location = {
    href: "https://example.test/spaceship/?local=true&plato=tension&keep=1#panel",
    assign(url) {
      this.href = url.href
    },
  }
  Object.defineProperty(globalThis, "location", { configurable: true, value: location })
  t.after(() => (original ? Object.defineProperty(globalThis, "location", original) : delete globalThis.location))
  reloadAs("sim")
  assert.equal(modeOf(new URL(location.href)), "sim")
  assert.equal(location.href, "https://example.test/spaceship/?keep=1#panel")
  reloadAs("local")
  const next = new URL(location.href)
  assert.equal(modeOf(next), "local")
  assert.equal(next.searchParams.has("plato"), false)
})

test("a rotated full-strength CAA push follows the signed cockpit knob, menu and realization without gaining twice", async (t) => {
  cacheFixture(t)
  const { engine, probes } = residualFixture()
  const fresh = (_recipe, make) => make()
  const high = { dimension: tension, position: 1, strength: 1 }
  const donorVectors = await findVectors({ ...engine, id: donor.id }, fresh)
  const donorPush = (await donorVectors.residualAdds([high]))[TRANSFER_LAYER]
  // Known fixture: residual (3,4) gives native full strength 0.12 * 5, along coordinate 0.
  assert.ok(Math.abs(donorPush[0] - 0.6) < 1e-6)
  assert.equal(donorPush[1], 0)
  const mapped = new Array(engine.hidden).fill(0)
  mapped[1] = donorPush[0] * 2 // prescribed quarter-turn and scale, not evidence about either live model
  await saveTensionPreset(mapped)
  const preset = await loadTensionPreset(recipient)
  await assert.rejects(findVectors({ ...engine, steerLayers: [7, 9] }, fresh, preset), /layer and width/)
  const vectors = await findVectors(engine, fresh, preset)
  for (const [position, strength, amount] of [
    [1, 1, 1],
    [0, 1, -1],
    [0.75, 0.5, 0.25],
    [0.25, 0.5, -0.25],
    [0.5, 1, 0],
    [1, 0, 0],
  ]) {
    const push = await vectors.residualAdds([{ dimension: tension, position, strength }])
    for (const layer of engine.steerLayers) checkLayer(push[layer], layer, amount)
  }
  const native = await findVectors(engine, fresh)
  const ordinary = await native.residualAdds([high])
  const other = { ...high, dimension: pace }
  const nativePace = await native.residualAdds([other])
  const mixed = await vectors.residualAdds([other, high])
  for (const layer of engine.steerLayers) {
    assert.ok(Math.abs(ordinary[layer][0] - 0.6) < 1e-6)
    assert.ok(Math.abs(nativePace[layer][2] - 0.6) < 1e-6)
    assert.deepEqual(
      mixed[layer],
      nativePace[layer].map((value, i) => value + (layer === TRANSFER_LAYER ? mapped[i] : 0)),
    )
  }
  await vectors.menu(
    "A short passage",
    CATALOG.filter(({ name }) => name !== tension.name),
    1,
  )
  const menu = probes.pop()
  await realization(engine, vectors, { context: "", sentences: ["A short passage"], asked: [0], setting: { dimension: tension, position: 0 } })
  const lowRead = probes.pop()
  for (const layer of engine.steerLayers) {
    checkLayer(menu[layer][0], layer, 1)
    checkLayer(menu[layer][1], layer, -1)
    checkLayer(lowRead[layer][0], layer, -1)
    checkLayer(lowRead[layer][1], layer, 1)
  }
  const resolution = CATALOG.find(({ name }) => name === "resolution")
  const taken = CATALOG.filter((dimension) => ![tension, pace, resolution].includes(dimension))
  // The probe's logits respond more to pace than resolution and not at all to tension.
  assert.deepEqual(await native.menu("A short passage", taken, 2), [pace, resolution])
  assert.deepEqual(await vectors.menu("A short passage", taken, 2), [pace, tension])
  assert.deepEqual(await vectors.menu("A short passage", [...taken, tension], 2), [pace, resolution])
  assert.deepEqual(await vectors.menu("A short passage", taken, 1), [tension])
  assert.deepEqual(await vectors.menu("A short passage", taken, 0), [])
  function checkLayer(actual, layer, sign) {
    assert.equal(actual.length, mapped.length)
    assert.ok(
      actual.every((value, i) => value === (layer === TRANSFER_LAYER ? Math.fround(sign * mapped[i]) : 0)),
      `layer ${layer}, amount ${sign}`,
    )
  }
})

test("the launch witness reads three observed last-token residuals in one batch, including a quantization-null response", async () => {
  const { engine } = residualFixture()
  const h = engine.hidden
  const mapped = new Float32Array(h)
  mapped.set([3, 4])
  const preset = { layer: TRANSFER_LAYER, mapped }
  const vectors = await findVectors(engine, (_recipe, make) => make(), preset)
  // Deliberately not the requested +1/-1: dot((5,0), (3,4))/25 = .6; dot((0,-2.5), (3,4))/25 = -.4.
  let observed = new Float16Array(6 * h)
  observed.set([13, 20], h)
  observed.set([8, 17.5], 3 * h)
  observed.set([8, 20], 5 * h)
  let calls = 0
  const readout = {
    ...engine,
    encode: () => [11, 22],
    async forward(rows, { steer, residuals }) {
      calls++
      assert.deepEqual(rows, [
        [11, 22],
        [11, 22],
        [11, 22],
      ])
      assert.equal(residuals, true)
      for (const at of engine.steerLayers) {
        assert.equal(steer[at].length, 3)
        for (const [row, amount] of [1, -1, 0].entries())
          assert.ok(steer[at][row].every((value, i) => value === (at === TRANSFER_LAYER ? mapped[i] * amount : 0)))
      }
      return { residuals: { [TRANSFER_LAYER]: observed } }
    },
  }
  assert.deepEqual(await measureTensionWitness(readout, vectors, preset), { positive: 0.6, negative: -0.4 })
  assert.equal(calls, 1)
  observed.fill(32)
  assert.deepEqual(await measureTensionWitness(readout, vectors, preset), { positive: 0, negative: 0 })
  observed = observed.subarray(0, observed.length - 1)
  await assert.rejects(measureTensionWitness(readout, vectors, preset), /residual shape/)
})

// Node lacks CacheStorage. Resolve keys against each caller's URL as the browser does; use real Response bodies and Web Crypto in the preset implementation.
function cacheFixture(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "caches")
  const storage = { base: "https://example.test/spaceship/transfer.html", entries: new Map() }
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      open: async (name) => {
        const key = (url) => `${name} ${new URL(url, storage.base).href}`
        return { put: async (url, response) => storage.entries.set(key(url), response.clone()), match: async (url) => storage.entries.get(key(url))?.clone() }
      },
    },
  })
  t.after(() => (original ? Object.defineProperty(globalThis, "caches", original) : delete globalThis.caches))
  return storage
}

// Deterministic residual readouts only. CAA extraction, caching, knob geometry, gain, menu probing and realization use their production implementations.
function residualFixture() {
  const probes = []
  const hidden = recipient.hidden
  const steerLayers = [TRANSFER_LAYER - 1, TRANSFER_LAYER, TRANSFER_LAYER + 1]
  const engine = {
    id: recipient.id,
    hidden,
    steerLayers,
    storyTokens(_text, system = "") {
      const poles = ["extremely strained", "extremely relaxed", "extremely expanded", "extremely compressed", "extremely answered", "extremely open question"]
      const tag = poles.findIndex((pole) => system.includes(pole)) + 1
      return { ids: Array(6).fill(tag), spans: Array.from({ length: 6 }, (_, i) => ({ start: i, end: i + 1 })) }
    },
    emptyCache: () => ({}),
    forkCache: async () => ({}),
    release() {},
    async forward(rows, { residuals, steer, targets }) {
      if (residuals) {
        const values = new Float16Array(rows.length * rows[0].length * hidden)
        rows.forEach((row, r) =>
          row.forEach((tag, c) => {
            const at = (r * row.length + c) * hidden
            values[at] = tag === 1 ? 5 : tag === 2 ? 1 : 3
            values[at + 1] = 4
            values[at + 2] = tag === 3 ? 1 : tag === 4 ? -1 : 0
            values[at + 3] = tag === 5 ? 1 : tag === 6 ? -1 : 0
          }),
        )
        return { residuals: Object.fromEntries(steerLayers.map((layer) => [layer, values])) }
      }
      if (steer) probes.push(steer)
      const logits = rows.map((_, i) => Float32Array.of(steer ? 2 * steer[TRANSFER_LAYER][i][2] + steer[TRANSFER_LAYER][i][3] : 0, 0))
      return { logits, scored: targets && new Float32Array(rows.length * rows[0].length) }
    },
  }
  return { engine, probes }
}

import { TRANSFER_DIMENSION, TRANSFER_DONOR, TRANSFER_LAYER, TRANSFER_RECIPIENT } from "../lab/fixtures.ts"
import { MODELS, type Model } from "./models.ts"

const CACHE = "spaceship-transfer-presets"
const KEY = "/spaceship/transfer-presets/tension"
const CHECKSUM = "X-Spaceship-Preset-SHA256"

/** The mapped direction is already the full positive push, in recipient residual units. */
export type TensionPreset = { layer: typeof TRANSFER_LAYER; mapped: Float32Array }

/** Called by the lab only when explicitly saving a measured fit. */
export async function saveTensionPreset(mapped: number[]): Promise<void> {
  const format = expectedFormat()
  validateVector(mapped, format.recipient.hidden)
  const bytes = new TextEncoder().encode(JSON.stringify({ ...format, mapped }))
  const cache = await openCache()
  await cache.put(KEY, new Response(bytes, { headers: { "Content-Type": "application/json", [CHECKSUM]: await checksum(bytes) } }))
}

/** Runs before the opt-in cockpit fetches a model. This asset is local, never a network fallback. */
export async function loadTensionPreset(model: Model): Promise<TensionPreset> {
  const format = expectedFormat()
  if (!samePin(model, format.recipient)) throw new Error(`the transferred tension preset requires ${TRANSFER_RECIPIENT}`)
  const response = await (await openCache()).match(KEY)
  if (!response) throw new Error("no transferred tension preset is saved; fit and save it in the lab first")
  let asset: (Partial<typeof format> & { mapped?: unknown }) | null
  try {
    const bytes = await response.arrayBuffer()
    if (!response.ok || response.headers.get(CHECKSUM) !== (await checksum(bytes))) throw new Error("preset checksum mismatch")
    asset = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
  } catch (cause) {
    throw new Error("the saved tension preset is corrupt; fit and save it again in the lab", { cause })
  }
  if (asset?.version !== format.version) throw new Error("unsupported tension preset format; fit and save it again in the lab")
  if (
    asset.dimension !== format.dimension ||
    asset.layer !== format.layer ||
    !samePin(asset.donor, format.donor) ||
    !samePin(asset.recipient, format.recipient)
  )
    throw new Error("the saved tension preset does not match the pinned models, layer, or dimension; fit and save it again in the lab")
  validateVector(asset.mapped, format.recipient.hidden)
  return { layer: format.layer, mapped: Float32Array.from(asset.mapped) }
}

type Pin = Pick<Model, "id" | "revision" | "hidden">

function expectedFormat() {
  function pin(id: string): Pin {
    const model = MODELS.find((candidate) => candidate.id === id)
    if (!model) throw new Error(`no model pin for ${id}`)
    return { id, revision: model.revision, hidden: model.hidden }
  }
  return { version: 1, dimension: TRANSFER_DIMENSION, layer: TRANSFER_LAYER, donor: pin(TRANSFER_DONOR), recipient: pin(TRANSFER_RECIPIENT) } as const
}

function samePin(actual: Pin | undefined, expected: Pin) {
  return actual?.id === expected.id && actual.revision === expected.revision && actual.hidden === expected.hidden
}

function validateVector(mapped: unknown, width: number): asserts mapped is number[] {
  if (!Array.isArray(mapped) || mapped.length !== width) throw new Error(`the tension preset must have ${width} values`)
  let nonzero = false
  for (const value of mapped) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("the tension preset contains a nonfinite or nonnumeric value")
    // The engine accumulates Float32 pushes and passes them to a Float16 ONNX input.
    const half = Math.f16round(Math.fround(value))
    if (!Number.isFinite(half)) throw new Error("the tension preset exceeds the model's Float16 range")
    if (half !== 0) nonzero = true
  }
  if (!nonzero) throw new Error("the tension preset is zero at the model's Float16 precision")
}

function openCache() {
  if (typeof caches === "undefined") throw new Error("saving or loading a tension preset requires Cache Storage (use HTTPS or localhost)")
  return caches.open(CACHE)
}

async function checksum(bytes: BufferSource) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

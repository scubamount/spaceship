import * as ort from "onnxruntime-web/webgpu"
import { loadEngine, type Engine } from "../engine/model.ts"
import { fetchModel, kept, type Model } from "../engine/models.ts"
import { captureAnchors } from "./calibration.ts"
import { HELD_OUT, TRANSFER_DIMENSION, TRANSFER_LAYER } from "./fixtures.ts"
import { scoreStories } from "./scoring.ts"
import { stageModel, type WorkerReply, type WorkerRequest } from "./transfer-protocol.ts"

// Match the existing local worker: use the installed package's own WASM version, without requiring cross-origin isolation.
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`
ort.env.wasm.numThreads = 1

let recipient: { engine: Engine; model: Model } | undefined

addEventListener("message", async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === "score") {
      if (!recipient) throw new Error("No calibrated recipient is loaded.")
      const { engine, model } = recipient
      const native = await nativeTension(engine, model)
      const items = await scoreStories(engine, HELD_OUT, { native, mapped: Float32Array.from(data.mapped), shuffled: Float32Array.from(data.shuffled) }, progress)
      reply({ type: "score", items })
      return
    }
    await requireGPU()
    const model = stageModel(data.type)
    progress(`${model.name}: reading pinned model files from cache or Hugging Face.`)
    let last = -Infinity
    const files = await fetchModel(model, (done) => {
      const now = performance.now()
      if (now - last < 500) return
      last = now
      progress(`${model.name}: downloaded ${(done / 1e6).toFixed(0)} / ${(model.size / 1e6).toFixed(0)} MB.`)
    })
    progress(`${model.name}: opening the model on WebGPU.`)
    const engine = await loadEngine(model, files)
    if (!engine.steerLayers.includes(TRANSFER_LAYER)) throw new Error(`${model.name} has no instrumented layer ${TRANSFER_LAYER}.`)
    const rows = await captureAnchors(engine, progress)
    if (data.type === "donor") {
      reply({ type: "donor", rows, direction: Array.from(await nativeTension(engine, model)) })
    } else {
      recipient = { engine, model }
      reply({ type: "recipient", rows })
    }
  } catch (error) {
    reply({ type: "error", message: error instanceof Error ? error.message : String(error) })
  }
})

async function requireGPU() {
  if (!isSecureContext) throw new Error("WebGPU needs a secure context. Open the local host on localhost or HTTPS.")
  if (!("gpu" in navigator) || !("Float16Array" in globalThis)) throw new Error("This experiment needs WebGPU and JavaScript Float16Array support.")
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) throw new Error("No WebGPU adapter is available. No model was downloaded for this stage.")
  if (!adapter.features.has("shader-f16")) throw new Error("The GPU does not support shader-f16, which these pinned models require.")
}

async function nativeTension(engine: Engine, model: Model) {
  progress(`${model.name}: preparing Lime's native layer-${TRANSFER_LAYER} tension push.`)
  // The generation dependency of steering uses Float16Array at module initialization; import only after the capability check.
  const { findVectors, GENERIC } = await import("../engine/steering.ts")
  const tension = GENERIC.find((axis) => axis.name === TRANSFER_DIMENSION && axis.kind === "scale")
  if (!tension) throw new Error("Lime's native tension scale is unavailable.")
  const vectors = await findVectors(engine, (recipe, make) => kept(model, recipe, make))
  const add = vectors.push((await vectors.directionsOf(tension)).high, 1)[TRANSFER_LAYER]
  if (!add.every(Number.isFinite)) throw new Error(`Non-finite native tension addition for ${model.name}.`)
  return add
}

function reply(message: WorkerReply) {
  postMessage(message)
}

function progress(text: string) {
  reply({ type: "progress", text })
}

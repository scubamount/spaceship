import { CALIBRATION, TRANSFER_DIMENSION, TRANSFER_LAYER } from "./fixtures.ts"
import { aggregateScores } from "./scoring.ts"
import { stageModel, TRANSFER_METHOD, type FitResult, type TransferReport, type WorkerReply, type WorkerRequest } from "./transfer-protocol.ts"

export type { TransferReport }
export type TransferResult = { report: TransferReport; mapped: number[] }

type Call = <R extends WorkerRequest>(request: R) => Promise<Extract<WorkerReply, { type: R["type"] }>>
let running = false

/** Explicit entry point only: importing the lab does not open a worker, request an adapter, or fetch weights. */
export async function runTransfer(onProgress: (text: string) => void, signal: AbortSignal): Promise<TransferResult> {
  signal.throwIfAborted()
  if (running) throw new Error("A transfer experiment is already running in this page.")
  running = true
  try {
    const donor = stageModel("donor")
    const recipient = stageModel("recipient")
    const source = await withWorker(onProgress, signal, (call) => call({ type: "donor" }))
    // withWorker has terminated the donor before a recipient worker is even constructed.
    return await withWorker(onProgress, signal, async (call, stageSignal) => {
      const target = await call({ type: "recipient" })
      onProgress("Fitting the matched and shuffled maps on public anchor states at the local endpoint.")
      const { mapped, shuffled, rank, scale } = await fit(source.rows, target.rows, source.direction, recipient.hidden, stageSignal)
      const { items } = await call({ type: "score", mapped, shuffled })
      return {
        report: {
          method: TRANSFER_METHOD,
          donor: { id: donor.id, revision: donor.revision },
          recipient: { id: recipient.id, revision: recipient.revision },
          dimension: TRANSFER_DIMENSION,
          layer: TRANSFER_LAYER,
          calibration: CALIBRATION,
          items,
          aggregate: aggregateScores(items),
          rank,
          scale,
          mappedNorm: Math.sqrt(mapped.reduce((sum, x) => sum + appliedValue(x) ** 2, 0)),
        },
        mapped,
      }
    })
  } finally {
    running = false
  }
}

/** A worker owns a whole model, including its WebGPU resources. Cancellation interrupts even initialization and in-flight inference. */
async function withWorker<T>(progress: (text: string) => void, signal: AbortSignal, run: (call: Call, stageSignal: AbortSignal) => Promise<T>) {
  signal.throwIfAborted()
  const worker = new Worker(new URL("./transfer.worker.ts", import.meta.url), { type: "module" })
  const stage = new AbortController()
  const cancel = () => stage.abort(signal.reason)
  signal.addEventListener("abort", cancel, { once: true })
  worker.onerror = (event) => {
    event.preventDefault()
    stage.abort(new Error(event.message || "The model worker failed to load."))
  }
  worker.onmessageerror = () => stage.abort(new Error("Could not decode a model worker reply."))
  try {
    const result = await run(call, stage.signal)
    stage.signal.throwIfAborted()
    return result
  } finally {
    signal.removeEventListener("abort", cancel)
    worker.terminate()
  }

  async function call<R extends WorkerRequest>(request: R) {
    stage.signal.throwIfAborted()
    type Reply = Extract<WorkerReply, { type: R["type"] }>
    const { promise, resolve, reject } = Promise.withResolvers<Reply>()
    const abort = () => reject(stage.signal.reason)
    stage.signal.addEventListener("abort", abort, { once: true })
    try {
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.type === "progress") {
          try {
            progress(data.text)
          } catch (error) {
            reject(error)
          }
        } else if (data.type === "error") reject(new Error(data.message))
        else if (data.type !== request.type) reject(new Error(`Unexpected ${data.type} reply to ${request.type}.`))
        else resolve(data as Reply)
      }
      worker.postMessage(request)
      return await promise
    } finally {
      stage.signal.removeEventListener("abort", abort)
      worker.onmessage = null
    }
  }
}

async function fit(donor: number[][], recipient: number[][], direction: number[], width: number, signal: AbortSignal): Promise<FitResult> {
  const response = await fetch("/api/transfer/fit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    mode: "same-origin",
    redirect: "error",
    credentials: "omit",
    signal,
    body: JSON.stringify({ donor, recipient, direction }),
  })
  const json = response.headers.get("content-type")?.includes("application/json")
  if (!response.ok || !json) {
    const detail = json ? (await response.text()).slice(0, 300) : "Start the local transfer server; a static page alone cannot fit a map."
    throw new Error(`Transfer fit failed (HTTP ${response.status}): ${detail}`)
  }
  const result = await response.json()
  const { mapped, shuffled, rank, scale } = result ?? {}
  if (!Number.isInteger(rank) || rank < 1 || rank >= donor.length || !Number.isFinite(scale) || scale <= 0) {
    throw new Error("Invalid supported rank or positive scale from transfer fit.")
  }
  // The graph consumes residual additions as float16. A true null projection stays zero and is scored, not normalized or replaced.
  const usable = (vector: unknown): vector is number[] =>
    Array.isArray(vector) && vector.length === width && vector.every((v) => typeof v === "number" && Number.isFinite(appliedValue(v)))
  if (!usable(mapped) || !usable(shuffled)) throw new Error(`Fit did not return two finite, representable vectors of recipient width ${width}.`)
  return { mapped, shuffled, rank, scale }
}

// The scorer and the cockpit take Float32 additions; the graph's steering input rounds those to Float16.
function appliedValue(x: number) {
  return Math.f16round(Math.fround(x))
}

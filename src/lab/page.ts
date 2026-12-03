import { $, downloadJson } from "../dom.ts"
import { saveTensionPreset } from "../engine/transfer-preset.ts"
import { runTransfer, type TransferResult } from "./experiment.ts"

const check = $<HTMLButtonElement>("#check-fit")
const run = $<HTMLButtonElement>("#run")
const cancel = $<HTMLButtonElement>("#cancel")
const apply = $<HTMLButtonElement>("#apply")
const fitStatus = $<HTMLOutputElement>("#fit-status")
const runStatus = $<HTMLOutputElement>("#run-status")
const applyStatus = $<HTMLOutputElement>("#apply-status")
let active: AbortController | undefined
let result: TransferResult | undefined

const message = (error: unknown) => error instanceof Error ? error.message : String(error)
function status(field: HTMLOutputElement, state: string, text: string) {
  field.value = text
  field.dataset.state = state
}

// The same preflight protects the expensive path when only the static site is running.
async function checkService(signal: AbortSignal) {
  status(fitStatus, "running", "Checking the Rust fit route…")
  try {
    const donor = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    const response = await fetch("/api/transfer/fit", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ donor, recipient: donor.map(([x, y]) => [7 - 2 * y, 2 * x - 4, 3]), direction: [1, 0] }),
    })
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      throw new Error(`No usable fit response (HTTP ${response.status}). Start the Laravel Rust host; static hosting alone cannot fit a map.`)
    }
    const fit = await response.json()
    const expected = [0, 2, 0]
    if (fit.rank !== 2 || !Number.isFinite(fit.scale) || Math.abs(fit.scale - 2) > 1e-6 || !Array.isArray(fit.mapped) ||
      fit.mapped.length !== expected.length || !expected.every((v, i) => Number.isFinite(fit.mapped[i]) && Math.abs(fit.mapped[i] - v) < 1e-6)) {
      throw new Error("The service did not recover the known rotation and scale.")
    }
    status(fitStatus, "complete", "Passed: [1, 0] → [0, 2, 0]. Rank 2, scale 2. No models used.")
  } catch (error) {
    const timedOut = signal.aborted && signal.reason?.name === "TimeoutError"
    const canceled = signal.aborted && !timedOut
    status(fitStatus, canceled ? "idle" : "error", timedOut ? "Fit check timed out after 10 seconds." : canceled ? "Fit check canceled." : message(error))
    throw error
  }
}

check.addEventListener("click", async () => {
  check.disabled = run.disabled = true
  try { await checkService(AbortSignal.timeout(10_000)) } catch { /* checkService displayed the failure. */ }
  finally { check.disabled = run.disabled = false }
})

run.addEventListener("click", async () => {
  const controller = new AbortController()
  active = controller
  check.disabled = run.disabled = true
  cancel.hidden = false
  $("#results").hidden = true
  result = undefined
  status(runStatus, "running", "Checking the fit service before loading weights…")
  try {
    await checkService(AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]))
    result = await runTransfer((text) => status(runStatus, "running", text), controller.signal)
    const { report } = result
    const { native, mapped, shuffled, baseline } = report.aggregate
    const decision = native.effect <= 0 ? "The native control did not move preference in the expected direction. This assay is inconclusive."
      : mapped.effect <= Math.max(0, shuffled.effect) ? "The paired map did not produce a positive signed effect larger than the shuffled map’s."
        : "The paired map produced a positive signed effect larger than the shuffled map’s on this split."
    const straddles = mapped.positive.gap > baseline.gap && baseline.gap > mapped.negative.gap
    $("#fit-summary").textContent = `Rank ${report.rank}; scale ${report.scale.toPrecision(4)}; ${report.items.length} held-out stories. ${decision} ` +
      (straddles ? "The mapped poles also moved preference to opposite sides of the unsteered gap in the expected order." : "The mapped poles did not bracket the unsteered gap in the expected order.")
    $("#score-rows").replaceChildren(...[
      ["Unsteered", baseline.gap, baseline.gap, 0], ["Native recipient", native.positive.gap, native.negative.gap, native.effect],
      ["Paired transfer", mapped.positive.gap, mapped.negative.gap, mapped.effect], ["Shuffled pairs", shuffled.positive.gap, shuffled.negative.gap, shuffled.effect],
    ].map((values) => {
      const row = document.createElement("tr")
      for (const value of values) row.insertCell().textContent = typeof value === "number" ? value.toFixed(5) : value
      return row
    }))
    $("#report").textContent = JSON.stringify(report, null, 2)
    apply.disabled = report.mappedNorm === 0
    status(applyStatus, "idle", apply.disabled ? "The mapped addition is zero at model precision; there is no mapped knob to apply." : "Local preview only. The ordinary cockpit remains native.")
    $("#results").hidden = false
    status(runStatus, "complete", "Completed the real-model comparison. See the scores below.")
  } catch (error) {
    status(runStatus, controller.signal.aborted ? "idle" : "error", controller.signal.aborted ? "Run canceled. No new preset was saved." : message(error))
  } finally {
    active = undefined
    check.disabled = run.disabled = false
    cancel.hidden = true
  }
})

cancel.addEventListener("click", () => active?.abort())
addEventListener("pagehide", () => active?.abort())
$("#export").addEventListener("click", () => { if (result) downloadJson("spaceship-tension-transfer.json", result.report) })
apply.addEventListener("click", async () => {
  if (!result) return
  apply.disabled = run.disabled = check.disabled = true
  try {
    await saveTensionPreset(result.mapped)
    location.assign("./?local=true&plato=tension")
  } catch (error) {
    apply.disabled = run.disabled = check.disabled = false
    status(applyStatus, "error", `Could not save or open the preset: ${message(error)}`)
  }
})

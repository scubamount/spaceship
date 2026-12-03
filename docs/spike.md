# Does LFM3’s tension dial work on Qwen?

**Decision:** test whether the recipient’s native dial has a positive signed effect, then whether the paired map’s signed effect is positive and exceeds the shuffled map’s. Separately compare *each* pole to the measured unsteered gap. A high-minus-low difference alone does not establish a bidirectional improvement over no steering. Treat this four-story split as exploratory.

## First measured result

**The intervention reached Qwen, but the paired map did not transfer useful tension on this split.** A real Chromium 158 WebGPU run on Apple Silicon with `shader-f16` used 16 calibration openings and four held-out stories. The 2,048-wide states yielded a rank-15 map, the maximum supported by 16 centered anchors. Its global scale was 3.28131 and the mapped addition’s Float16 input norm was 0.05013.

| Recipient condition | High gap | Low gap | Signed effect (nats/token) |
| --- | ---: | ---: | ---: |
| Unsteered | −0.19543 | −0.19543 | 0.00000 |
| Qwen native | −0.16283 | −0.24438 | +0.04077 |
| LFM3 paired transfer | −0.19998 | −0.19807 | −0.00095 |
| LFM3 shuffled pairs | −0.19533 | −0.21886 | +0.01176 |

The native effect was positive on average, not on every story. At both poles the mapped gap stayed below the unsteered gap. A separate three-row forward pass through the saved cockpit preset measured residual projections of **+0.99780** and **−1.0008** relative to neutral. These are fractions of the requested addition, not story scores. The live fan reached the tension control at layer 8 only. The browser report contains the per-story values, exact model revisions and method: [tension-layer-8.json](results/tension-layer-8.json), SHA-256 `ea85829b52a3fb40a71cdc5c97be58bbfdd87afaa913d5e9c2e94b8597db2999`.

**Decision:** keep this experimental preset opt-in. This is one layer, one small split and one deterministic shuffle. It does not disprove cross-model steering or the factual-key result. For a second experiment, collect a broader neutral anchor set, select layer pairs on separate validation stories, estimate variability across several shuffles, and reserve fresh test stories before inspecting their scores. Do not tune on these four endings.

## How the pieces connect

```mermaid
flowchart LR
  A[Fixed calibration openings] --> D[LFM3 worker: final-token states]
  A --> R[Qwen worker: final-token states]
  D -->|states and native tension addition| F[Local Laravel Rust: Procrustes fit]
  R -->|paired states| F
  F -->|paired and shuffled additions| E[Qwen: score held-out endings]
  E --> J[Report: four controls]
  J -->|explicit save| K[Qwen cockpit: mapped tension at layer 8]
```

## Run

1. [Start the local host](../README.md#run-the-spike). Open the cockpit and select **transfer lab**. **Check the fit** maps a known two-dimensional direction into three dimensions. It should report rank 2, scale 2 and `[0, 2, 0]`. This is a transport and numerical check, not a model result.
2. Use **Run model experiment** to download or reuse the two pinned exports. Leave the tab open. The donor and recipient run sequentially. Only numerical states from fixed public anchors and the donor addition go to the local `/api/transfer/fit` route. The recipient does its own scoring. Cancel stops the run; files already downloaded may remain cached.
3. Read the per-story values, then **Download JSON report** to preserve the model revisions, inputs and scores. A negative result is a successful experiment, not a reason to refit on the test set.
4. To try a nonzero result by hand, select **Use mapped tension in cockpit**. After model load the tray reads `tension: mapped · L8`. Move the main knob forward, then click, release, press again and hold still for about half a second to open the fan. Pull out the tension axis if offered. Use the ordinary cockpit URL for native steering. The other dimensions remain native in both modes.

## Read the report

The experiment fixes `lfm3-1.7b → qwen3.5-2b`, layer **8** (zero-based), and one axis: relaxed ↔ strained. The fit never sees the held-out endings. The recipient scores both endings for each held-out prefix. A *gap* is the tense ending’s mean token log probability minus the relaxed ending’s. Each intervention is evaluated with positive and negative knob signs. Its *effect* is half the difference of those gaps, in nats per token. The split average gives each story equal weight. The unsteered arm has a measured gap and zero signed effect by definition.

For each story, the worker reads all but the last prefix token with steering off. It then scores each ending against its own copy of that same prefix cache. The intervention starts on the pass that predicts the first future token, as it does in the cockpit. Endings use separate, unpadded rows: the pinned WebGPU attention operator rejected a cached multi-token pass containing both endings in one batch. Calibration can still batch independent prefixes without past context.

Loading a saved preset also performs a direct wiring check. The recipient reads the same short input with its knob high, low, and neutral. The tray link’s tooltip reports the **observed post-inference residual** shift along the mapped direction relative to neutral. Values near +1 and −1 show that both knob signs reached the graph. They do not show that the prose changed as intended.

| Condition | Vector at recipient layer 8 | What it tells us |
| --- | --- | --- |
| Unsteered | None | Recipient’s preexisting preference between the two endings |
| Native | Qwen’s own one-layer tension addition | Does the assay respond to the intended control at this layer? |
| Paired transfer | Scaled donor addition projected through the learned pair map | Did the transferred dial move preference in the intended direction? |
| Shuffled pairs | Same donor addition, broken calibration correspondence | Did matching the same story across models contribute? |

The Rust fit uses only the supported subspace. No layer search, nonlinear model, fitted intercept on differences, per-test tuning, or requirement for both models to be in GPU memory together. No fine-tuning or model weights are sent to Laravel. Static Pages hosting can serve the ordinary cockpit; it cannot answer the fit request.

## Reproduce the browser check

With the Rust host running and Google Chrome installed, run from the repository root:

```sh
node scripts/check-transfer.mjs           # simulator + real Rust route, no weights
node scripts/check-transfer.mjs --models  # explicit opt-in: both model downloads and GPU inference
node scripts/check-transfer.mjs --saved-cockpit  # test the saved direction without refitting or loading the donor
```

`CHROMIUM` can select a Chromium-family browser executable; `APP_URL` selects the local host origin. Screenshots go under `.capture/transfer/`. The opt-in run preserves an isolated browser profile and writes the actual download from the report button to `.capture/transfer/result.json`. No scientific metric is inferred from the no-weights check.

**The browser chooses the GPU, not the host serving the page.** To reuse the test downloads interactively, open Chrome on the machine that ran `--models`, on the same origin and with the test's isolated profile. After the test has closed Chrome, this macOS command opens the saved cockpit:

```sh
open -na "Google Chrome" --args --user-data-dir="$PWD/.capture/transfer/browser" \
  'http://127.0.0.1:4179/spaceship/?local=true&plato=tension'
```

## Provenance and non-goals

The branch starts at [Lime `ac5bf53`](https://github.com/philippe-page/spaceship-local/commit/ac5bf53258676734c67553109d197910aeaadbf7). Its original-IDE reference is [`e567943`](https://github.com/chuanqisun/spaceship/commit/e567943134da28e337ccab6662e5a11fa4869fed); the tips diverged, so this is not a merge onto upstream `master`. No model weights, API credentials or captured browser profiles belong in source control. Factual self-swaps, story-quality ratings, generalization to other layers or model pairs, hosted generation and cloud deployment are separate questions.

Sources and tradeoffs: [original interface](research/spaceship.md), [browser inference](research/spaceship-local.md), [transfer theory](research/platos-key.md), [Laravel Rust](research/laravel-rust.md).

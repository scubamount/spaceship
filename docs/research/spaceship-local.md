# Spaceship Local: where a transferred direction can enter

[Spaceship Local, also called Lime, at `ac5bf53`](https://github.com/philippe-page/spaceship-local/tree/ac5bf53258676734c67553109d197910aeaadbf7) keeps the original simulator and hosted flight modes. Its third mode runs ONNX Runtime Web in a module worker on the browser’s GPU. The Rust server in this branch does not generate the story.

| Pinned browser export | Weight download, approximate | Hidden width | Role in this spike |
| --- | ---: | ---: | --- |
| [LFM3 1.7B](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/tree/ab9fec4c681a25bec3b48b0b97a62fc2660a2985) | 1.09 GB | 2,048 | Donates a tension direction |
| [Qwen3.5 2B](https://huggingface.co/onnx-community/Qwen3.5-2B-ONNX-OPT/tree/ed446636739bf426e73c5a00714fd8e010d36c21) | 1.38 GB | 2,048 | Receives the mapped direction; supplies the native control |

Equal width does not imply equal coordinates. Each model has a different tokenizer and network. Lime fetches model artifacts from Hugging Face and caches them per origin. Its worker fetches the version-matched ONNX Runtime WebAssembly from jsDelivr. First use needs a network connection, space for the weights, a secure browser context, `Float16Array`, and a WebGPU adapter with `shader-f16`. Model weights have their own licenses; the application license does not relicense them.

## What a native dial actually does

1. Lime rewrites the small ONNX graph at load time. It exposes residual outputs and an additive input at each steering layer. Model weights do not change.
2. For a two-pole dimension such as tension, the model reads the same eight story openings twice, under opposite instructions. Lime takes the mean of the last six content-token states, subtracts the low estimate from the high one and normalizes the direction at each steering layer.
3. During generation Lime adds that direction at layers 6 through 11 (zero-based). Its signed coefficient is `(2 × position − 1) × strength`; the native gain at each layer is 0.12 times the typical residual norm. Future-knob instructions need not be added to the generation prompt.
4. Attention lock is separate. It biases attention scores for selected tokens. The focus display reads full-attention layers. The inside view compares a steered and unsteered run. A token flip measures a change in sampling, not whether a reader thought the passage more tense.

**Boundary for the spike:** extract the full-strength donor addition at layer 8; hand the mapped addition to the matching recipient layer, once. Adding a native gain a second time would change the intervention. Keep all other axes native. For the scientific comparison, evaluate a native **single-layer** positive control, not the default six-layer dial. Otherwise a difference in the number of hooks can masquerade as a failed transfer.

Lime’s built-in *realization* readout scores prose with the same direction used to write it. It is useful cockpit feedback but not an independent endpoint for this experiment. Use held-out continuation preferences, then blinded reader judgments on newly generated stories if the proxy warrants a follow-up.

Sources: [engine notes and upstream test scope](https://github.com/philippe-page/spaceship-local/blob/ac5bf53258676734c67553109d197910aeaadbf7/src/engine/README.md), [model exports and cache](https://github.com/philippe-page/spaceship-local/blob/ac5bf53258676734c67553109d197910aeaadbf7/src/engine/models.ts), [native CAA and gain](https://github.com/philippe-page/spaceship-local/blob/ac5bf53258676734c67553109d197910aeaadbf7/src/engine/steering.ts#L18-L122), [ONNX forward inputs](https://github.com/philippe-page/spaceship-local/blob/ac5bf53258676734c67553109d197910aeaadbf7/src/engine/model.ts#L167-L201), [CAA paper](https://arxiv.org/abs/2312.06681).

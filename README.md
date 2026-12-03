# Spaceship Local

Steer ideas like a space pilot!

Spaceship Local is a browser cockpit for exploring where a story could go next. Scrub through the text with a playhead, then pull out a dial to steer what comes after it.

**[Try the original simulator](https://chuanqisun.github.io/spaceship/) · [See the four controls in motion](#four-cockpit-controls) · [Run this fork](#run-the-spike) · [Read the transfer result](#transfer-result)**

![Spaceship’s original cockpit with a circular playhead set into the text](./extra/screencast.gif)

_The original Spaceship IDE in motion. The GIFs and videos show the original interface, not this fork’s transfer experiment._

## Demos

Watch the original Spaceship IDE on [YouTube](https://www.youtube.com/watch?v=3WmNLWUmcnY) or [Instagram](https://www.instagram.com/reels/DfyQPhFtW-z/). The original public demo starts in the simulator; it does not include the transfer lab.

## Upstream cockpit

[Spaceship Local](https://github.com/philippe-page/spaceship-local) brought [Chuanqi Sun’s Spaceship IDE](https://github.com/chuanqisun/spaceship) to WebGPU. This fork keeps its three ways to fly:

- **Simulator:** Try the controls with simulated text. No model download or API keys.
- **Hosted flight:** Steer by changing the prompts sent to Cerebras and Gemini. Bring your own API keys; the cockpit stores them in this browser’s local storage.
- **Local:** Run a model in the browser. The dials act on its internal signals rather than adding instructions to the story prompt.

### Local mode

In the cockpit tray, choose **mode**, pick a local model, and select **launch**. The first launch downloads the selected model and caches it in this browser. Local mode uses WebGPU and needs no API keys. See the [local engine notes](./src/engine/README.md) for supported models and hardware requirements.

**Open the fan:** Move the main knob forward into the text. Click and release, then immediately press again in the same spot. Hold still for about half a second until the fan opens. Without releasing, drag outward through the label you want, then let go.

## Plato’s Key transfer

Can a control found in one model work in another? This fork fits a map from LFM3’s tension control to Qwen3.5’s layer 8 using shared story openings. It tests whether the mapped control changes what Qwen favors next, without adding style instructions to the story prompt.

### Transfer result

**The dial moved Qwen’s internal state in both directions, but did not make it favor tense endings on average across four held-out stories.** Qwen’s native dial had a positive average effect; the paired map did not beat a map fitted with shuffled pairs. That is a negative result for this setup, not a verdict on cross-model steering.

![Qwen cockpit crop with the model’s layer readout beside the tension knob](docs/images/tension-knob.png)

_The mapped dial in the cockpit. The layer readout shows where the control acts; the story scores come from the lab._

[Experiment design and measured results](docs/spike.md) · [Browser report (JSON)](docs/results/tension-layer-8.json)

## Run the spike

From the repository root, with Rust 1.99 or newer and a current Node.js with npm:

```sh
npm ci
npm run build
cargo run --locked --manifest-path web/Cargo.toml
```

1. Open the [local cockpit](http://127.0.0.1:4179/spaceship/) and choose **transfer lab** in the tray, or open the [lab directly](http://127.0.0.1:4179/spaceship/transfer.html).
2. Select **Check the fit** to test the local Rust service with a known rotation. No GPU or weights needed. The expected result is rank `2`, scale `2`, and direction `[0, 2, 0]`.
3. Separately, select **Run model experiment** to compare no steering, Qwen’s native steering, paired transfer, and shuffled-pair transfer. The first run fetches about **2.47 GB of model weights** plus runtime files. Use a WebGPU browser with `Float16Array` and GPU support for `shader-f16`. No API keys or cloud account are required. Choose **Download JSON report** to keep your scores.
4. To try the mapped dial yourself, choose **Use mapped tension in cockpit** after the run and pull out **tension** from the fan if offered. This saves the fitted direction in your browser and opens Qwen with the mapped control. The ordinary cockpit URL leaves local steering native.

[Spaceship IDE research notes](docs/research/spaceship.md) · [Spaceship Local research notes](docs/research/spaceship-local.md) · [Plato’s Key](docs/research/platos-key.md) · [Laravel Rust](docs/research/laravel-rust.md)

## Four cockpit controls

Open the [interactive guide](http://127.0.0.1:4179/spaceship/extra/illustrations.html) with the local server running. Each study has a slider for scrubbing the animation.

### Focus monitor

![Meters light up beside lines of text as the focus moves](./extra/clips/focus-monitor.gif)

_Move the focus to a phrase and watch the meters beside the related lines change._

### Attention lock

![A boxed keyword is dragged with a line connecting it to the main knob](./extra/clips/attention-lock.gif)

_Give a chosen phrase more weight in what comes next._

### Future vector steering

![A smaller dial is pulled from the main knob and swung through a fan of labels](./extra/clips/future-steering.gif)

_Pick a dimension, then turn to choose a direction and pull farther to make the push stronger._

### Realtime regeneration

![The playhead moves backward and a different continuation appears after it](./extra/clips/realtime-regeneration.gif)

_Rewind to a point in the story and try another continuation._

## Design process

Chuanqi Sun used interactive swatches to develop the original interface. Explore the [original design swatches](https://chuanqisun.github.io/spaceship/extra/style-1.html) or open this fork’s [local design workbench](http://127.0.0.1:4179/spaceship/extra/style-1.html) with the server running.

The playhead feels immediate because the cockpit prepares text ahead of it. When you scrub back and pause, it discards the unused draft and writes a different continuation from that point.

### Theory

The cockpit is part of Sun’s [MIT Media Lab thesis work](https://code.chuanqisun.com/master-thesis/) on tools that let people shape ideas in real time.

## Community

Projects built on or inspired by Spaceship:

- [Spaceship Writer](https://marketplace.visualstudio.com/items?itemName=brentlee-personal.spaceship-writer), a VSCode Extension by [brentlee](https://github.com/brentlee-personal), an independent adaptation of Chuanqi Sun’s Future Vector Steering design ([Source](https://github.com/brentlee-personal/spaceship-vscode) · [Demo in VS Code on Linux](https://github.com/brentlee-personal/spaceship-vscode/releases/download/v0.3.0/spaceship-writer-0.3.0-linux.mp4))
- [Spaceship Lime](https://spaceship-lime.vercel.app), steer local models in browser, by [Philippe](https://github.com/philippe-page)
- [Story Pilot](https://beyondchat.design/lab/story-pilot/), design pattern distilled by [Dominik](https://www.linkedin.com/in/dominikwitzke/)
- [Orbital Strike](https://github.com/chuanqisun/orbital-strike), DJ system inspired by Spaceship IDE, made by its author.

## Citation

If you build on this work, please cite it as:

```bibtex
@misc{sun2026spaceship,
  author       = {Sun, Chuanqi},
  title        = {Spaceship {IDE}: Steer Your Ideas in Realtime, Space Pilot Style},
  year         = {2026},
  publisher    = {GitHub},
  howpublished = {\url{https://github.com/chuanqisun/spaceship}},
  note         = {Demo: \url{https://chuanqisun.github.io/spaceship/}}
}
```

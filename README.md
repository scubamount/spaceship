# Spaceship Local: Plato’s Key transfer spike

Steer ideas like a space pilot!

Can a tension knob learned on LFM3 steer Qwen without adding a style instruction to the story prompt? This branch keeps the original cockpit, instruments the two pinned local models, and uses a local Laravel Rust service to fit the transfer. **A successful fit is not evidence that the dial works.** The lab scores held-out continuations against unsteered, native, and shuffled-pair controls.

**First measured result:** the recipient’s layer-8 residual moved in the commanded direction at both knob poles, but the transferred dial did not favor tense endings on average across four held-out stories. The native Qwen dial produced a positive average effect; the paired map did not beat the shuffled map. [Measured result and interpretation](docs/spike.md#first-measured-result) · [original browser report](docs/results/tension-layer-8.json).

## Run the spike

Use Rust 1.99 or newer and a current Node.js with npm. From the repository root:

```sh
npm ci
npm run build
cargo run --locked --manifest-path web/Cargo.toml
```

Open `http://127.0.0.1:4179/` and select **transfer lab** in the cockpit tray. **Check the fit** exercises the real Rust route with a known rotation; it needs no GPU or model weights. **Run model experiment** is separate: first use fetches about 2.47 GB of model weights plus runtime files. It requires a WebGPU browser with `shader-f16`. No API keys or Laravel Cloud account are needed.

The model run compares one fixed donor, recipient, story dimension, and zero-based layer. Download its JSON report before leaving the page. **Use mapped tension in cockpit** saves the measured direction in this browser and launches the recipient. Opening the ordinary cockpit URL leaves native steering unchanged.

[Experiment design and acceptance](docs/spike.md) · [Spaceship IDE](docs/research/spaceship.md) · [Spaceship Local](docs/research/spaceship-local.md) · [Plato’s Key](docs/research/platos-key.md) · [Laravel Rust](docs/research/laravel-rust.md)

## Upstream cockpit

[Spaceship Local](https://github.com/philippe-page/spaceship-local) is the WebGPU fork of [Spaceship IDE](https://github.com/chuanqisun/spaceship). The original simulator, hosted flight mode, and native local mode remain available. The demos below show the original project, not this transfer experiment.

![Screencast](./extra/screencast.gif)

## Demos

Watch on [Instagram](https://www.instagram.com/reels/DfyQPhFtW-z/) and [YouTube](https://www.youtube.com/watch?v=3WmNLWUmcnY). You can try the simulator at [https://chuanqisun.github.io/spaceship/](https://chuanqisun.github.io/spaceship/) with the option to go live with your API keys for Cerebras and Gemini. Keys stay in your browser local storage. Do it at your own risk.

## Local mode

Flight mode steers hosted models through their prompts. Local mode runs a small open model in the page itself, on WebGPU, and works on the model's internals instead, with the same interface: the future knobs add steering vectors to its activations, the attention boxes bias its attention, and the readouts come from its own attention weights and likelihoods. It needs no keys and nothing installed: pick the model in the launch dialog, and the browser downloads it once and keeps it.

The models, how each interaction works inside them, and what has and has not been tried are in [src/engine/README.md](./src/engine/README.md).

## Conjecture

> In the near future, LLM and Decision Models will reach 60 FPS interactivity.

When that happens, what new interaction paradigms will unlock? This project demonstrates plausible and desirable interactions for that future.

1. **Focus monitor**: can we visualize what LLM is paying attention to, and use that to guide human's focus towards what's important?

   ![focus monitor](./extra/clips/focus-monitor.gif)

2. **Attention lock**: can we force LLM to pay more attention to specific phrases so as to bias its future behavior?

   ![attention lock](./extra/clips/attention-lock.gif)

3. **Future Vector Steering**: can we decompose the task into eigenvectors, independently tune each, and re-compose them to influence the incoming text?

   ![future steering](./extra/clips/future-steering.gif)

4. **Realtime re-generation**: when text generation is cheap and fast, can we explore alternative futures by scrubbing?

   ![realtime regeneration](./extra/clips/realtime-regeneration.gif)

## Design process

I used Claude Code for most of the implementation but stayed hands-on for the UI/UX. I iterate using interactive style swatches, a technique where I prompt AI to give me diverse options of designs, I provide feedback, and it iterates. You can see the design artifacts in the [extra page](https://chuanqisun.github.io/spaceship/extra/style-1.html).

To achieve the realtime experience, I have to use aggressive speculative generation and manage cache invalidation based on user interactions. For example, when the main knob moves backward, I have to empty future texts and cancel ongoing requests. There are many considerations like this throughout the system and that took a lot of human judgement - claude didn't one shot them.

## Theory

I'm currently focusing on systems that help human shape ideas in realtime. This project is a small step towards my [upcoming thesis](https://code.chuanqisun.com/master-thesis/) at the MIT Media Lab, where I investigate how semantic and symbolic systems can be coupled to enhance human creativity, agency, and joy of craft.

## Community

This repo can be the conceptual launchpad for new designs and applications. Here is what the community has built. Open a PR to add yours!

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

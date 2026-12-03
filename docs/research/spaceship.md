# Spaceship IDE: what the cockpit controls

[Original repository at `e567943`](https://github.com/chuanqisun/spaceship/tree/e567943134da28e337ccab6662e5a11fa4869fed) · [interactive simulator](https://chuanqisun.github.io/spaceship/) · [CITATION.cff](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/CITATION.cff)

The original experiment asks an interaction question: if generation were fast enough to feel continuous, could a writer steer a passage while reading it instead of editing a prompt and starting over? The knob is a reading position. The text ahead of it is a speculative continuation, not committed text.

| Interaction | What the original implementation does |
| --- | --- |
| Focus monitor | The hosted source asks a model to copy important phrases and bracket keywords. These annotations are model output, **not** measured attention weights. |
| Attention lock | A selected phrase and keyword become guidance for the next continuation. The hosted model gets a `KEY PHRASES` block. |
| Future knob | The fan offers dimensions. A knob’s angle chooses a pole or option and its strength controls the wording in the `CONTROLS` block. It does not inject an activation. |
| Scrub and regenerate | Moving back invalidates speculative text. Selecting a different future need not rewrite the prefix already read. |

The simulator does not need credentials. Hosted flight is a separate mode; its launch dialog requests Cerebras and Gemini credentials. They stay in browser local storage and requests using them go to the specified providers. Neither credential is needed for the local research spike.

**Try the fan:** click the main knob and release. Start a second press at the same spot within 400 ms of the first press. Hold still for about half a second, then drag out to a label and release. A movement over four pixels before the ring begins cancels the gesture. A plain double-click has a different function.

**Reuse decision:** keep the existing rendering, gestures and speculative editing behavior. Porting this UI to a Rust template or Inertia would not give the hosted API access to residual states. Start the model work from [Spaceship Local](spaceship-local.md), not from the original hosted adapter.

Implementation evidence: [hosted guidance builder](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/src/text/live-completion.ts#L83-L98), [focus-prompt implementation](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/src/text/live-attention.ts#L7-L39), [hold detection](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/src/text/hold.ts), [knob timing and wiring](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/src/text/main.ts). The [upstream MIT license](https://github.com/chuanqisun/spaceship/blob/e567943134da28e337ccab6662e5a11fa4869fed/LICENSE) and citation remain in this checkout.

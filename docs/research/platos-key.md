# Plato’s Key: from factual keys to a steering hypothesis

Primary source: [Hazy Research, *Plato’s Key*, November 25, 2026](https://hazyresearch.stanford.edu/blog/2026-11-25-platos-key). The source studies factual recall in frozen base language models. It does **not** report transferring a creative-writing dial between the two browser models in this repository.

## What was measured

Take the donor’s hidden state at the last token of a subject such as *France*. Map it to the recipient’s coordinates and **replace** the recipient’s state at a different subject such as *Germany*. Later recipient layers still retrieve and generate the answer. The test asks whether the recipient now answers *Paris*. The training facts were ones both models already recalled. Subjects, not merely prompts, were split across train, validation and test. The authors selected layer pairs by validation **behavior**, not by geometric similarity.

Across 20 model pairs from 12 base LLMs in eight families, the authors report median factual transfer accuracy of **41%**, compared with **55%** for recipient self-swap. Those percentages are neither a pass threshold nor an expected effect size for story steering. Their geometric layer selector yielded only 4.5% median functional accuracy. An aligned scatter plot is not a behavioral test.

## Fit and apply

Let columns in `A` and `B` be the two models’ states for the same training examples. Subtract each model’s own training mean to obtain `Ac` and `Bc`. With a thin SVD:

```text
U Σ Vᵀ = Bc Acᵀ
R      = U Vᵀ
s      = ||Bc||F / ||Ac||F
state:     T(a)       = meanB + s R (a − meanA)
difference: T(a+d)−T(a) = s R d
```

`R` may include a reflection. The widths need not match. The scale matches total centered spread; it is not the slope of a least-squares regression. The two means are essential for mapping a **state**, but cancel for a **difference**. Adding `meanB` to a tension dial would inject a large unrelated bias even for a zero-length donor difference.

## What this adaptation tests

Instead of replacing a factual key at a subject token, fit on paired neutral story-prefix states and transfer an **additive** tension difference. Capture each text’s last content token using that model’s own tokenizer. Do not pair numeric token IDs across tokenizers. Fix the layer before testing and score new story prefixes without style instructions. Compare against the unsteered recipient, its own one-layer tension vector, and a map fitted after deliberately breaking the anchor pairing.

With `n` centered pairs, the observed cross-covariance has rank at most `n−1`. There is no evidence for a map on the orthogonal complement. The spike uses the supported part only: `s U_r V_rᵀ d`. A small mapped norm can mean the calibration anchors do not cover the axis; silently normalizing it away would conceal that result. This low-rank experiment is not a full-width fit on thousands of shared facts.

**Interpretation:** first check that the recipient’s native control separates the predeclared tense and relaxed endings. If it does not, the assay cannot diagnose transfer. If the paired map cannot beat unsteered and shuffled controls, report no positive evidence on this split. Even a positive held-out preference is not proof that readers perceive a difference in generated stories. Before generalizing, freeze new held-out examples, select any alternative layer/rank on validation only, and compare blinded paired generations with common random seeds. A faithful reproduction of the source would additionally require subject-token replacement, shared-recall filtering and donor-answer accuracy.

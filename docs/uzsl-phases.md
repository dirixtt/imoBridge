# UzSL motion order verification · 2026-12-29

> Historical notes. The app now uses the [one-example classifier](uzsl-fewshot.md). The results below treated clips with two performances as one sign.

[PhaseNet](../ai/train_phases.py) adds a local CPU check for both UzSL models, including rolling review. The [contract](../packages/recognition/uzsl-phases.json) pins a 282,659-byte ONNX model and 24 outputs. The first 21 outputs align with the base classifier including background. Three more describe artificial reverse, reordered and partial examples. These are training transformations. They do not assert that a given movement is linguistically invalid.

For a single sign the verifier sees the same complete 24-step interval as the first classification. In rolling mode it checks the winning interval only when checking the two shorter endings. No extra inference is run for the live preview or each search window. The worker verifies the model digest before use. A missing or corrupted model stops recognition and leaves typing available.

The network uses masked finger shape relative to the wrist, centered wrist and fingertip trajectories, and signed changes. Missing slots cannot create velocity. Two temporal convolutions feed four ordered pools of six observations. The pools divide elapsed time, with no annotations for linguistic phases. A title must pass all previous checks and beat every rival in the verifier by at least two logit units in isolated mode and 2.75 in rolling review. Both margins were selected on the fitted data. See [phase v2 training](uzsl-variants.md). A veto cannot replace the word with another title. The UI reports unconfirmed direction or sequence. Percentages remain the original classifier's estimates. Personal shortcuts and explicit speech controls are unchanged.

## Phase v1 fitted-data diagnostics

Compared the prior 417a956 decisions and the new gate on the same authorized SHAROIT PLYUS training inventory. All 35 clips were used for training, 22 target examples covering 20 titles and 13 distractors. The two input representations come from the same people and clips. There are **no held-out signers**. No new-person accuracy or false-activation rate can be inferred.

ONNX Runtime Web ran locally on CPU with an 8 Hz clock and real extracted observations. Each cell compares counts of clips before → after, first the hand model and then the model with face and shoulder references. Positive rows count exactly one correct title. Stress rows count any suggestion or insertion. Some gestures repeat within a clip, so rearranging a clip can still leave recognizable parts.

| Input | Isolated hands | Isolated context | Rolling hands | Rolling context |
| --- | ---: | ---: | ---: | ---: |
| Original, correct / 22 | 22 → 22 | 22 → 22 | 20 → 20 | 20 → 20 |
| Double speed, correct / 22 | 22 → 22 | 21 → 21 | 19 → 18 | 19 → 19 |
| Repeat every third frame, correct / 22 | 21 → 21 | 21 → 21 | 18 → 20 | 18 → 20 |
| Trim two leading and three trailing frames, correct / 22 | 22 → 22 | 20 → 20 | 21 → 21 | 20 → 20 |
| Reversed, triggered / 22 | 7 → 0 | 2 → 0 | 9 → 0 | 8 → 0 |
| Middle quarters exchanged, triggered / 22 | 10 → 0 | 6 → 0 | 14 → 7 | 12 → 8 |
| Second half first, triggered / 22 | 13 → 3 | 10 → 3 | 10 → 4 | 10 → 5 |
| First half only, triggered / 22 | 2 → 0 | 0 → 0 | 1 → 0 | 1 → 0 |
| Distractors, triggered / 13 | 0 → 0 | 0 → 0 | 1 → 0 | 1 → 0 |

The tighter margin removes more reordered matches than a one-unit margin, at the cost of one additional miss in the double-speed rolling hand test. A trial training on more crops of rearranged clips increased reverse activations and was discarded. The next test needs authorized new signers, natural changes in speed, genuine similar signs differing in path, transitions and partial occlusions.

## Local reproduction

Use the private environment and separate training permissions described in [the context protocol](uzsl-context.md). Use only the approved digest-checked source inventory. Place extracted arrays in a new private temporary directory and point PRIVATE_TRACKS there. Keep weights, media and arrays out of Git.

1. Run `.venv/bin/python ai/train_phases.py` after extraction. Check the private manifest against the pinned contract before deployment.
2. Run `npm run assets`. A clean checkout obtains the approved artifact by digest from the running site. Release staging uses release/uzsl-phases.bin.
3. Run `node tests/phase-parity.mjs` after training for the private synthetic fixture. Set CHROMIUM_PATH if required. With PRIVATE_DIAGNOSTIC=1 and the extracted tracks, it also checks the two orders of Rahmat and Yordam, double speed, reversed motions, an intentional repeat and both training examples of Tanishmoq. The browser blocks outside requests. See the versioned results for the current run.
4. Remove only the temporary arrays from this run. No clips, coordinates or private fixtures are needed in the browser.

## Worker timing

A local Chromium 156 probe on two shared logical CPUs alternated 40 pairs after four warmup pairs. Both paths used three blank synthetic tensors. One path also verified the first tensor. Median / p95 round trips changed from 2.0 / 6.9 to 2.4 / 8.1 ms for the hand model and from 1.8 / 9.4 to 2.6 / 14.4 ms for the context model. This excludes model load, camera tracking, collecting the sign and rendering on the device.

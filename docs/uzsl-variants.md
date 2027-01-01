# UzSL paired prototypes and motion order · 2026-12-29

> Historical notes. The app now uses the [one-example classifier](uzsl-fewshot.md). The results below treated clips with two performances as one sign.

The vocabulary remains 20 dictionary titles. The original hand classifier is uzsl-v3, the optional face and shoulders classifier is uzsl-context-v2 and the shared motion verifier is uzsl-phases-v2. Recognition still runs in the browser. Rolling suggestions require confirmation. No speech or camera data is sent for recognition.

## Why Tanishmoq disappeared

On both training examples of Tanishmoq, the classifiers confidently voted for the right title. The rolling search required similarity of 0.945 to one pooled reference. The best context similarities were 0.936 and 0.930. The hand model reached 0.949 and 0.936, with neither clip passing all three endings. Both titles appeared when the full sign was checked in isolation.

[Variant fitting](../ai/train_variants.py) freezes both original networks and their class scores. Each training clip contributes a mean embedding over 40 views at different speeds and cut points. If a title has two distinct clips and either mean falls below the rolling floor, fit two prototypes, each regularized toward the original pooled center. Compare to the closer one. Only Tanishmoq qualified. Salomlashish still uses the common center. For the paired class the strict similarity floor rose from 0.85514 to 0.945 for hands and from 0.92 to 0.945 for context. Other class floors are unchanged. A high percentage in the camera panel can still accompany a rejected movement.

[PhaseNet](../ai/train_phases.py) repeats the original 360 updates, then runs 100 additional AdamW updates on CPU at a learning rate of 0.00035. It now samples partial windows that contain a backward jump in the original frame order. The examples include rotations and middle-block exchanges before resampling. Uninterrupted excerpts are ambiguous and excluded from these negatives. The optical flow and linguistic validity of a sign are not annotated. The model has four time bins. A new verifier trained from scratch and one initialized from the pinned original weights produced identical ONNX digests.

The isolated verification margin stays at 2. Overlapping rolling windows have more opportunities for an accidental match, so the new rolling margin is 2.75. A trial with randomized block cuts and frame dropout increased rolling hand triggers on swapped movements from 7 to 10 and was discarded. A margin of 3 lost an ordinary positive in rolling hands. Thresholds and model choices were explored on these same clips.

## Training replay only

Compared the 03ba559 release to this version using the same 35 authorized, hash-checked SHAROIT PLYUS training videos. There are 22 target clips, 13 distractors and 1,491 frames. The clips are shared across both representations. The number of distinct signers is unknown. No independent validation or test people were available. These counts cannot estimate recall, macro F1, false activations per minute or accuracy on a phone.

Local ONNX Runtime Web ran on CPU with the application segmentation and a simulated 8 Hz clock. Positive rows count exactly one correct title. Stress rows count any title, including a suggestion. Except for the original target and distractor rows, all inputs were transformed after extraction. A reordered clip may still contain a valid shorter sign.

| Input | Isolated hands | Isolated context | Rolling hands | Rolling context |
| --- | ---: | ---: | ---: | ---: |
| Original, correct / 22 | 22 → 22 | 22 → 22 | 20 → 22 | 20 → 22 |
| Double speed, correct / 22 | 22 → 22 | 21 → 22 | 18 → 19 | 19 → 21 |
| Repeat every third frame, correct / 22 | 21 → 21 | 21 → 21 | 20 → 21 | 20 → 22 |
| Trim two leading and three trailing frames, correct / 22 | 22 → 22 | 20 → 22 | 21 → 22 | 20 → 22 |
| Remove detections every ninth frame, correct / 22 | 20 → 20 | 22 → 22 | 20 → 22 | 19 → 21 |
| Reversed, triggered / 22 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Middle quarters exchanged, triggered / 22 | 0 → 0 | 0 → 0 | 7 → 5 | 8 → 4 |
| Second half first, triggered / 22 | 3 → 3 | 3 → 2 | 4 → 5 | 5 → 2 |
| Last third first, triggered / 22 | 0 → 0 | 0 → 0 | 2 → 2 | 2 → 2 |
| First half only, triggered / 22 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Distractors, triggered / 13 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |

The rolling hand model proposed one extra title after swapping the two halves. These suggestions remain review-only. Natural transitions and hand occlusions from independent signers are the next priority. Keep all recordings from a given signer in one split before augmentation.

## Reproduction in an authorized private workspace

Use the [context extraction protocol](uzsl-context.md), an empty temporary PRIVATE_TRACKS directory and the approved 35-source inventory. The original frozen hand and context exports must match the two parent hashes in train_variants.py. Keep all models, synthetic fixtures, arrays and recordings outside Git.

1. Run the CPU checks with `.venv/bin/python ai/test_phase_training.py`.
2. Run `.venv/bin/python ai/train_variants.py` and `.venv/bin/python ai/train_phases.py`. Inspect the contracts in private/uzsl-variants. The current release uses [batched graphs](uzsl-stream.md) for both classifiers. Run `.venv/bin/python ai/export_batch.py` on the exact original exports, compare the new contracts under private/uzsl-batch with the pinned files and run `npm run assets`.
3. Run the synthetic checks with `node tests/uzsl-parity.mjs`, `node tests/context-parity.mjs` and `node tests/phase-parity.mjs`. Set CHROMIUM_PATH as needed.
4. With PRIVATE_DIAGNOSTIC=1 run `node tests/phase-diagnostics.mjs` for aggregate counts and `node tests/phase-parity.mjs` for the offline browser checks. For the before run use the same diagnostic harness and the original contracts, with the original shared margin in both modes.
5. Remove only this experiment's temporary captures and arrays. The hosted release requires four pinned ONNX files, 550,561 bytes in total. The hand and context classifiers are alternatives. The selected classifier loads with the shared verifier. Rolling review also loads the start detector.

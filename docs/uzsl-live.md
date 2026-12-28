# UzSL Beta · isolated dictionary titles

This mode is a research preview. It attempts one dictionary title per movement, preserves editable text and never triggers speech. Keep hands out of view briefly between signs. Use the list under the camera for the 20 exact labels and demonstration links. Salomlashish is the dictionary title. It has no automatic mapping to the phrase Salom.

## Runtime

The browser uses unmirrored MediaPipe landmarks on CPU. The display mirror does not change input. Pack xy in increasing wrist x order on a 16:9 padded canvas and set one presence bit per slot. Sample at up to 8 Hz. Missing hands are zero. A 375 ms absence ends a segment. The finish button checks a gesture while hands are still visible. After that button, a movement over 12 seconds or a gap over 550 ms during a sign, both hands must leave the frame before another sign starts. Motion across at least three intervals is required. A dedicated ONNX Runtime Web WASM worker checks the model digest.

Decision policy `time-v1` takes 24 nearest observations at evenly spaced times between the first and last visible hands, preserving interior missing masks. The next two views end 125 and 250 ms earlier. Previously, removing two observations at 3 FPS cut off 667 ms. No missing finger coordinates are synthesized. All three views must predict the same supported title. A background vote, conflicting vote or malformed output rejects the entire match.

- Automatic entry requires ten or more visible observations, softmax probability at least 0.90 and the original class-specific similarity threshold on every view.
- A suggestion needs at least two views passing the same strict thresholds. The third needs at least 0.60 probability and similarity within 0.06 of the class cutoff. With six to nine visible observations, the movement must span at least one second and every view must also reach 0.92 similarity. These sparse results are always suggestions.
- A suggestion can be added to the current draft or skipped. A new gesture, pause, stop or mode change dismisses it. Suggestions never trigger speech. Scores are internal heuristics and have no interpretation as user accuracy.

The [versioned model contract](../packages/recognition/uzsl-model.json) contains the shape, label order, model digest, original dictionary paths, thresholds and timing. Deploy only the approved weights and inference runtime. The build takes a verified release/uzsl-v2.bin, a private training export or a pinned download from the Vercel site. Bootstrap a new digest on Vercel with the approved binary before a clean hosted rebuild. Keep model files out of Git. Never upload recordings, arrays or the complete dictionary.

The local source strip shows up to 12 recently accepted labels in order. Typing or editing the draft does not rewrite those labels. Clearing the draft, switching modes or stopping the camera clears the strip. A result still in flight when the user pauses is ignored even after resuming. Speech remains manual. No language model infers missing words.

## Evidence and limits

The training run used 35 dictionary demonstrations from [SHAROIT PLYUS](https://imo-ishora.uz/dictionary). There were 22 positive clips for 20 titles and 13 clips for the other class. All clips were used in fitting. Boundary shifts, time sampling changes and spatial augmentation do not increase signer count. The number of distinct signers is unknown. No validation set or independent test set exists. Similarity cutoffs are experimental training estimates. The network can memorize motions, reject unfamiliar signers or confuse everyday movements. It lacks face and body features, signer-specific calibration and continuous language modeling.

In the private training diagnostic, the final gate accepted the expected title on 22 of 22 fitted landmark sequences and abstained on 13 of 13 fitted distractors. The maximum absolute difference across logits and similarities for two synthetic PyTorch versus WASM fixtures was 0.00000477. These checks do not estimate recognition quality on a webcam. Test with consenting fluent signers outside training before making accuracy claims. Record false triggers per minute, per-class recall, macro F1, confusion pairs and median and p95 end-to-text latency separately. Do not rely on this preview for consequential decisions.

### Low-rate replay on the training side

On 2026-12-28 we verified the 35 source digests and extracted the same clips again using the production hand task (1c454b1f) with Python MediaPipe at 8 Hz. The baseline was fcd199e. Both runs used the same v2 ONNX weights in ONNX Runtime Web on CPU. For each simulated rate, uniformly select the nearest observations including both endpoints, rounding the clip length times the rate divided by eight. Replay them at regular timestamps followed by six empty observations. Count a correct automatic match only for exactly one correct insertion. Suggestions are separate.

| Simulated observations per second | Correct automatic before / 22 | Correct automatic after / 22 | Correct suggestions after | Missed after |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 22 | 22 | 0 | 0 |
| 4 | 21 | 21 | 1 | 0 |
| 3 | 15 | 20 | 0 | 2 |
| 2 | 4 | 8 | 8 | 6 |

At 3 Hz the two missed clips were Tinglamoq and Rozi bo‘lmoq. A separate stress test compressed each full movement into just six observations at 3 Hz or eight at 4 Hz. The previous version skipped all of them. The update offered six and eleven correct suggestions respectively, with no automatic insertions. An early six-observation experiment produced a wrong suggestion. We added a stricter similarity floor for sparse input. In the final runs no incorrect title was added or suggested and all 13 fitted distractors were rejected at each rate. Parameters were adjusted on these same examples. The results measure regression on familiar clips with simulated sampling. They cannot establish accuracy on unseen people, live camera tracking, pauses within gestures or irregular frame drops. At 1 Hz the gap exceeds the interruption limit.

## Reproduction with separate permission

Follow the [Python environment setup](training-pilot.md) and obtain authorized access separately. In the same shell, set IMOBRIDGE_PILOT=v2 before running ai/pilot_sources.py with --authorized-training and ai/extract_hands.py. Run ai/train_live.py instead of the original training script. The output is in private/uzsl-v2/model. Review the contract before updating the tracked JSON. Run npm run assets and node tests/uzsl-parity.mjs. Set PRIVATE_DIAGNOSTIC=1 only during the private run for the optional offline in-sample check. Remove temporary clips and landmark arrays after verification. Keep consent and release evidence outside Git.

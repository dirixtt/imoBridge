# UzSL Beta · isolated dictionary titles

This mode is a research preview. It attempts one dictionary title per movement, preserves editable text and never triggers speech. Keep hands out of view briefly between signs. Use the list under the camera for the 20 exact labels and demonstration links. Salomlashish is the dictionary title. It has no automatic mapping to the phrase Salom.

## Runtime

The browser uses unmirrored MediaPipe landmarks on CPU. The display mirror does not change input. Pack xy in increasing wrist x order on a 16:9 padded canvas and set one presence bit per slot. Sample at up to 8 Hz. Missing hands are zero. A 375 ms absence ends a segment, a 550 ms frame interruption discards it, and a prolonged movement requires a return to neutral. The sampler needs at least ten visible observations and three intervals with motion. It compares the full movement and two earlier endings. Each is independently trimmed and resampled to 24 steps. A dedicated ONNX Runtime Web WASM worker checks the model digest. All three outputs must agree and pass both the softmax and learned-feature similarity gates. Rejection leaves the editor untouched.

The [versioned model contract](../packages/recognition/uzsl-model.json) contains the shape, label order, model digest, original dictionary paths, thresholds and timing. Deploy only the approved weights and inference runtime. The build takes a verified release/uzsl-v2.bin, a private training export or a pinned download from the Vercel site. Bootstrap a new digest on Vercel with the approved binary before a clean hosted rebuild. Keep model files out of Git. Never upload recordings, arrays or the complete dictionary.

The local source strip shows up to 12 recently accepted labels in order. Typing or editing the draft does not rewrite those labels. Clearing the draft, switching modes or stopping the camera clears the strip. A result still in flight when the user pauses is ignored even after resuming. Speech remains manual. No language model infers missing words.

## Evidence and limits

The training run used 35 dictionary demonstrations from [SHAROIT PLYUS](https://imo-ishora.uz/dictionary). There were 22 positive clips for 20 titles and 13 clips for the other class. All clips were used in fitting. Boundary shifts, time sampling changes and spatial augmentation do not increase signer count. The number of distinct signers is unknown. No validation set or independent test set exists. Similarity cutoffs are experimental training estimates. The network can memorize motions, reject unfamiliar signers or confuse everyday movements. It lacks face and body features, signer-specific calibration and continuous language modeling.

In the private training diagnostic, the final gate accepted the expected title on 22 of 22 fitted landmark sequences and abstained on 13 of 13 fitted distractors. The maximum absolute difference across logits and similarities for two synthetic PyTorch versus WASM fixtures was 0.00000477. These checks do not estimate recognition quality on a webcam. Test with consenting fluent signers outside training before making accuracy claims. Record false triggers per minute, per-class recall, macro F1, confusion pairs and median and p95 end-to-text latency separately. Do not rely on this preview for consequential decisions.

## Reproduction with separate permission

Follow the [Python environment setup](training-pilot.md) and obtain authorized access separately. In the same shell, set IMOBRIDGE_PILOT=v2 before running ai/pilot_sources.py with --authorized-training and ai/extract_hands.py. Run ai/train_live.py instead of the original training script. The output is in private/uzsl-v2/model. Review the contract before updating the tracked JSON. Run npm run assets and node tests/uzsl-parity.mjs. Set PRIVATE_DIAGNOSTIC=1 only during the private run for the optional offline in-sample check. Remove temporary clips and landmark arrays after verification. Keep consent and release evidence outside Git.

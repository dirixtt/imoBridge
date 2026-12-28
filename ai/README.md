# AI component · admission checklist

The [UzSL Beta](../docs/uzsl-live.md) adapter uses the v2 weights from Vercel. The fallback in packages/recognition/index.ts abstains. The [static shortcut classifier](../docs/gestures.md) runs independently and has no verified linguistic mappings.

The [private pilot](../docs/training-pilot.md) uses an independent hand-based network with a [1, 24, 2, 43] input. It is incompatible with the upstream [1, 32, 708] UzSLR contract. Keep it outside the public web assets. The following admission checks apply before a live release.

1. Obtain a written grant for the exact code, training material, derivative data, label map, weights, browser inference and any distribution. Get a trusted ONNX export and expected SHA-256 digest from the rights holder or a reviewed export from an authorized PyTorch training run. Never load an untrusted pickle or checkpoint.
2. Keep artifacts outside source control. Compare the independent digest with Get-FileHash -Algorithm SHA256 on Windows. Match manifest version, ordered labels, input shape, landmark order, units, handedness, mirror convention, missing-point masks, sample rate, window size, normalization, thresholds, stability and neutral/reset rules. Reject missing or mismatched fields.
3. Before wiring an adapter, run Python and browser preprocessing on the same approved non-identifying fixture. Compare intermediate tensors, logits and abstention decisions with a recorded tolerance. Use ONNX Runtime Web WASM CPU in a worker. No GPU dependency.
4. Validate both form and intent with fluent UzSL users. Collect idle motion, unknown gestures and transitions as negatives. Split by signer before augmentation. Report signer counts, per-class recall, macro F1, confusion pairs, false activations/minute, median and p95 latency. Include empty, uncertain and unseen-signer trials.
5. Require calibrated stable predictions and neutral return or deliberate reset for repeats. Offer intentional repeat and editable manual approval. No automatic speech by default, no inferred missing words. A supported Salom trial requires a validated mapping.

Future collection sessions must be separate from calls. Provide a validated reference, countdown, five initial repetitions, preview, reject, delete and explicit export. No collection feature exists in the prototype.

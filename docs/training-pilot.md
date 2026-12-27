# Offline training protocol

Use only data explicitly authorized for training. Keep all recordings, landmarks and resulting weights private. The repository contains code and synthetic tests only. A successful run cannot establish accuracy on new signers.

## Experiment design

This is an engineering exercise for an isolated dictionary example. It is separate from the personal pose shortcuts and the upstream UzSLR network. The public dictionary supplies titles and demonstrations. It provides no verified signer group assignments for this pilot. Neither performer IDs nor identities are inferred. Keep all sources together on the training side. Use zero validation and zero test clips. Do not split frames, variants or repetitions of the same video between sets.

- Use catalog entry IDs 229, 851, 335, 877, 233, 1805, 1727, 1731, 1742, 1755, 1778, 1803, 1811 and 1818. Group by exact Uzbek title for this experiment only. Entries 586, 1067 and 140 supply unrelated training gestures for the other class. This does not cover all unknown signs, idle hands or transitions.
- Decode with FFmpeg at 8 Hz, up to 20 seconds, RGB frames padded to 512 × 288. Compare file digests and hashes of the decoded frame streams to identify exact duplicates. Different bytes cannot establish independent signers. Use MediaPipe Hand Landmarker float16 v1 on CPU, same pinned asset as the fallback in the browser. Extract unmirrored xy, ordered by wrist x per frame. A single hand occupies slot zero. Missing hands have zero coordinates and a zero presence bit. Hands can swap when they cross. There are no face or body signals.
- Require at least eight frames containing a hand and at least 20% coverage. Trim leading and trailing empty frames. Resample to 24 nearest frames with half-up rounding. Retain interior gaps. No generative augmentation. The temporal convolution network uses wrist-relative xy, scale from middle-finger MCP distance, wrist location and first differences. Output logits cover dictionary titles and an explicit other category. Whole-clip classification cannot determine sign boundaries in a continuous call.
- Fit with PyTorch on CPU using 100 full-batch AdamW steps, seed 2317 and inverse-frequency weighted cross entropy. The loss and matches on training examples are diagnostic only. No calibrated thresholds or live predictions. Export ONNX opset 17 with a companion manifest. The private model is deliberately absent from the app and source archive.
- Check the temporal sampler on an artificial 41-frame sequence in Python and Chromium. Compare raw PyTorch logits on two synthetic fixtures with a dedicated ONNX Runtime Web WASM worker. Reject a digest mismatch or any absolute error of 0.0001 or more. The benchmark times 20 single-threaded forward passes after two warm-up runs. It excludes video decoding, tracking, temporal sampling, model startup and user review.

## Reproduce in a private environment

Use an authorized copy of the catalog and ensure the applicable training permission covers the planned use. Run from the project root on Python 3.12 with Node 24, npm, FFmpeg, curl and a CPU build of PyTorch. On Linux MediaPipe also needs libEGL and libGLESv2 even with CPU inference. The example uses Windows PowerShell.

```powershell
npm ci --ignore-scripts
npm run assets
npx playwright install chromium
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --only-binary=:all: torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install --only-binary=:all: -r ai/requirements-pilot.txt
.\.venv\Scripts\python.exe ai/pilot_sources.py --authorized-training
.\.venv\Scripts\python.exe ai/extract_hands.py
.\.venv\Scripts\python.exe ai/train_pilot.py
node tests/pilot-parity.mjs
```

Training is never invoked by starting the application. File paths under private/pilot are excluded from version control. Store temporary media and sensitive keypoints only for the duration of the run. Remove source clips and arrays after verification. Retain the manifest, source provenance, aggregate metrics, synthetic fixtures and resulting model privately until superseded or consent changes. No raw tensors from the dictionary are needed to rerun the browser check. Keep private outputs and the code handoff separate.

## Admission to the live translator

Verify forms and intended meanings with fluent signers. Confirm and document separate training and release terms for any new material. Establish pseudonymous signer groups with consent. Partition entire people into training, development and held-out test groups before augmentation. Collect multiple people, repeated examples, transitions, neutral movement and unseen gestures. Calibrate rejection thresholds and require stable predictions, neutral return and manual review. Measure macro F1, per-class recall, confusions, false activations per minute, and end-to-end latency before enabling recognition in calls. Do not map Salomlashish automatically to the greeting Salom.

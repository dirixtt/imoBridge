# UzSL • Face and shoulders experiment

> Historical notes. The app now uses the [one-example classifier](uzsl-fewshot.md). The results below treated clips with two performances as one sign.

UzSL Beta starts with **Yuz va yelka · sinov** enabled. Open **Sozlamalar** to change it. Frame the entire face, both shoulders and both hands. Green dots mark the nose, mouth corners and shoulders when the overlay is on. For the isolated test, turn off **Ketma-ket ishoralar · sinov**. Sign one dictionary entry, then lower the hands out of frame briefly or use Finish sign. Check the suggested title against the intended meaning. The user must explicitly add it. Only an explicit speech action can start speech. Disable the option to restore the original hand model, especially if processing is too slow.

## What changed

The hand-only model uses a wrist position in the image. A hand near the mouth and a hand near the chest may occupy the same pixels in different framings. The optional model also uses five fingertip offsets per hand relative to a face origin and a shoulder axis. Pose Lite detects landmarks locally, without face recognition, face mesh, images stored to disk, or server inference. This model does not interpret facial expression. Phone sensor orientation, occlusions, sign boundaries and signing styles remain potential sources of error.

- The vision worker requests one pose at most every 250 ms, using the same unmirrored frames as Hand Landmarker. Only indices 0, 9, 10, 11 and 12 cross the worker boundary. No cached references cross a pause. Missing or low-visibility anchors interrupt the unfinished movement instead of finishing it.
- Use a weighted nose and mouth center (2:3:3) at (0.5, 0.34) in a canonical 16:9 image. Align the shoulder axis horizontally in pixel space. Scale the shoulder span to half the image height. Require visibility of at least 0.5, horizontal span at least 0.12 image heights, slope at most one and face center at least 0.04 above the shoulders. Pack by normalized wrist x with two presence bits. The model receives [1, 24, 2, 43] at 8 Hz. Missing hands are zero.
- The [contract](../packages/recognition/uzsl-context.json) pins the new weights, hand and pose task digests, thresholds and vocabulary. The two models share [time-v3 segmentation](uzsl-live.md). The strict cutoff is 0.92, raised to 0.945 for the [paired Tanishmoq prototypes](uzsl-variants.md). The same background and disagreement vetoes apply. Even unanimous votes are review-only. Percentages are uncalibrated scores across 21 classes.

## Original context training and reproducibility

The private inventory is the same set of 35 SHAROIT PLYUS clips as v2. Eighteen titles have one demonstration each and two have two each. Thirteen clips are distractors. No new signer recordings were collected. Signer count is unknown, validation and test sets are empty. Use the authorized private inventory only. Reserve unseen signers for future evaluation before augmentation. Never split variations of one clip between training and test.

For this run the extractor checked the original file hashes and processed RGB only at 512 × 288 and 8 Hz. All 1,491 frames had five references passing the visibility check. The original network was trained from scratch on CPU with seed 2317 for 360 AdamW steps. Training includes temporal crops, strides, speed warps, scale perturbations, residual translations and landmark noise. These variants do not increase the number of independent examples.

With the private inventory and approved local Python environment, run the following in a private workspace. The extractor uses Linux anonymous video files. Use a new, empty temporary directory for the arrays and remove it after diagnostics. With no training access, use the pinned Vercel weights via npm run assets.

```sh
umask 077
export PRIVATE_TRACKS="$(mktemp -d /dev/shm/imobridge-context.XXXXXXXX)"
.venv/bin/python ai/extract_context.py
.venv/bin/python ai/train_context.py
# Fit the current prototypes using both original frozen networks.
.venv/bin/python ai/train_variants.py
.venv/bin/python ai/train_phases.py
# Check private/uzsl-variants/ against the release contracts.
# Never overwrite the current release without verifying the digest and results.
npm run assets
CHROMIUM_PATH=/usr/bin/chromium PRIVATE_DIAGNOSTIC=1 node tests/context-parity.mjs
```

The optional replay reads local arrays, blocks external network requests in Chromium and reports aggregate counts. Running without PRIVATE_DIAGNOSTIC uses synthetic fixtures only. The new model stays outside Git. Initial Vercel distribution uses the approved release/uzsl-context.bin. Later Git builds retrieve the digest-addressed ONNX file from the production domain and check its SHA-256 before publishing.

## 2026-12-28 • In-sample diagnostics only

Each row replays all 35 training clips through the time-based segmenter and real ONNX Runtime Web in Chromium. Count exactly one correct decision per target clip. Count either an automatic match or a review suggestion for v2 and only review suggestions for context. The transformations act on detections, before packing. They simulate geometry without retesting the detector, cropping the pixels, adding signers or measuring phone performance.

| Transformation | v2 correct / 22 | Context correct / 22 |
| --- | ---: | ---: |
| Original | 22 | 22 |
| Scale 0.72, offset (0.09, 0.12) | 22 | 22 |
| Scale 1.14, offset (−0.05, −0.015) | 22 | 22 |
| Roll −15° in pixel space | 18 | 22 |
| Roll +15° in pixel space | 18 | 22 |

The four misses in each v2 tilt replay were abstentions. Neither system matched any of the 13 fitted distractors per transformation. This cannot estimate false positives in a call or accuracy on new people. The whole network and preprocessing changed together, so the comparison does not isolate the cause of the differences.

The TS and Python preparers agreed on a synthetic fixture. Maximum absolute output error between PyTorch and browser ONNX on two synthetic inputs was 0.00000287 or less. As a separate check, two original training videos were decoded locally at 512 × 288 and fed to the actual Chromium MediaPipe worker on an 8 Hz media clock. The new model suggested Rahmat and Yordam respectively. No reference was lost in 87 frames. This was an offline replay without timing guarantees. Temporary input files and extracted arrays were removed.

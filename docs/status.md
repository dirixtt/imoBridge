# Prototype status

## Available locally

- Editable messages, undo, mute, output selection, test tone and playback of a local recording. Optional Azure synthesis requires server credentials and sends confirmed text to Azure.
- On-device dictation in Uzbek, Russian and English using separately downloaded Vosk models.
- Two-hand MediaPipe tracking and seven static poses for personal shortcuts. The user supplies the phrases and confirms insertion.
- Optional dictionary search with a separately authorized local index. Demonstrations require an internet connection.
- Offline CPU training and ONNX parity tools for authorized experiments. The [experimental 20-title model](uzsl-live.md) runs in a dedicated browser worker. No examples or landmark arrays are distributed.

## Pending verification

The camera has no validated UzSL classifier. Recognition of a signed greeting needs fluent signer review, evaluation with unseen signers and calibrated rejection of unknown movements. See the [model checklist](../ai/README.md).

Physical camera and microphone checks, Windows audio routing, live Azure synthesis and remote listening in Telegram Desktop, Google Meet and Zoom Web remain pending. Follow the [call checklist](call-tests.md) for each client. Local playback cannot confirm what a remote listener hears.

## 2026-12-28 update

Reconciled the public 20-title build with Git and removed the 35 temporary clips and 35 extracted arrays from the v2 experiment. Added local input, preview and analysis counters, slower idle polling and newest-frame dispatch. See the [reproducible camera comparison](camera-performance.md). The model and supported vocabulary are unchanged.

## 2026-12-28 follow-up

Moved the hand overlay out of the React update loop, preserved all recognition inputs and fixed fractional FPS readings under 2 FPS. Added two-hand and isolated rendering benchmarks. A loaded synthetic two-hand run reproduced 1 FPS. UI layout work fell, while two-hand analysis remained around 2.3 FPS with higher aggregate CPU on this host. See [camera results](camera-performance.md). Physical-device diagnosis and validation with unseen signers remain pending. No model or vocabulary changes.

## 2026-12-28 • UzSL session update

Separated two-hand tracking from personal pose recognition, retained ONNX across pauses and added the latest 12 source words alongside the editable draft. The synthetic regression test checks that delayed replies do not append text after resuming. It also checks source word order after editing and clearing. The model, thresholds and 20 supported signs are unchanged. [Camera measurements](camera-performance.md) show faster resume, mixed host performance and a remaining cold-start cost. Next, profile the first frame and steady-state hand tracking on the target laptop with a live call before choosing further optimizations.

## 2026-12-28 • Dictionary recognition at low frame rates

Updated the [decision policy and replay comparison](uzsl-live.md) for the same 20 SHAROIT PLYUS titles. At a simulated 3 Hz, automatic matches on the 22 fitted target clips increased from 15 to 20. Sparse and borderline matches require confirmation. Added manual sign completion and a neutral lock. All 35 temporary arrays and the temporary media were removed. The 39 unit tests, five targeted browser tests, two synthetic parity fixtures, type checking, lint and both builds passed. The next checks need independent consenting signers and a real laptop camera.

For the [camera benchmark](camera-performance.md), two local builds used Chromium 156 with the same two generated hands at 640 × 480, two logical CPUs and 12 seconds per run. With the new interval counters, fcd199e versus the update measured 22.58 → 23.00 input FPS, 21.49 → 22.17 preview FPS, 4.00 → 4.75 analysis FPS, 152 → 149 percent CPU on a one-core scale and 2 → 1 intervals over 550 ms. Both hands were present on all 48 and 57 analyzed frames. Median / p95 MediaPipe time was 212.6 / 416.3 → 173.3 / 390.2 ms. The separate three-pass blank ONNX probe took 11.6 / 235 → 5.5 / 13.1 ms. An earlier run in reverse order with fallback fonts on the baseline measured 4.08 → 4.50 analysis FPS. The vision graph was unchanged and host load varied. Treat these timings as a regression check. Camera-to-text latency and performance during a call remain unmeasured.

## 2026-12-28 • Live dictionary scores

Added live and final top-three scores, manual title selection on eligible rejections and review-only recovery for intervals above 550 through 1100 ms. The [interruption diagnostic](uzsl-live.md) recovered six suggestions on six fitted examples with a simulated stall. The approved model and 20 supported titles are unchanged. Temporary clips and 11 hand arrays were removed. Both builds, 42 unit tests, seven targeted browser checks and two synthetic parity fixtures passed. Testing with new signers and physical cameras is still pending.

## 2026-12-28 • Camera preparation and hand tracking

Added native frame transfer for supported UzSL cameras and separate preparation and tracking timings below 8 analysis FPS. [Four synthetic 480p runs](camera-performance.md) averaged 4.67 → 5.17 analysis FPS. The 10–15 FPS target remains open. Next, profile MediaPipe under sustained one- and two-hand movement and test on a physical Windows laptop. Model, title list, thresholds and personal shortcuts are unchanged.

## 2026-12-28 • Face and shoulder experiment

Added the [optional context model](uzsl-context.md) for the same 20 SHAROIT PLYUS titles. It always requires explicit approval. On two simulated ±15° roll transformations of the fitted clips, correct matches went from 18/22 to 22/22 per direction. No unseen-signer evidence yet. Next, compare both modes on authorized phone recordings by new signers with per-title recall, distractors and FPS under the same conditions.

## 2026-12-29 • Multiple signs in view

Implemented [rolling review](uzsl-stream.md) for both existing ONNX models. The forward Rahmat → Yordam training-clip join now yields both titles in order. Both models still trigger on reversed movements and miss Tanishmoq. No signer-disjoint accuracy estimate. All eight temporary arrays removed. Both production builds, lint, type checking, 50 unit tests, 24 browser tests and synthetic parity checks passed. See [480p timings](camera-performance.md). Next, test natural transitions, direction and negative examples with new signers.

## 2026-12-29 • Rolling review after a stall

Preserved duplicate suppression through tracking stalls and missing body references. Removed repeated motion calculations and redundant scans on neutral. Both ONNX models suppressed a second Rahmat across a simulated gap and kept the deliberate repeat after neutral on training material. Reversed motion still produced false suggestions. See [stream-v2 evidence](uzsl-stream.md) and [camera timings](camera-performance.md). Both builds, 56 unit tests and 25 browser tests passed. Four temporary arrays were removed. Next, measure start-up cost on a low-power physical device and test motion direction on consented signer-disjoint sequences.

## 2026-12-29 • Motion direction and phase order

Added the [shared local motion verifier](uzsl-phases.md). On 22 training examples reversed in time, rolling triggers fell from nine to zero with hands and eight to zero with context. Both retained 20/22 matches at ordinary speed. Reordered segments still cause errors, and double-speed rolling hand matches fell from 19 to 18. The 35 temporary arrays were removed. Both builds, lint, type checking, 58 unit and 27 distinct browser checks passed. Next, evaluate natural direction contrasts and real phone timing on new signers before making accuracy claims.

## 2026-12-29 • Release timing and dictionary performance

Both modes now check pauses between model samples. On generated 10–15 FPS sequences, correct repeat separation improved from 75 to 180 out of 180 cases per mode. Brief hand returns prevented unintended splits in 180 cases, up from 146. Replays of three authorized training examples were unchanged. All three temporary captures and arrays were removed. Opening a dialog pauses analysis while keeping the preview live. See [release checks](uzsl-stream.md#release-timing) and [CPU measurements](camera-performance.md). Lint, type checking, both builds, 63 unit tests, 28 browser tests and three parity checks passed. Next, address reordered movement in rolling review and evaluate on independent signers.

## 2026-12-29 • Paired prototypes and phase training

Fitted the two Tanishmoq prototypes for both classifiers and trained the shared verifier for 100 extra steps with partial reordered windows. The [training replay](uzsl-variants.md) recovered both previously missed rolling examples in each mode. Hand-only rolling triggers rose from four to five after swapping the halves of a movement. All 14 offline browser cases passed and the maximum synthetic output difference from PyTorch was below 0.000004. Both builds, lint, type checking, 63 JS tests, three Python tests and 28 browser tests passed. See [CPU timings](camera-performance.md) for the eight synthetic 480p runs. Removed all 35 temporary arrays and transient media. Next, collect consented signer-disjoint sequences including Tanishmoq, visually similar negatives and natural transitions.

## 2026-12-30 • Long gestures and two or three consecutive signs

Trained [StartNet for rolling review](uzsl-stream.md) and expanded both recognition buffers to 16 seconds. Isolated gestures from 12 seconds onward always need manual review. For 22 artificial triples with changing speed, exact sequences increased from 18 to 20 with hands and from 20 to 22 with body references. Both models returned the intended titles on all 22 artificially stretched 14-second isolated examples. The old time limit rejected them all. These tests reuse training clips. Real transitions, new signers and a phone camera still need evaluation.

Compared the previous and updated hosted builds in Chromium 156 on two logical CPUs. Ran old, new, new, old for 12 seconds each after warmup, with two generated moving hands and real MediaPipe and ONNX workers in rolling mode. The table averages the two individual results per version. CPU percentages are relative to one logical core. Timing cells give the mean of each run's median and p95 in milliseconds.

| Synthetic 640 × 480 source | Previous | Updated |
| --- | ---: | ---: |
| Received FPS | 23.58 | 23.75 |
| Preview FPS | 23.62 | 23.71 |
| Completed hand analyses per second | 9.25 | 9.42 |
| Vision worker ms | 103.9 / 136.6 | 104.7 / 133.8 |
| Live recognition worker request ms | 8.0 / 24.6 | 10.1 / 28.0 |
| Chromium CPU | 130.5% | 131% |
| Gaps beyond the tracking limit | 0 | 0 |

The 1 FPS report did not reproduce. Vision still dominates. These runs are below the 10–15 analysis FPS target and do not establish a speedup. Worker time excludes user motion, release and end-to-text delay. The measurements support keeping inference on-device. Reproduce with two local static builds and set `BENCH_URL` per build, `ROLLING=1 MOVE_PALM=1 PALM_FIXTURE=2 BENCH_MS=12000` for `npm run bench:vision`.

## 2026-12-30 • Camera startup and pose processing

The [camera experiment](camera-performance.md) reproduced 1 FPS in a constrained two-core run with body references enabled. A stale first-frame result could block the first sign until release. Corrected that startup path, kept raw completion counts and added localized advice. Context mode can now compute hands and body in parallel on the same frame with serial fallback. In four synthetic moving-palm trials, mean context analysis changed from 3.17 to 5.46 FPS with CPU from 153% to 161% of one logical processor. Matched all 48 local graph comparisons. Measurements vary with host load, and the 10–15 FPS goal remains open. No change to the 20 dictionary labels or weights. The previous experiment's media and extracted arrays were absent. No new training media was fetched.

## 2026-12-30 · Batched word search and rolling transitions

[Stream-v6](uzsl-stream.md) checks nearby starts of a linked gesture and allows one independently verified retry for the same title after a phase mismatch. The two classifiers accept a batch of windows for one endpoint. Both still use local single-threaded WASM. The change preserves the 20 approved labels and all weights.

Across 198 constructed pairs and triples per classifier, exact ordered lists rose from 186 to 190 for hands and 191 to 194 for the optional face and shoulders mode. No unexpected words occurred in those groups. A separate reversed-middle control still produced an unexpected output in one of 22 trials per model. This is a fitted-data replay. Continuous signing by new people remains unverified.

In a paired local Chromium 156 probe, each worker received ten distinct synthetic windows and one onset trace. Alternating old and new calls for 60 measured pairs after 18 warmups gave median / p95 worker round trips of 8.3 / 31.6 → 4.5 / 17.7 ms for hands and 7.4 / 24.5 → 5.1 / 18.5 ms for context. The largest absolute difference in class scores or similarities across batch sizes 1, 3, 6, 10 and 16 was zero. Individual windows did not show a consistent speed benefit. The probe ran during offline extraction and does not establish camera throughput or time from sign completion to text.

## 2026-12-30 · Idle hand tracking

The default hands-only UzSL worker now compares still images locally after one second without hands. It checks motion on the newest capture, runs full detection periodically even without motion and discards its reference on hand entry or pause. The localized panel explains the lower idle rate. Only completed analyses count toward FPS.

In [eight synthetic 480p runs](camera-performance.md) against 567c454, mean Chromium CPU while idle fell from 86.5% to 46% of one core. With two moving palms, full analysis changed from 11.00 to 10.92 FPS and CPU from 124.5% to 126.5%. The first changed capture was analyzed and all 378 coordinate comparisons stayed within 0.00001 of the always-on worker. No sign model or label changed. Validation on real devices, including low-contrast hand entry and natural transitions by unseen signers, is still pending. The earlier temporary training videos and extracted arrays were absent on recheck.

## 2026-12-31 · Tracking the second hand during transitions

The [camera worker](camera-performance.md) can recover a second hand that disappears immediately after entering at the image edge. Both UzSL modes now compare the closest visible hand assignments for motion only. The model inputs, 20 supported labels, confirmation and speech controls are unchanged.

In a generated entry sequence, correct hand counts rose from 59/60 to 60/60. The difficult capture took 190 ms instead of 79 ms. At 480p the final two-palm comparison measured 10.31 → 10.06 analyses/s and 128.5% → 127% of one core. The [motion gate](uzsl-stream.md) avoided unnecessary searches in 66 of 96 synthetic still-hand controls and continued to admit all 144 moving controls. Replaying 35 approved training recordings with constructed joins preserved 190/198 exact sequences for hands and 194/198 for context. One unexpected result remains in 22 reversed-middle controls per mode. All temporary training media and arrays were removed. Next test fast entries and direction changes on natural sequences by consenting people outside training.

## 2026-12-31 · Sequence startup and mobile settings

Fresh sessions start with sequence review, face and shoulder references, overlay and mirroring enabled. Camera, mic, clipboard and audio still require user actions. Settings now contains the input mode and audio output controls. The FPS badge expands diagnostics. The editor is visible in the first 390 × 844 viewport. Scores appear only after an inference result.

Reproduced the misleading missing-model notice before camera start and during pause. Idle sessions now show the vocabulary without a load error. Required ONNX files load together, each with a bounded retry and digest check. A failed sequence or context file offers an explicit mode change. No failed check permits inference with that file.

Linux WebKit 27.2 had WebGL on a page canvas but no worker WebGL. MediaPipe failed on frames even though the ONNX runtime worked. The compatibility path runs CPU tracking with page canvases in this case and retains the dedicated UzSL worker. This may reduce UI responsiveness on slower devices. A fresh synthetic 640 × 480 palm stream reached one tracked hand and the expected framing request with all three models loaded. Chromium also passed interrupted downloads, tampered model checks and the simulated page-only path. No physical phone, new signer accuracy or call quality was verified. The model weights and vocabulary are unchanged.

## 2026-12-31 · Recover from missing runtime scripts on a fresh device

In a fresh Chromium profile on 65982f9, a single HTTP 503 for either the ONNX Runtime bootstrap script or its module stopped the session. The model file retry did not cover either script. The app now replaces the failed UzSL worker once after 500 ms within the same startup deadline. No inference request is replayed. Model digest checks, camera consent and the sequence review requirement are unchanged. Both injected failures recovered with real browser inference assets and a generated palm. A sustained outage still needs a manual retry.

On a two-CPU Linux host the previous and candidate builds each ran twice in Chromium 156 in ABBA order. Use CONTEXT=1 ROLLING=1 MOVE_PALM=1 PALM_FIXTURE=1 BENCH_MS=9100 with npm run bench:vision. The 640 × 480 synthetic stream contained a moving palm and no face, so the correct state was a framing request. Mean input, preview and completed analysis rates were 23.56 / 23.51 / 6.87 FPS before and 23.59 / 23.43 / 6.37 after. CPU used 1.46 and 1.48 cores respectively. All 125 and 116 analyzed frames detected the palm. There is no demonstrated sustained FPS gain. Median hand processing in the updated runs took 135–169 ms per frame. A separate three-window ONNX check with synthetic inputs took 2.8–3.6 ms median and 8.3–15.9 ms p95 versus 2.4–4.2 and 8.2–11.9 previously. No timing here measures a real signed phrase or unseen signer accuracy.

Tracking and classifier startup now overlap after video permission. In two cold trials per build with 400 ms injected on each /vision/ and /uzsl/ request, median time for both the model and first tracking result went from 6.98 s to 5.23 s. Without the injected delay, four local trials per build gave a classifier median of 2.72 s to 1.29 s but combined readiness of 2.72 s to 2.89 s. Treat this as a tradeoff for fresh devices on slower connections. The first hand processing call alone took 1.02–1.17 s in the new benchmark runs, which can depress the initial FPS window. No physical phone or call was measured. Keep tracking on device and investigate the per-frame hand cost next.

## 2026-12-31 · Track a fast second hand and reduce idle work in the default mode

Hand tracking can start alongside the independent pose worker. With 350 ms of injected delay per vision and model request, two local trials per version averaged 4.58 → 3.74 seconds to first tracking. The default mode now rechecks a narrow case of fast second-hand entry and avoids repeated empty-frame detection while preserving body updates. Correct hand counts on generated captures improved from 59/60 to 60/60 at the cost of an extra pass on the difficult capture. The FPS panel reports local classifier round trips separately from hand and body costs.

In [controlled 480p tests](camera-performance.md) Chrome CPU during quiet periods dropped from 1.30 to 0.88 logical cores in paired tests, with mean wake time rising from 207 to 223 ms. Independent processes did not show that CPU drop. Active analysis averaged 7.91 → 7.74 FPS with one moving synthetic palm. The next step is to reduce hand detection cost and verify movement onset on physical low-power devices. No new model, signer recordings or vocabulary. Continuous signing accuracy remains unmeasured.

## 2026-12-31 · Recover from a 1 FPS camera track

Compared with ded6ae8, a camera delivering a confirmed low rate can request a faster rate once at its existing dimensions. A cold tracker, slow analysis, pause or stopped feed alone does not trigger recovery. On a synthetic 480p camera starting at 1 FPS, the default mode averaged 1.05 → 7.85 completed hand checks/s and 29.5% → 145% of a logical CPU. In hands-only mode, live classifier calls rose from 0 to 60 over two ten-second windows. Across both modes, gaps over 550 ms fell from 39 to 0. See [procedures, controls and limits](camera-performance.md). The normal-rate controls do not establish a throughput improvement. No new model or signer data. Check real camera settings, exposure and CPU during a call next.

## 2027-01-01 · Recover fresh frames when preview notifications slow down

Compared with 2eac6f8, the default mode averaged 0.95 → 9.7 analyses/s on a generated 480p stream delivering nearly 24 FPS with one preview notification per second. Chromium CPU rose from 53.5% to 136% of one logical core. Across both UzSL modes, gaps over 550 ms fell from 35 to zero. With a separate 2 FPS source lacking preview callbacks, skipping repeated frames cut CPU from 114.5% to 37%. See [the measurements and controls](camera-performance.md). No changes to models, vocabulary or data collection. Measure hand computation and end-of-sign latency on low-power hardware next.

## 2027-01-01 · Recover wide video on slow preview callbacks

UzSL can now check source timestamps before resizing widescreen frames when preview notifications lag. The normal preview path is unchanged. Compared with c747398, two ten-second trials per mode with moving generated palms at 854×480 and about one callback/s averaged 0.95 → 5.35 analyses/s by default and 1.00 → 5.89 with hands only. Gaps over 550 ms fell from 35 to zero. Default browser CPU rose from 61% to 145% of one logical core. [Paired checks and limitations](camera-performance.md) include an unchanged miss at an abrupt cut and CPU-related stalls. No model or vocabulary changes. The 10–15 FPS target and phone checks remain open. Next, reduce hand computation without missing the arrival of a second hand and check sign sequences on unseen signers.

## 2027-01-01 · Recognize a sign shown once

Dictionary clips contain two performances each, and the former phase model rejected a single one. Replaced the classifiers with an [encoder pretrained on Slovo](uzsl-fewshot.md) that compares a sign with its dictionary example. One sign at a time with hands only is now the default, with the closest words offered as buttons. A physical webcam test is still pending.

## 2027-01-01 · Propose the closest word instead of “other”

A first live trial ranked “other” above the signed word. The app now [proposes a clearly leading word](uzsl-fewshot.md#proposals-below-the-strict-gate) for confirmation.

## 2027-01-01 · Insert words at once and speak on the hosted demo

The recognized word is shown as a large caption under the video and enters the draft without confirmation in every UzSL mode. One tap replaces or removes it. The hosted demo gained a speech endpoint that stays off until Azure credentials are set. It was built with the Vercel CLI and checked against a mocked Azure reply, not the real service.

## 2027-01-01 · One-screen app with glass panels

The page no longer scrolls. The camera fills the stage, and the message, tabs and recognized word float over it as translucent panels. A computer shows the message beside the picture, and dialogs rise as sheets on a phone. Light and dark themes follow the system. A web manifest and icons allow adding the app to the home screen. Blurring did not lower the analysis rate in one alternating headless check (8.1 with, 7.4 FPS without, within noise). No physical iPhone was tested.

## 2027-01-01 · Average two sign encoders

A second encoder that sees finger angles and was trained with simulated camera faults now works beside the first. With unseen Slovo signs and people, 20-word accuracy rose from 84.8% to 88.6%. Across two UzSL dictionary signers and 47 words it rose from 66.0% to 69.7% under simulated faults. The final app rule changed little. See [all figures and limits](uzsl-fewshot.md#checks). Real camera trials with several signers come next.

## 2027-01-01 · First vocabulary batch

The list grew from 20 to 35 words: family, health, travel, shopping and common verbs. In a two-signer simulation right insertions went from 79% to 76% and wrong ones stayed at 8%. A 50-word version was rejected because wrong insertions rose to 14%. See [selection and limits](uzsl-fewshot.md#growing-the-vocabulary). Real trials of the new words come next.

## 2027-01-01 · Quieter phone screen

The phone screen now shows the camera edge to edge, one capsule for pause and stop, the recognized word and one sheet with the message. Other sections moved to a menu. The analysis rate and raw scores appear only with “technical details” on in settings. Colours follow the iOS system palette. Checked in headless Chromium, not on an iPhone.

## 2027-01-01 · Continuous translation by default

Signs no longer need a pause between them. Assembled phrases by another dictionary signer gave 72% right words, up from 66%, and single signs 77%, up from 65% in the previous sequence mode. See [method and limits](uzsl-fewshot.md#signing-without-pauses). RollingSigns and the phase verifier remain only for comparison tools. Next, record real phrases by several signers.

## 2027-01-01 · 90 words

The vocabulary grew from 35 to 90 words by adding only signs unlike the ones already listed. On another signer, right words stay within 2 points, while surplus words rise from about 5% to 10 to 15%. Fine-tuning on the whole dictionary gave no gain. See [results](uzsl-fewshot.md#ninety-words).

## 2027-01-02 · Recording page

Added `/record`, where a helper shows each of the 90 words once without touching the phone. Only hand points are stored, on the helper’s device, and only the helper can send the file. `ai/signers.py` checks the files and tests the model on each new person. See [recording](recording.md). Checked with dictionary video in headless Chromium, not with a real helper or on an iPhone.

## 2027-01-02 · Offer sentences and collect linking words

Recognized words can now become a sentence. After a pause the app offers one or two readings, and the person chooses. The step uses the Anthropic API through a server endpoint that stays off until a key and a model are set. Consent is asked first. It was checked with synthetic replies only, so neither sentence quality nor delay is known. See [sentences](sentences.md).

The recording page now also asks for 32 words the dictionary lacks, such as "I", "where" and "no". The comparison script handles them once two people have recorded the same word. It was run on two synthetic files made from dictionary tracks, not on real helpers.

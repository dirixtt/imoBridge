# Camera diagnostics

Keep the camera panel visible and wait for the model to load. Compare several two-second windows, first without a hand, then with a moving hand. Repeat with the call client open. The counters are computed locally and cleared on pause or stop.

- Input counts frames delivered to the video element, including dropped frames, using the browser playback-quality counter. The physical sensor rate is unknown. If input is low, check lighting and competing camera clients.
- Preview counts video frame callbacks. These are opportunities to display a new frame. A busy main thread may miss callbacks. Keep the page visible. Unsupported counters show a dash.
- Analysis counts completed tracking results. Milliseconds show mean time from capture start to worker reply in that window. Low analysis with normal video suggests a processing bottleneck. Check CPU usage and power mode. The overlay FPS badge also refers to analysis.
- Open the FPS panel at any rate to see mean frame preparation time (including dispatch) and mean MediaPipe computation time for completed frames. These exclude worker scheduling and reply overhead. A hand tracker taking 1000 ms per frame limits analysis to about 1 FPS even when the preview is smooth.
- UzSL inference is the mean worker round trip for completed classification requests in the current two-second window. It includes message transfer and any requested motion checks. It excludes signing, framing, segmentation and confirmation. No number appears without a response. The app drops interrupted timings. Results do not count toward tracking FPS.
- UzSL samples up to 8 observations per second. A gap above 550 ms through 1100 ms restricts a sufficiently sampled movement to manual review. Longer gaps interrupt it until neutral. At 1 FPS many signs have too few observations to propose any title.

## Reproduction

Build the static demo with `npm run build:hosted` and serve `apps/hosted/out` on localhost. Set `BENCH_URL` to the local address and `CHROMIUM_PATH` to a Chromium executable if needed. Run `npm run bench:vision` with `PALM_FIXTURE=1` for a generated static palm and again without it for Chromium's generated camera. Use the same benchmark script for both builds. No real camera, microphone or call is used.

Each run warms up the tracking worker, then measures 12 seconds. The worker interval includes messaging. The dispatch gap runs from one reply until the next frame is sent, including frame preparation and any intentional rate limiting. Chromium CPU sums process time deltas across the window. 100% means one logical core. After stopping video, the benchmark measures ten three-pass ONNX worker round trips including motion verification on blank synthetic tensors following two warmups. This excludes segmentation, waiting for neutral and text display.

## 2027-01-01 • Widescreen video and slow preview callbacks

The previous recovery handled a 640×480 feed. A camera delivering 854×480 still triggered the older resize path, even though both are 480p video. On that path the page sent an ImageBitmap with no source timestamp. For safety the scheduler could not check for fresh frames between preview notifications. At one notification per second, analysis stayed at about 1 FPS.

With a healthy preview, the page still resizes wide images as before. When preview callbacks lag behind delivery and the worker confirms resize support, UzSL checks the source timestamp and transfers the current VideoFrame. The first extra check after an untimestamped bitmap establishes a reference. Only a newer capture can start supplemental analysis. The worker reduces the longer edge to 640 pixels, preserving aspect ratio and the old interpolation setting. It shares the resized image between the hand and pose graphs. Normal 640×480 captures require no resize. Only one capture can be outstanding. An older worker or an unsupported orientation keeps the previous page-side path. A rejected or incorrectly sized resize discards that capture, releases its resources and switches to the page-side path. The earlier slow-callback limitation can still affect these fallback paths. No new camera request or upload is required.

**Reproduction.** Use the loopback setup above with Chromium 156 on two logical CPUs, the same benchmark script for both builds and two moving drawn palms. The wide fixture adds side margins to keep the palms' pixel dimensions unchanged. A benchmark-only timestamp probe at bitmap creation measures repeated frames on the earlier path. It adds some work to that measurement.

```sh
WIDE_FIXTURE=1 PREVIEW_FIXTURE=slow PALM_FIXTURE=2 MOVE_PALM=1 ROLLING=1 CONTEXT=1 BENCH_MS=10000 npm run bench:vision
WIDE_FIXTURE=1 node tests/video-frame-parity.mjs
```

Repeat with `CONTEXT=0` for hands only. Omit `PREVIEW_FIXTURE` for normal callbacks. For the narrow control use `CONTEXT=1 PREVIEW_FIXTURE=slow` without `WIDE_FIXTURE`. Compare c747398 with this update. Each condition uses two ten-second windows per build in fresh browsers with the order of scenes reversed on the second pass. Baseline measurements preceded the final update. The table shows mean rates and CPU across browser processes (100% per logical core), followed by total capture intervals longer than 550 ms. A single number means the measurements agreed.

| Callbacks and mode | Delivered FPS | Preview FPS | Analyses/s | CPU % | Long gaps |
|---|---:|---:|---:|---:|---:|
| Wide, slow, default | 23.55 → 23.49 | 0.9 | 0.95 → 5.35 | 61 → 145 | 17 → 0 |
| Wide, slow, hands | 22.45 → 23.51 | 0.9 | 1 → 5.89 | 88.5 → 140 | 18 → 0 |
| Wide, normal, default | 23.19 → 23.3 | 22.69 → 23.2 | 5.90 → 7.2 | 156 → 148.5 | 0 |
| Wide, normal, hands | 23.25 → 22.95 | 23.1 → 22.75 | 5.7 → 6.9 | 147 → 141.5 | 0 |
| 640×480, slow, default | 23.75 → 23.60 | 0.9 | 7.35 → 6.75 | 153.5 | 0 |

**Interpretation.** With slow notifications on wide video, the default mode's median wait from a tracking reply to the next dispatch fell from 863.55 to 0.10 ms. The two modes together had 35 → 0 long gaps. Extra tracking work raised CPU usage. In hands-only mode the live classifier processed 0 → 58 requests. The updated mean of the per-run median / p95 was 8.05 / 17.15 ms for classification and 149.9 / 195.0 ms for hand computation. The wide context runs made no live requests because the generated input has no real face. Both palms were detected on 271/271 baseline and 507/507 updated wide captures. Neither build repeated a timestamp.

In the final wide build, all 225 captures measured under slow notifications went through the new path. All 282 measured at normal preview rates used the original page resize. Variation in the normal controls and in the 640×480 case cautions against attributing their changes to the update. The 10–15 FPS goal remains open.

**Quality and costs.** For a paired comparison, `WIDE_FIXTURE=1 node tests/video-frame-parity.mjs` alternates the two capture paths in one browser while holding the source still between snapshots. Over 30 synthetic frames, both paths returned identical hand counts, sides and 861 corresponding x/y locations with zero pixel error. Both missed one hand on frame 15 at a hard cut from one large palm to two smaller ones. Median / p95 capture-to-reply time across the last 26 captures was 135.4 / 190.7 ms for page resizing and 124.6 / 183.9 ms for worker resizing. The same coordinate comparison at 640×480 also had zero error.

The second-hand entry test (`CONTEXT=1` with `tests/entry-benchmark.mjs`) ran with context on the baseline and updated workers alternating over identical 640×480 bitmaps. Both had 60/60 correct counts for fully visible or absent second hands and zero misses on sustained pairs. Paired median / p95 hand time was 124.4 / 209.2 → 122.1 / 186.6 ms. These small differences do not establish a general speedup.

**Rejected trial.** Moving every wide resize to the worker gave mixed results at normal preview rates. Default analysis averaged 5.90 → 4.60 FPS, hands only 5.70 → 7.00 FPS. That unconditional policy was dropped. In one separate control at 640×480 where resizing never ran, tracking fell to 1.19 FPS. Median hand time was 657.7 ms, pose 553.3 ms and dispatch just 0.2 ms. Repeating that same build gave 5.8 FPS and median hand time of 150.6 ms. Host variability limits comparisons across processes. Slow preview notifications and a busy CPU are distinct reasons for a similar displayed rate.

These are generated images with no actual signer or call. Timings measure local CPU work and worker round trips. Neither real end-of-sign latency nor word accuracy on unseen people was measured. Moving the classifier off-device would leave hand detection on the device.

## 2027-01-01 • Fresh frames during slow preview notifications

On some browsers a video clock can advance for several animation ticks while the underlying frame timestamp stays fixed. Conversely, a healthy camera stream can produce many new frames between two preview notifications. These two cases need different decisions.

- When notifications are unavailable, check the delivery count before scheduling work. With no usable counter, fall back to playback time. Direct capture also checks the frame timestamp.
- In UzSL modes with direct WebCodecs capture, if the longer side is at most 640 pixels, input reaches 8 FPS and preview is below both 8 FPS and half the input rate, start checking for a newer frame. Check when the worker finishes and on a 70 ms timer. Send only a fresh image and discard a delayed notification for the same frame. Keep one analysis in flight and the existing 15 FPS cap. The timer stops on pause, stop, loss of direct capture or a recovered measurement window.
- The FPS detail panel flags this mode only after a supplemental frame finishes. Preview still counts notifications. A page that is hidden or fully suspended cannot use the timer to keep translating.

Compared the static builds of `2eac6f8` and this update using the same benchmark in fresh Chromium 156 processes on two logical CPUs. Use the local setup above and run the following with the working tree's benchmark for each build.

```sh
PREVIEW_FIXTURE=slow PALM_FIXTURE=2 MOVE_PALM=1 ROLLING=1 CONTEXT=1 BENCH_MS=10000 npm run bench:vision
```

Repeat with `CONTEXT=0` for hands only. For both controls unset `PREVIEW_FIXTURE`. The slow setting limits notifications to roughly one per second while the 640×480 canvas keeps delivering moving palms at about 24 FPS. With `PREVIEW_FIXTURE=missing` in hands-only mode the browser receives one requested frame every 500 ms and the notification API is disabled. Each case has two ten-second measurement windows per version, reversing order on the second pass. Allow ten seconds for the injected conditions to settle before measurement. Rates and CPU are means. Gaps over 550 ms and consecutive repeated capture timestamps are totals. CPU covers the whole browser with 100% per logical core.

| Notifications and mode | Input FPS | Preview FPS | Checks/s | CPU % | Long gaps | Repeats |
|---|---:|---:|---:|---:|---:|---:|
| Slow, default | 23.7 → 23.8 | 0.9 | 0.95 → 9.7 | 53.5 → 136 | 17 → 0 | 0 |
| Slow, hands | 23.6 → 23.7 | 0.9 | 1 → 9.75 | 45 → 128.5 | 18 → 0 | 0 |
| Unavailable, hands | 2 | — | 9.55 → 2 | 114.5 → 37 | 0 | 149 → 0 |
| Normal, default | 23.65 → 23.85 | 23.65 → 23.75 | 7.85 → 9.6 | 145.5 → 143 | 0 | 0 |
| Normal, hands | 23.8 | 23.8 → 23.75 | 8.85 → 9.15 | 131 → 130 | 0 | 0 |

Arrows show baseline → update. A single number means both versions measured the same value. The slow preview cases now spend more CPU processing real additional frames. Both generated hands were detected together on 389/389 updated checks under slow notifications. In hands-only mode, live classifier requests rose from zero to 59. The average of the two runs' median and p95 round trips was 5.15 and 11.6 ms respectively. The matching hand computation times were 98.4 and 128 ms. Offloading classification alone would leave that tracking cost in the browser. In the sparse case, 149 of 191 old results repeated the previous timestamp. All 40 updated checks were distinct within each run.

The control rates varied between processes. Supplemental polling is inactive there, so the control differences do not establish a general speedup. A generated pair of palms supplies no real face or torso for the default contextual classifier. That mode made no live classification requests. These checks measure scheduling, hand tracking and worker costs. They cannot establish word accuracy, end-of-sign latency, continuous translation quality, camera hardware behavior or performance in a call. Confirm on a low-power phone and computer with a consenting signer.

## 2026-12-31 • Recovery from a low negotiated camera rate

A steady 1 FPS can originate in capture, preview or processing. A cold hand computation can also take over a second. Only the first case can benefit from changing the camera rate. The app still requests an ideal 24 FPS initially.

After startup, the app checks two consecutive two-second windows on the same live track. Both need nonzero input below 8 FPS, a similarly low preview rate when available and a completed analysis whose mean time fits inside the input interval. A pause, a stall or a normal window breaks the sequence. If the camera itself reports a rate below 8 FPS and advertises a maximum of at least 10, the browser gets one request for 10–30 FPS with a preference for 24. Width and height stay fixed at the current values. Explicit min, max and exact frame-rate constraints are respected. Rejection keeps the current stream. The app never reopens the camera to do this. Changing recognition modes cannot trigger a second attempt.

**Reproduction.** Use the local static build and Chromium setup above. Set `LOW_RATE=1 CONTEXT=1 ROLLING=1 BENCH_MS=10000` and run `npm run bench:vision` with `PALM_FIXTURE` unset. Repeat with `CONTEXT=0`. This optional benchmark uses FFmpeg on PATH to create a temporary 24 FPS Y4M loop of two generated palms. Chromium uses it as a 640 × 480 virtual camera. The test changes the initial rate preference to 1 FPS and checks the negotiated setting. Chromium handles delivery and subsequent constraints. A measurement starts at least ten seconds after tracker readiness and after eight completed frames. A result can straddle a time-window boundary. No physical device, signer recording or call is involved.

**Comparison with ded6ae8.** Each mode ran in fresh Chromium 156 processes on two shared logical CPUs, in order old, new, new, old. CPU includes all measured Chromium processes. A value of 100% represents one logical core. Rates and per-run quantiles are averaged. Hand detections and gaps are totaled across both ten-second windows.

| Two synthetic moving palms | Context before | Context after | Hands before | Hands after |
| --- | ---: | ---: | ---: | ---: |
| Negotiated FPS | 1 | 24 | 1 | 24 |
| Delivered FPS | 1.00 | 23.95 | 1.10 | 24.00 |
| Preview FPS | 1.00 | 23.90 | 1.10 | 24.10 |
| Completed analyses/s | 1.05 | 7.85 | 1.10 | 8.55 |
| CPU, percent of one core | 29.5 | 145 | 28 | 128 |
| Hand time, median / p95 ms | 122.95 / 165.85 | 123.65 / 165.20 | 125.70 / 176.90 | 111.85 / 148.05 |
| Gaps over 550 ms | 19 | 0 | 20 | 0 |
| Both palms detected / analyzed | 21/21 | 157/157 | 22/22 | 171/171 |
| Live classifier requests | 0 | 0 | 0 | 60 |

Each updated trial renegotiated exactly once. The context model correctly requested framing because the generated scene had no face. In hands-only mode the old stream had gaps too long for live inference. After recovery, mean per-run median / p95 classifier round trips were 6.85 / 14.30 ms. These are timings for generated movement, with no claim of accuracy or sign-to-text latency. The increased CPU load reflects real work on many more captures. Only the newest available image is sampled when the tracker becomes free.

**Limits.** This reproduces an initial rate limitation under controlled conditions. A physical device can still have a different cause, such as low light, power saving, slow tracking or a stalled preview. WebAssembly SIMD was already selected by default on this machine. A local profile of one drawn hand took about 123 ms per frame after warmup with SIMD and 423 ms using the scalar runtime in a separate trial. The main cost remains hand tracking. Moving the word classifier alone to a server would leave this cost on the device.

**Normal-rate control.** The existing moving canvas tests requested 24 FPS without an initial restriction. For each scene, run two trials per build at 10 seconds with `ROLLING=1 MOVE_PALM=1 BENCH_MS=10000`. Use `PALM_FIXTURE=1` or `2` and set `CONTEXT` as appropriate. The second pair reverses the order. Values below compare the previous and updated builds.

| 480p scene | Input FPS | Preview FPS | Analysis FPS | CPU % | Gaps over 550 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| One palm with context | 23.70 → 22.50 | 23.75 → 22.30 | 8.50 → 6.85 | 140.50 → 144.00 | 0 → 1 |
| Two palms with context | 23.80 → 23.84 | 23.80 → 23.73 | 9.20 → 8.04 | 143.50 → 150.50 | 0 → 0 |
| Two palms, hands only | 23.70 → 23.70 | 23.64 → 23.70 | 8.95 → 8.80 | 131.00 → 130.00 | 0 → 0 |

The code that requests a new rate is inactive at normal input rates. The tracking and recognition worker bundles are byte-identical between builds. The shared host showed variable CPU and frame timing, including a long capture interval on the updated build. There is no demonstrated sustained speedup when the input rate is already normal. The 10–15 FPS analysis target and a physical phone check remain open.

## 2026-12-31 • Default sequence mode with face and shoulder references

Compared with f044933, supported browsers now start the independent pose helper and the hand graph together. Both must finish before the first capture. A single worker still loads the graphs sequentially if a helper cannot start. A paused or stopped session discards the empty scene. The tracker always processes the first capture of an epoch, a detected change and any capture due for a body refresh, even within 200 ms of the reference. The waiting badge appears only when the tracker actually skipped checks and no hand is currently detected. See the [idle algorithm](#2026-12-30--cpu-use-while-waiting-for-a-sign) for limits on subtle movement.

**Startup.** A mobile-sized Chromium page with a generated 480p palm loaded the previous or updated worker from a local static build. Each trial used a fresh profile and measured from the camera button click to the first tracking result. Two trials per build averaged 2.89 → 2.71 seconds locally. With 350 ms added to each vision and UzSL request, two trials each averaged 4.58 → 3.74 seconds. These small comparisons measure initialization on this host only.

**Fast second hand.** Run `CONTEXT=1 node tests/entry-benchmark.mjs` with local `BENCH_URL` and `REFERENCE_URL` as described below. Correct hand counts on generated captures changed from 59/60 to 60/60. The fast entry changed from one detected hand in 93 ms to both hands in 234 ms. All 60 steady pairs in each build returned two hands, with median / p95 of 99.2 / 123 ms and 100.1 / 137.4 ms. A retry can delay the next capture. Separate pose parity checks agreed on 48 captures. No signs or real participants were scored.

**Active tracking.** Set `CONTEXT=1 ROLLING=1 MOVE_PALM=1 PALM_FIXTURE=1 BENCH_MS=9600` with `npm run bench:vision` for a generated 640 × 480 moving palm at 24 FPS. Use two shared logical CPUs and Chromium 156. We repeated old, new, new, old on the same local port with fresh browsers. The second block includes the new timing display, closed by default. The table averages four runs per build and their individual median / p95 measurements. No face was present, so the app requested framing and made zero live classifications. The ONNX comparison uses three synthetic windows with order checks after tracking stops.

| Measurement | f044933 | Updated |
| --- | ---: | ---: |
| Delivered / preview FPS | 23.80 / 23.67 | 23.80 / 23.75 |
| Completed analyses/s | 7.91 | 7.74 |
| CPU, percent of a logical core | 142.50 | 141.75 |
| Hand time, median / p95 ms | 121.72 / 165.32 | 126.25 / 163.07 |
| Full tracking round trip, median / p95 ms | 122.75 / 168.12 | 127.38 / 164.25 |
| ONNX ×3 with order, median / p95 ms | 4.00 / 10.05 | 3.90 / 10.50 |
| Palm detected / analyzed | 304 / 304 | 297 / 297 |

Neither build skipped a moving palm check or had a measured interval over 550 ms after warmup. The first hand request before warmup took 639–1002 ms previously and 1093–1253 ms in the updated version. This can depress the initial rate. In these separate process trials the mean time until both tracking and classification were ready remained about 2.90 s. The hand graph dominates sustained computation. Moving the classifier to a server would leave this cost in the browser. The sustained 1 FPS report was not reproduced on this host.

**Live classifier timing.** One additional run per build used `CONTEXT=0 PALM_FIXTURE=2` with the other active settings unchanged. Two moving synthetic palms let the hands-only sequence model run 29 requests per build. Median / p95 round trip went from 8.1 / 20.8 ms to 6.4 / 22.5 ms, with 7.81 → 7.92 completed hand checks per second. Every completed check found both palms. These small samples measure local inference on generated movement. Time from a real sign to displayed text remains unknown.

**Waiting.** With `PALM_FIXTURE=0` two fresh processes per build averaged 11.25 → 4.42 completed checks/s. CPU did not fall in those trials (132.5% → 135%). Hand computation per capture roughly doubled and the first drawn palm took 240 → 358 ms to detect. The shared host varied considerably.

To isolate idle checks, run `node tests/context-idle-benchmark.mjs` on the updated local build. Within the same page, alternate the normal tracker with full detection forced on every capture. Both use the same two graphs and video. Each of eight intervals settles for 1.6 seconds and measures 4.85 seconds on an empty background. The script then draws a generated palm and times the first detection. It logs aggregate counts and timing only. No real devices, participants or video calls were measured.

Across two such sessions (16 intervals), full checks fell from 10.82 to 4.30 per second, preview held at 23.65 → 23.76 FPS and body runs averaged 17.75 → 18.12 per interval. Chromium CPU fell from 130.29% to 87.62% of one logical core. Each session showed a drop (138.79% → 94.63% and 121.80% → 80.61%). First detection after drawing the palm took 207 → 223 ms on average. The tradeoff can differ with camera noise and device load.

## 2026-12-31 • Fast entry of a second hand

Both UzSL workers can retry a single capture when a second palm enters at the edge, one or more of its landmarks lie outside the image and the very next capture shows only the original hand. A tracked crop can lose a hand moving rapidly inward. A second pass on the same image gives the palm detector another opportunity without inserting an extra observation.

This path needs three consecutive results from the same session, no more than 200 ms apart, with consistent handedness scores of at least 0.8. It skips a retry when the first pass exceeds 125 ms and limits attempts to one per 1.5 seconds. The second pass has a separate internal MediaPipe timestamp. Only a complete second hand with a distinct side and a continuing wrist within 0.05 normalized units of the first result can replace it. An exception keeps the original result and disables retries for this worker. The worker stores no previous hand points for this decision. It reports one completion at the original capture time, including both passes in the measured cost. No extra frame queue is created.

Run `node tests/entry-benchmark.mjs` with `BENCH_URL` pointing to a local static build. To compare two versions of the worker on the same tracker assets, set `REFERENCE_URL` to a second local static build from 71b3706. Each input goes to both workers in alternating order. One synthetic palm remains visible while the other enters and leaves over 3, 6 or 9 steps at 100 ms intervals. Score only the 60 fully in-frame or fully absent positions and exclude the 30 partially visible positions. A separate set of 64 two-palm captures measures steady tracking after four warmups. These are controlled worker inputs with assigned timestamps. For live throughput use the canvas benchmark above.

### Comparison with 71b3706

An initial candidate checked hand sides even while both hands stayed visible. With two moving palms it averaged 8.23 analyses/s versus 10.25 on 71b3706 across four runs each. The final build skips all entry logic while both hands remain in view. The candidate and the reference also used different local ports. The final comparison used the same port for both and rebuilt before timing. Run-to-run variation prevents attributing changes to a single cause.

In the alternating MediaPipe test, correct hand counts went from 59/60 to 60/60. The first fully visible fast entry took 79 ms (1 detected) before and 190 ms (2 detected) after. This extra work can cost the next capture. All 60 timed steady pairs returned both hands. Their median / p95 tracker time was 77.9 / 94.3 ms before and 80.5 / 97.1 ms after. A separate pass using the initial candidate counted 59/60 and 60/60. This narrow test does not establish general recall.

The live canvas comparison used Chromium 156 on two shared logical CPUs with `PALM_FIXTURE=2 MOVE_PALM=1 ROLLING=1 BENCH_MS=12000`. Both versions used the same generated 640 × 480 scene requested at 24 FPS. Run order was new, old, old, new followed by old, new, new, old. Each run used a fresh process. The table averages four runs per version, including the individual median / p95 pairs. CPU sums the browser processes relative to one logical core.

| Metric | Before | After |
| --- | ---: | ---: |
| Delivered FPS | 23.79 | 23.79 |
| Preview FPS | 23.64 | 23.77 |
| Completed analyses/s | 10.31 | 10.06 |
| CPU, percent of a core | 128.50 | 127.00 |
| Frame preparation, median / p95 ms | 0.00 / 0.10 | 0.00 / 0.10 |
| Tracker round trip, median / p95 ms | 95.08 / 118.05 | 96.48 / 121.18 |
| Live classifier round trip, median / p95 ms | 5.68 / 19.60 | 5.53 / 12.58 |
| Completed captures with both hands | 495 | 483 |

Individual analysis rates were 10.5, 9.67, 10.75, 10.33 and 10.17, 10.33, 10.08, 9.67 FPS, respectively. Every completed capture showed both hands. No capture interval exceeded 550 ms. These runs never needed the edge retry. The shared host varied considerably even with the same build. The measurements do not demonstrate an active throughput improvement or guarantee 10–15 FPS on a physical camera. Hand tracking remains more expensive than word classification. Signing-to-text latency still needs a real device trial.

## 2026-12-30 • CPU use while waiting for a sign

A local Chromium 156 profile of the hand graph on generated 640 × 480 images measured about 49–52 ms with no hands, 96–99 ms with one and 85 ms with two. These are block means after five warmups per block. The two-hand case spent about 3 ms in instrumented texture uploads and pixel reads. Even when the scene stayed empty, the detector repeatedly searched for palms. We kept MediaPipe 0.10.35. In a separate trial with 0.10.21, hand counts matched but normalized coordinates differed by up to 0.01048 on generated rotations.

After one second without hands, either UzSL worker can compare a local 64 × 48 image against the last fully analyzed empty scene. A channel change over 24 at one pixel or over 9 at three pixels triggers full detection on that same capture. Gradual movement accumulates against the reference. Once a hand is detected, the worker discards the reference and processes each selected capture at the original resolution. Pause clears the reference and stop terminates the worker. No probe is treated as an observation, a neutral frame or a completed analysis.

With a static scene the first capture at least 200 ms after the reference still gets full detection. At the idle sampling limit of 12 Hz this is usually about 252 ms between full checks. Slow or low-contrast entries can wait for this check, and a very brief movement below the threshold can be missed. Camera noise may remove the savings. The worker falls back to full tracking if readback fails or takes over 12 ms three consecutive times. A single cold read of 22.4 ms followed by reads near 1–2 ms made a one-strike cutoff ineffective. Personal gestures remain outside this optimization. The face and shoulders mode gained support in the subsequent context update.

### Comparison with 567c454

Use the same updated benchmark on both local builds with `ROLLING=1 MOVE_PALM=1 BENCH_MS=12000`. Run `PALM_FIXTURE=0 npm run bench:vision` for a blank scene followed by a newly drawn palm and `PALM_FIXTURE=2 npm run bench:vision` for two moving palms. The input is a generated 640 × 480 canvas requested at 24 FPS. Real MediaPipe and ONNX Runtime Web ran in fresh Chromium 156 processes on two shared logical CPUs. Run order was new, old, old, new for idle and old, new, new, old for motion. The table averages two runs per condition, including their individual medians and p95s. CPU percentages use one logical CPU as 100%.

| Metric | Idle before | Idle after | Moving before | Moving after |
| --- | ---: | ---: | ---: | ---: |
| Delivered FPS | 23.55 | 23.71 | 23.75 | 23.83 |
| Preview FPS | 23.50 | 23.67 | 23.79 | 23.83 |
| Completed analyses/s | 11.83 | 3.92 | 11.00 | 10.92 |
| Chromium CPU | 86.5% | 46% | 124.5% | 126.5% |
| Full worker round trip, median / p95 ms | 57.3 / 69.3 | 69.0 / 95.1 | 88.1 / 109.5 | 89.5 / 113.9 |
| Live classifier round trip, median / p95 ms | — | — | 5.2 / 10.7 | 5.0 / 11.0 |
| Skipped empty captures per run | 0 | 95 | 0 | 0 |

The two idle runs took 181 and 208 ms from drawing the palm to receiving the first detection before the change, then 103 and 196 ms after. Two samples per build give no reliable estimate of wake latency. Neither motion run skipped any capture selected for analysis. Both hands were found in 264/264 completed analyses before and 262/262 after, with no gaps over 550 ms. The active path showed no throughput gain. Classifier timing excludes segmentation and waiting for confirmation. It cannot establish time from the end of a real sign to text. Offloading this classifier would leave the expensive hand graph local.

The tests in `tests/idle.spec.mjs` check the first changed capture, the forced recheck, clearing on pause, stationary hands and a narrow-screen status transition. The graph test compares 378 coordinates against an always-on worker in memory. These synthetic tests cannot establish recognition quality on unseen signers, camera noise, battery life or performance in a live call.

## 2026-12-30 • First capture and overlapping hand and pose analysis

In one pre-change nine-second trial with the optional face and shoulders mode, input reached 17.44 FPS and preview 13.11 FPS. The tracker completed 9 analyses, or 1 FPS. Median / p95 computation took 672 / 2213 ms. Median / p95 frame preparation took 0 / 0.1 ms. Five intervals exceeded 550 ms. Both hands were found each time. The first graph call took 5.89 s. Another baseline managed 2.50 FPS in context mode and 3.26 FPS with hands only. These results reproduce a processing bottleneck on a shared machine. They cannot identify the precise cause on a particular phone or laptop.

**First capture.** The tracker can report ready before the first CPU graph call finishes. For example, a 3.5-second first result delivered after classifier initialization used to seed a partial gesture. The fresh frame would then trigger the interruption lock. A synthetic browser test left the draft empty on e054e08. The new build inserted the expected simulated Rahmat once. This tests timing with injected replies only.

The first call gets up to 30 seconds, subsequent calls still get 10 seconds. When new video has arrived and a cold UzSL result is already older than the selected model's normal gap, count the completed analysis but skip its overlay and recognition input. Keep the newest frame. An isolated first image without a newer capture still goes through. Subsequent stalls keep the interruption and duplicate guards. The meter flags startup separately, retains unadjusted completion rates, and measures the first capture through worker reply. A slow source or preview still takes precedence in the advice.

**Context processing.** On browsers exposing at least two logical processors and nested dedicated workers, send the same capture to a local pose helper when pose is due. Start the hand graph immediately, then wait for matching time and epoch before emitting either result. Use the existing full 640 × 480 input in these tests, the original model files and the same 250 ms sampling rule. The first frame of a new epoch always refreshes pose. Each worker closes its own frame. Only one capture is outstanding, with no pending image queue. Use serial inference on one core or when helper startup, frame cloning or the reply fails. The hands-only and personal modes do not start a helper.

Hand and body durations may overlap. Compare wall time for the entire request, not their sum. Positive overlap measures the simultaneous portion of the two computations. Under a shared CPU budget, running both graphs can increase contention and is not guaranteed to help. Moving only the word classifier to a server would leave both expensive tracking graphs local. No frames, points or speech are sent for recognition.

### Comparison with e054e08

Two generated moving palms on a 640 × 480 canvas requested at 24 FPS. The app used real MediaPipe and ONNX Runtime Web on two shared logical CPUs with Chromium 156. For each local static build set `ROLLING=1 MOVE_PALM=1 PALM_FIXTURE=2 CONTEXT=1 BENCH_MS=12000` and `BENCH_URL` to the loopback site. Use `npm run bench:vision` in fresh browser processes. The benchmark measured 12 seconds after warmup in order old, new, new, old. The table averages each pair of run rates and individual median / p95 measurements. CPU is summed across Chromium processes relative to one logical CPU. Results precede a guard for child-worker load errors and malformed timing data, neither triggered here.

| Context enabled | Before | After |
| --- | ---: | ---: |
| Received FPS | 22.70 | 23.24 |
| Preview callbacks per second | 21.91 | 22.66 |
| Hand analyses per second | 3.17 | 5.46 |
| CPU | 153% | 161% |
| MediaPipe wall time, ms | 291.3 / 530.6 | 176.3 / 321.7 |
| Hands and pose overlap, ms per pose call | 0 / 0 | 122.7 / 279.4 |
| ONNX three passes plus order check, ms | 9.4 / 23.5 | 9.2 / 18.1 |
| Two hands found / completed analyses | 76 / 76 | 131 / 131 |
| Capture intervals above 550 ms | 2 | 1 |

The ONNX probe runs blank inputs after stopping the camera. No human pose or gesture is implied by a drawing. With the body option on, no live word-classifier jobs qualified during the measured windows. CPU contention varied considerably. Serial trials ranged from 2.92 to 3.42 FPS and parallel trials from 4.00 to 6.92. These results do not establish sustained 10–15 FPS. One separate pre-change run timed out waiting for a usable state on resume. Each of the four paired runs resumed successfully.

Run `node tests/pose-worker-parity.mjs` against a loopback build with `BENCH_URL` and `CHROMIUM_PATH`. With generated images and the real CPU graphs, all 48 comparisons matched the serial reference exactly, including both hand and body outputs. Each path used 12 captures with alternating VideoFrame and ImageBitmap inputs, one epoch change and five pose refreshes. The checks cover the parallel path, unsupported workers, initialization failure and rejection of a mismatched epoch. No live recording, human signing, microphone, Windows audio device or call was used.

A separate hand-only comparison used the same procedure with `CONTEXT=0`. The first old/new pair preceded the full test suite. The reversed pair followed it. Both builds use the same hand graph with no pose helper. This is a check for side effects under variable load.

| Hands only | Before | After |
| --- | ---: | ---: |
| Received FPS | 22.82 | 22.16 |
| Preview FPS | 22.12 | 21.59 |
| Analysis FPS | 5.17 | 5.25 |
| CPU % | 149.00 | 146.50 |
| MediaPipe wall time, ms | 177.10 / 344.65 | 187.35 / 305.40 |
| Live ONNX requests, ms | 16.45 / 55.25 | 14.35 / 55.80 |

Analysis rates in run order were 4.16, 3.5, 7, 6.17 FPS. The live request includes search and verification work when requested. It excludes the time to perform a sign or wait for an ending. No end-of-sign latency or signer accuracy was measured. On the affected hardware, repeat both modes during a call, with the same camera and lighting. Record the local counters only.

## 2026-12-29 • Paired prototypes and PhaseNet v2

Compared 03ba559 (A) with ddd67af (B) on the same generated 640 × 480 moving palms in rolling review. The tracker and ONNX worker files were byte-identical across releases. Chromium 156 was limited to the same two shared logical CPUs, with fresh processes, warmup and 12 measured seconds per trial. The previous deployment was served locally with its own pinned model digests. The two blocks ran A B B A then B A A B. The host was slower than during the earlier release-timing trials.

| Four trials per release | Input FPS | Preview FPS | Analysis FPS | CPU % | Both palms / analyzed | Intervals over 550 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 23.56 | 23.33 | 6.85 | 139.75 | 329 / 329 | 1 |
| B | 22.54 | 21.86 | 6.10 | 144.50 | 293 / 293 | 2 |

Mean analysis fell in the pooled comparison. The effect reversed in the second block alone, 6.88 → 7.42 FPS. Individual runs ranged from 4.08 to 7.67 FPS, with MediaPipe median 122–213 ms and live classifier jobs 9.9–14.1 ms. Both the delivered video rate and tracking time varied. No consistent classifier-driven change or sustained 1 FPS was established. The 10–15 FPS target remains open on this host.

An isolated comparison alternated old and new local WASM workers in the same browser. Each call transferred three blank synthetic tensors and verified the first one. After eight warmup pairs and 80 measured pairs per mode, median / p95 round trips were 2.8 / 9.6 → 2.8 / 12.7 ms for hands and 3.1 / 4.8 → 3.0 / 4.8 ms for context. No inputs left the browser. These exclude startup, tracking, the gesture itself, waiting for a boundary and rendering.

## 2026-12-29 • Release timing and modal dialogs

Compared 19245eb with time-v3 using the same phase model and generated 640 × 480 moving palms. Chromium 156, two shared logical CPUs, 12 seconds each in the order shown. Set PALM_FIXTURE=2, MOVE_PALM=1 and ROLLING=1. Milliseconds show median / p95 per invocation. All 501 analyzed frames had both palms detected. No interval exceeded 550 ms.

| Build | Input FPS | Preview FPS | Analysis FPS | CPU % | MediaPipe ms | Live ONNX ms | First tracking reply ms |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: |
| Before | 23.67 | 23.58 | 9.58 | 130 | 97.5 / 134.6 | 7.9 / 19.3 | 696 |
| After | 23.58 | 23.42 | 10.83 | 128 | 87.8 / 109.8 | 7.4 / 14.2 | 943 |
| After | 23.75 | 23.75 | 10.08 | 129 | 95.5 / 120.7 | 6.8 / 18.7 | 1005 |
| Before | 23.83 | 23.83 | 11.25 | 127 | 85.2 / 107.8 | 5.5 / 14.0 | 864 |

Active analysis averaged 10.42 → 10.46 FPS with CPU at 128.5% in both cases. This is within run-to-run variation. With CONTEXT=1 a separate run measured 8.67 FPS and 43.5 / 63.7 ms per pose invocation. The generated scene has no real body and did not support live context classification. The low-FPS panel now separates hand and body costs and reports the first tracking reply. Cold tracking can take a second. Sustained 1 FPS on a phone remains unverified. Moving classification to a server would leave most of the measured processing on the device.

With DICTIONARY=1 and BENCH_MS=7000, the hand model performed 78 → 0 extra analyses and CPU fell from 119% to 22%. With CONTEXT=1 the corresponding figures were 65 → 0 and 121% → 23%. Video preview stayed above 23 FPS. After closing the dictionary, tracking resumed in 148 and 211 ms respectively. Modal dialogs keep the preview live, discard incomplete signs and suspend tracking until closed. A manual pause remains in effect.

## 2026-12-29 • Interruption handling and scan reuse

Compared df0aedf with stream-v2 using the moving two-palm fixture below with rolling mode on in both builds. Fresh Chromium 156 processes on two shared logical CPUs, 12 seconds each after warmup. Real CPU tracking and real ONNX inference on generated 640 × 480 input. All 508 analyzed frames had both hands and no measured capture gap exceeded 550 ms. Worker timings show median / p95 in milliseconds.

| Version | Input FPS | Preview FPS | Analysis FPS | CPU % | MediaPipe | Live ONNX | First tracking reply ms |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: |
| v1 | 23.49 | 23.41 | 10.91 | 128 | 87.3 / 112.9 | 5.9 / 14.9 | 709 |
| v2 | 23.75 | 23.67 | 9.92 | 130 | 95.4 / 134.0 | 9.2 / 23.8 | 715 |
| v2 | 23.83 | 23.75 | 11.08 | 129 | 86.1 / 113.2 | 5.5 / 17.2 | 1045 |
| v1 | 23.83 | 23.83 | 10.42 | 130 | 91.9 / 117.8 | 8.0 / 24.1 | 1009 |

Mean analysis was 10.67 → 10.50 FPS and CPU was 129 → 129.5% of one core. No sustained speedup observed. Cold tracking can take a second. This cannot establish what caused the original 1 FPS report on a physical device. Classifier hosting would leave the dominant tracking cost in the browser. No camera, landmarks or speech were sent to a server.

## 2026-12-29 • Rolling review cost

Run `PALM_FIXTURE=2 MOVE_PALM=1 ROLLING=0 npm run bench:vision` and set `ROLLING=1` for the new mode. Same hosted build, hand-only model, Chromium 156 pinned to two shared logical CPUs, fresh processes, 640 × 480, synthetic moving palms at 24 FPS requested. Four 12-second measurements after warmup in execution order. Timings are median / p95 milliseconds. Live ONNX measures a worker round trip during tracking with a variable number of windows, excluding time to collect the gesture or display a proposal.

| Mode | Input FPS | Preview FPS | Analysis FPS | CPU % | MediaPipe | Live ONNX | Jobs / windows | Both tracked |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
| Isolated | 23.83 | 23.83 | 10.08 | 127 | 93.1 / 130.4 | 3.3 / 6.5 | 19 / 19 | 121/121 |
| Rolling | 23.75 | 23.75 | 10.08 | 129 | 95.9 / 117.4 | 7.3 / 19.9 | 35 / 249 | 121/121 |
| Rolling | 23.83 | 23.75 | 9.92 | 128 | 95.2 / 137.9 | 7.0 / 15.7 | 35 / 245 | 119/119 |
| Isolated | 23.74 | 23.58 | 10.33 | 126 | 91.3 / 125.5 | 2.4 / 6.5 | 20 / 20 | 124/124 |

Mean analysis changed from 10.21 to 10.00 FPS, CPU from 126.5 to 128.5% of one logical core. No capture interval exceeded 550 ms after warmup. The cold first tracking request took 743–974 ms. Sustained 1 FPS did not recur here. The major cost remains MediaPipe. Moving the classifier off-device would leave that work local. These two trials per mode do not establish performance on a particular device. No physical sensor, human signer or call was involved.

## 2026-12-28 • Native video frames for UzSL

The UzSL hand tracker accepts transferable VideoFrame objects on supporting browsers. The page and worker must both support this path. Larger inputs still use the original resize operation, and rotated or flipped frames with exposed metadata use bitmaps. A failed native transfer falls back immediately. A failed worker read drops that frame and switches subsequent captures to bitmaps. Personal shortcuts retain their existing bitmap path. There is only one capture in flight.

Chromium 156 on two shared logical CPUs, local static builds, 640 × 480, two drawn hands (`PALM_FIXTURE=2`), 24 FPS requested. Four fresh browser processes in execution order, 12 s each after warmup. Times are median / p95 in ms. Preparation here ends just before postMessage, while the on-screen meter also includes the dispatch call. A zero means below timer resolution. The separate ONNX probe uses blank tensors.

| Build | Input FPS | Preview FPS | Analysis FPS | CPU % | Prepare | MediaPipe | ONNX ×3 | Both hands | Gaps >550 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| f82faec | 20.91 | 18.83 | 3.83 | 167 | 5.1 / 17.7 | 161.9 / 718.5 | 52.4 / 294.2 | 46/46 | 2 |
| Native | 22.54 | 21.71 | 4.41 | 149 | 0 / 0.7 | 176.9 / 448.8 | 2.9 / 5.2 | 53/53 | 2 |
| Native | 23.67 | 23.42 | 5.92 | 140 | 0 / 0.1 | 152.3 / 292.3 | 3.9 / 6.8 | 71/71 | 0 |
| f82faec | 22.99 | 22.49 | 5.50 | 144 | 5.7 / 24.6 | 149 / 316.9 | 8.6 / 16.8 | 66/66 | 0 |

Cold startup differs from sustained tracking. The first worker round trip alone took 2829.5, 1948.3, 1995.3 and 1145.8 ms in run order. It can occupy almost the entire first two-second meter window. A separate Chromium fake camera test with no hands displayed 1 FPS on the initial reading. Check several more windows before diagnosing a persistent slowdown.

All 124 frames in the updated windows used the native path at full width. Mean analysis grew from 4.67 to 5.17 FPS. Host load varied visibly even in the unchanged ONNX probe, so the FPS and CPU differences are preliminary. The repeatable improvement was preparation time. Both builds still had long gaps. A separate baseline probe recorded 952.6 ms p95 in MediaPipe at 22.15 input FPS. This can explain periods near 1 analysis FPS, though the user's device remains unmeasured. Remote ONNX execution would leave the dominant hand tracking cost on the device.

Run `node tests/video-frame-parity.mjs` against the same local build with Chromium. Two actual workers process corresponding video snapshots on 30 generated frames with zero, one and two hands. Both paths returned 41 hand detections with matching handedness and identical x/y for 861 landmarks. Both missed one hand for one frame at the abrupt switch to two hands. This compares capture methods only. Physical camera formats, continuous signing, end-of-sign latency, calls and accuracy on unseen signers still need separate tests.

## 2026-12-28 • UzSL Beta camera scheduling

Compared the previously deployed build (source snapshot cc64121) with the new scheduler on Linux with a two-core CPU quota, headless Chromium 156.0.8078.79, 640 × 480, two-hand MediaPipe CPU tracking and the same UzSL v2 model. Three alternating runs per version for the palm and one per version for the empty scene. Each column gives the median across runs. Timing pairs are median / p95 in milliseconds.

| Scene | Input FPS | Preview FPS | Analysis FPS | CPU % | Dispatch gap | Vision worker | ONNX ×3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Palm before | 23.67 | 23.67 | 9.92 | 118 | 11.9 / 19.7 | 87 / 110.9 | 2 / 5.8 |
| Palm after | 23.67 | 23.67 | 10 | 131 | 2.6 / 11.1 | 90.4 / 118.3 | 2.5 / 5.3 |
| Empty before | 20 | 20 | 13.17 | 95 | 22.9 / 43 | 49.4 / 67.8 | 2.5 / 3.9 |
| Empty after | 20 | 20 | 11.83 | 89 | 31.2 / 40.2 | 52.4 / 70.8 | 2.3 / 3.8 |

The hand was present on 343/343 and 356/356 completed palm frames. No hand was reported on either empty run. Palm analysis ranged from 8.75–9.92 FPS before and 9.25–10.42 after. The shorter dispatch gap is repeatable here. The ranges overlap, CPU rose with a hand and sustained 10 FPS is still unproven. The empty scene uses a lower limit to save CPU. The small ONNX time gives little reason to move classification to a server. No frames or landmarks are sent.

The reported 1 FPS on physical hardware remains unexplained. A synthetic palm cannot establish accuracy, performance on two moving hands or end-of-sign latency on a real laptop. Next, compare all three counters and CPU on the affected device, with and without an active call. Measure a consenting unseen signer separately before tuning the decision thresholds.

A separate Chromium regression test supplied exactly one synthetic input frame per second and then stopped drawing. It verified the low-input warning at 1/1/1 FPS, then 0/0/0 FPS, with the editor unchanged. This deliberately imposed slowdown validates the counters only.

## 2026-12-28 • Overlay and low-rate reporting

The previous SVG implementation updated up to 54 elements on each result. A canvas now draws one skeleton and one group of joints per hand. Movement under one canvas pixel accumulates relative to the last drawing. The classifier sees every available observation before rendering. The two-second meter displays fractional rates below 2 FPS so one completion no longer oscillates between 0 and 1 FPS due to clock jitter.

In a separate startup probe on a busy CPU, the first slow window showed 17 input FPS, 14 preview FPS and 1 analysis FPS with about 1901 ms mean analysis time. This reproduces one way to see the reported symptom with an active video feed. Check several windows after initialization. If input and preview stay high but analysis stays low, the local vision worker is the first place to investigate. The founder’s physical camera and call workload have not been measured.

For the comparison below we served the static site at 70a21b8 and the updated static build on loopback. Both used the same revised benchmark in Chromium 156 with two logical CPUs available via Linux taskset, 640 × 480, 24 FPS requested and a 12 s measured interval after warm-up. Use `PALM_FIXTURE=1` and `PALM_FIXTURE=2`. Both scenes are synthetic static drawings. Browser task time is the renderer's CDP TaskDuration delta divided by completed analyses and includes work other than the overlay. Layouts count browser layout passes for the entire page. CPU is aggregate Chromium time relative to one logical core.

### Isolated display check

Run `node tests/overlay-benchmark.mjs 3000 4371` with the updated site served on the first localhost port and the comparison build on the second. This diagnostic replaces MediaPipe with a synthetic worker moving two sets of generated points. The browser uses its generated webcam and the personal shortcuts mode. Each run samples about 5.5 seconds, after 14 warm-up responses. The order was updated, previous, previous, updated.

| Mean across two runs | Previous | Updated |
| --- | ---: | ---: |
| Completed synthetic responses | 54 | 67 |
| Layouts | 54 | 3 |
| Main-thread task ms per response | 86.46 | 47.66 |
| Script ms per response | 60.88 | 37.44 |

This isolates interface work. The simulated response count says nothing about recognition speed or accuracy.

### MediaPipe and UzSL workers

Each row averages two runs. Each hand-count comparison was repeated, with an extra replacement pair for the timing overrun documented below. Timing pairs show the means of per-run medians and p95 values, in milliseconds. ONNX uses the separate blank-tensor probe described above.

| Scene | Input FPS | Preview FPS | Analysis FPS | CPU % | Layouts | Main ms/frame | Vision worker | ONNX ×3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Palm before | 21.01 | 19.17 | 3.08 | 156.5 | 43 | 76.65 | 252.3 / 740.65 | 7.35 / 34.55 |
| Palm after | 21.54 | 20.04 | 3.75 | 152.5 | 6 | 51.16 | 227.85 / 568.6 | 4.85 / 28.15 |
| Pair before | 15.95 | 13.75 | 2.29 | 153.5 | 32.5 | 284.57 | 336.55 / 2547.6 | 6.9 / 30.55 |
| Pair after | 19.95 | 17.25 | 2.28 | 167.5 | 6 | 107.88 | 335.8 / 856.45 | 10.9 / 56.05 |

The two single-hand comparisons were 3.08 → 2.58 and 3.07 → 4.92 analysis FPS. Two hands gave 3.58 → 2.48 and 1.00 → 2.08. Both hands appeared in 55/55 completions on each build. One hand appeared in 74/74 before and 90/90 after. These counts only test detection on the two drawings. They cannot measure sign accuracy. The two-hand CPU increase is a tradeoff to recheck on hardware. No sustained tracking throughput improvement can be concluded from this noisy host.

One additional two-hand comparison was discarded in full. In the older build the requested 12 s window ran for 19.21 s with 6.61 generated FPS, 5.78 input, 3.90 preview and 0.78 analysis. Its matching updated run had 2.41 analysis FPS. The replacement pair lasted 12.01 s each. The older build reached 1.00 analysis FPS with 11.57 input, 8.49 preview and 448.4 / 4598.4 ms vision-worker time. The first result on the new build could still take 5.75 s. Host contention affected both the source and processing. These intervals are unsuitable for direct comparison with the earlier 10 FPS host.

The repeatable gain is fewer browser layouts. The median vision-worker delay still dominates the three ONNX passes. Keep processing local. Next, measure worker compute separately from message delivery during startup and sustained two-hand movement on a physical device. The end of a real sign through the appearance of text has not been timed.

## 2026-12-28 • UzSL capture and resume

The UzSL worker now uses the exact hand subtask from the pinned Gesture Recognizer archive. This skips the personal pose classifier and reduces the requested model from 8,373,440 to 7,819,105 bytes. The separate ONNX model loads once per camera session. Pause resets the segment and invalidates pending results. Resume waits for a fresh analysis instead of reloading ONNX. Stop releases both workers.

Run `npm run bench:vision` against each loopback build. Set `PALM_FIXTURE=1` or `PALM_FIXTURE=2`. The benchmark records the click, vision initialization, first result, ONNX readiness, worker count and time from resume click to a fresh result with the classifier ready. Usable time is the later of the first hand analysis and model readiness. It excludes the user's gesture and is not end-of-sign latency. Worker compute measures the synchronous MediaPipe call. The remainder includes transfer, event delivery, scheduling and output conversion.

The following are individual Chromium 156 runs with synthetic video at 640 × 480 and 24 FPS requested. Both builds used the same script on a shared CPU host. The earlier build is c68af64. CPU percentages use one logical core as 100%. Vision and ONNX columns are median / p95 milliseconds. The ONNX probe runs separately on blank tensors. The number of available CPUs is restricted with Linux taskset. Host load was variable.

| CPUs | Build | Hands | Input FPS | Preview FPS | Analysis FPS | CPU % | First result ms | Usable ms | Resume ms | ONNX loads | Vision ms | ONNX ×3 ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | Updated | 1 | 17.21 | 15.79 | 2.83 | 150 | 4013 | 4558 | 96 | 1 | 235.1 / 974.2 | 7.1 / 26.3 |
| 2 | Previous | 1 | 19.25 | 16.33 | 2.17 | 165 | 1891 | 2480 | 2464 | 2 | 272.7 / 1132.8 | 9 / 49.7 |
| 2 | Previous | 2 | 16.28 | 13.13 | 1.58 | 172 | 4361 | 4600 | 10669 | 2 | 371.4 / 1909.9 | 14.2 / 193 |
| 2 | Updated | 2 | 21.66 | 19.91 | 3.25 | 156 | 7038 | 7369 | 628 | 1 | 244.8 / 543.1 | 16.9 / 125.9 |

The two-CPU comparison used fresh browser processes in the order updated/previous for one hand and previous/updated for two. The same number of hands was found on all analyzed frames (34/34 versus 26/26 with one, 39/39 versus 19/19 with two). A lower input rate in the earlier two-hand run and variable host contention confound the FPS comparison. The previous build's 10.67 s resume with two hands was an outlier. The updated build loaded ONNX only once and resumed in under 0.7 s in these trials. Cold readiness was slower in both scenes. The 10–15 FPS target is still open.

In the release candidate, median synchronous MediaPipe work was 230.9 ms with one hand and 242.3 ms with two. Median messaging and scheduling overhead was 1.5 ms and 2.2 ms respectively. These wall times include host contention. The ONNX classifier remains local. Moving classification alone off-device would leave the dominant cost in the browser.

### Landmark equivalence

Run `CHROMIUM_PATH=/usr/bin/chromium node tests/vision-parity.mjs` against a local server, setting `BENCH_URL` as needed. It runs both real CPU graphs twice, alternating order on the same generated 30-frame sequence with small rotations. The first check requiring perfect detection failed on four of 120 frames. All four were frame index 15, a hard cut from a single large palm to two smaller ones. Each graph found only one hand at the cut and recovered both on the following frame. The regression test records this shared exception and rejects any other miss, false positive, fallback or graph disagreement. Across 5,166 comparisons of detected x, y and z values, maximum error was zero. These are synthetic tracking checks, with no measure of accuracy on people or latency from a real signed phrase to text.

### Earlier experiment excluded from the release

An earlier candidate started both runtime initializations together and passed the task bytes in memory. In four matched scenes on one and two logical CPUs it reduced resume time but increased cold time to the first usable result in all four comparisons. It also reduced sustained throughput in three. That loading strategy was removed. These timings refer only to the rejected experiment.

| CPUs | Build | Hands | Input FPS | Preview FPS | Analysis FPS | CPU % | First result ms | Usable ms | Resume ms | ONNX loads | Vision ms | ONNX ×3 ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | Previous | 1 | 22.49 | 21.99 | 5.58 | 137 | 4208 | 4532 | 3126 | 2 | 155.1 / 256.5 | 86.8 / 296.7 |
| 2 | Previous | 2 | 21.08 | 20.08 | 5.58 | 135 | 2770 | 3228 | 1531 | 2 | 134.9 / 291.6 | 4.7 / 10.5 |
| 2 | Trial | 2 | 22 | 21.08 | 4 | 156 | 3405 | 3405 | 569 | 1 | 189.5 / 499.8 | 21.1 / 26.3 |
| 2 | Trial | 1 | 19.21 | 17.03 | 2.34 | 164 | 6241 | 6241 | 189 | 1 | 333.3 / 658.4 | 15.2 / 81 |
| 1 | Trial | 1 | 22.16 | 20 | 3.5 | 101 | 7348 | 7348 | 83 | 1 | 214.7 / 658 | 11.3 / 108.2 |
| 1 | Previous | 1 | 22.75 | 21.42 | 3.5 | 100 | 6367 | 6858 | 4612 | 2 | 242.1 / 438.1 | 6.8 / 31.6 |
| 1 | Trial | 2 | 20.25 | 18.16 | 2.5 | 100 | 10851 | 10851 | 711 | 1 | 293.1 / 817.9 | 10.6 / 16.9 |
| 1 | Previous | 2 | 23.58 | 23.16 | 4.58 | 100 | 9491 | 10453 | 3653 | 2 | 200.6 / 322.3 | 11.9 / 27.4 |

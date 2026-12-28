# Camera diagnostics

Keep the camera panel visible and wait for the model to load. Compare several two-second windows, first without a hand, then with a moving hand. Repeat with the call client open. The counters are computed locally and cleared on pause or stop.

- Input counts frames delivered to the video element, including dropped frames, using the browser playback-quality counter. The physical sensor rate is unknown. If input is low, check lighting and competing camera clients.
- Preview counts video frame callbacks. These are opportunities to display a new frame. A busy main thread may miss callbacks. Keep the page visible. Unsupported counters show a dash.
- Analysis counts completed tracking results. Milliseconds show mean time from capture start to worker reply in that window. Low analysis with normal video suggests a processing bottleneck. Check CPU usage and power mode. The overlay FPS badge also refers to analysis.
- Below 8 completed frames per second the app shows a hint. The model samples up to 8 observations per second. At 1 FPS the gap between samples exceeds its 550 ms interruption limit and partial signs are discarded. Duplicating a frame would supply false motion timing.

## Reproduction

Build the static demo with `npm run build:hosted` and serve `apps/hosted/out` on localhost. Set `BENCH_URL` to the local address and `CHROMIUM_PATH` to a Chromium executable if needed. Run `npm run bench:vision` with `PALM_FIXTURE=1` for a generated static palm and again without it for Chromium's generated camera. Use the same benchmark script for both builds. No real camera, microphone or call is used.

Each run warms up the tracking worker, then measures 12 seconds. The worker interval includes messaging. The dispatch gap runs from one reply until the next frame is sent, including frame preparation and any intentional rate limiting. Chromium CPU sums process time deltas across the window. 100% means one logical core. After stopping video, the benchmark measures ten three-pass ONNX worker round trips on blank synthetic tensors following two warmups. This excludes segmentation, waiting for neutral and text display.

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

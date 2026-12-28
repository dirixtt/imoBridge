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

# imoBridge Web and AI

## Sprint 1 and 2 decisions

One private npm project, Next.js App Router and strict TypeScript. Native buttons, select, textarea and dialogs with Tailwind and CSS. Browser-only functionality starts from user gestures. Uzbek Latin is the default. RU and EN change the interface, never the user's message or speech language. A server component passes only a provider-availability flag. No login, database, extension, relay or driver required.

| Boundary | Inputs → outputs | Lifetime |
| --- | --- | --- |
| apps/web | preview controls, typed message → deliberate playback actions | React memory, up to 100 undo states, no web storage |
| packages/vision | video-only stream → latest bitmap → up to two 21-point hands and static pose candidates | one local worker, no recording or upload |
| packages/recognition | [personal pose gate](gestures.md) → manual review | session state only, [UzSL Beta](uzsl-live.md) uses a separate WASM worker and appends editable titles after neutral |
| packages/dictation | explicit microphone permission → AudioWorklet → local Vosk worker → editable draft | one session up to 60 seconds, then review or discard |
| packages/audio | tone, local file or confirmed speech bytes → one fresh HTMLAudioElement | one cancellable job, blob URL revoked on finish |
| /api/speech | optional explicit text → Azure REST → audio/mpeg | server-only key, no-store responses, no transcript logs |
| /api/sentence | recognized words after consent → Anthropic API → one or two [sentences](sentences.md) to choose from | server-only key and model, no-store responses, no transcript logs |
| ai | future validated data → PyTorch → reviewed ONNX | separate offline workflow, no running training service |

The camera requests ideal 640 × 480 at 24 FPS. Frames are transferred unmirrored with increasing timestamps. Video frame callbacks mark the newest frame available. On older browsers the display callback checks video time. A single in-flight slot drops old frames. The next capture can begin immediately upon completion, up to 15 starts/s or 12 after one second without hands. A two-second meter counts completed analyses independently of video input and preview callbacks. The analysis window restarts when the tracking model loads. See [measurement details](camera-performance.md). A canvas draws both hands independently of React. Only changes to the visible counters, tracking state and pose need UI updates. The overlay skips motion under one canvas pixel relative to the previous drawing. Hand observations reach recognition before drawing, without rounding or filtering. Mirroring is applied to both preview and overlay using CSS. Pause disables the track and scheduler. Stop ends tracks and terminates the worker. Stale async results cannot revive a stopped stream. Background tabs suspend scheduling. A worker failure leaves camera controls, typing and audio available.

In UzSL mode a named worker runs the Hand Landmarker embedded in the approved Gesture Recognizer bundle. Personal shortcuts use the full classifier. Changing modes replaces the vision worker without requesting another camera track. Both modes use the native MediaPipe model asset path. Only the digest-specific hand module has a long-lived immutable cache header. Change its path together with the verified digest.

The UzSL worker starts when the vision runtime is initialized. The UI waits for both workers. Pause and page hiding reset the movement segment, invalidate any pending result and retain the loaded model. Stop, mode changes and unmount terminate the worker. The previous gesture cannot complete across a pause.

Camera tracking still requests video only. Microphone permission is separate and limited to the same origin. Explicit sink IDs are rechecked before playback, bound with setSinkId and verified. Device loss cancels playback and invalidates selection. The system default is an explicit speaker mode, subject to OS changes. The browser cannot install a system input or guarantee hardware routing. Avoid the default for private calls. Mute aborts synthesis, clears playback and rejects starts until unmuted. It cannot retract text already received by a provider or mute other programs.

Server protection was designed for single-user local development. Only JSON, 4096 bytes, 500 UTF-16 units, 15 attempts per process per minute, same-origin browser requests, escaped SSML and a 12 s provider timeout. No raw Azure errors. A public service with real traffic would require authentication, shared limits, a privacy review and a retention agreement. The hosted demo exposes this handler through `api/speech.ts` only when the owner adds a key. The process cap does not limit total traffic there, so the Azure tier must set the ceiling.

## Sprint 2 implementation

- HandSequence associates up to two complete 21-point sets using palm anchor distance and a soft handedness penalty. IDs are local slots, not validated anatomical sides. Preserve original xyz and classifier metadata in a 32-sample time-stamped RAM window. Missing slots remain null. Use a 50 ms exponential filter for display only. Clear on pause, hide, loss, stop, non-increasing timestamps or a gap over 400 ms. Fast crossings can still swap IDs. Cap the longest analysis edge at 640 pixels. No pose or face inputs until required by an approved model.
- Dictation loads only the selected Vosk model on demand. The pinned vosk-browser package embeds its worker in its UMD file. The local asset script extracts that worker byte-for-byte and checks the wrapper format. Review worker protocol and licensing before upgrades. This lets the page immediately terminate the worker even during loading. Vosk uses IndexedDB for model files only.
- Session captures mono samples in a 16 kHz AudioContext through an AudioWorklet. Silence at the graph output prevents monitoring. Samples go in transferable blocks to the same-origin worker. Limit outstanding blocks to 48, abort on overload, and flush the last partial block on stop. Count worker replies before accepting the final result. Only the user can insert a reviewed transcript. Late permission grants release their tracks. No speech data goes to an external service during recognition.
- Synthetic tests cover association, occlusion, missing points, microphone cancellation, late permission and an optional end-to-end English test. Physical device tests and an active-call benchmark are still open.

## Sprint 3 preparation

The call assistant uses the same player and route as the editor. No client integration, microphone creation or loopback capture is performed. An explicit sink is required for this test. Per-trial state is reset on destination or sink changes and dialog closure. A tone requires a user gesture. Only a completed local tone exposes a listener-response field, initially unset. Export happens on demand in the browser without logging or network requests.

## Next acceptance gates

1. Sprint 2 measures CPU and latency with a live call on a 4 GB trial machine. Decide pose/face scope from a validated model. Target 10–15 analyzed FPS, under 30 MB classifier and under 1 s from sign end to suggestion. Measure median and p95 separately for recognition and audio start, excluding manual approval.
2. Sprint 3 verifies confirmed typed speech once per destination with an independent listener. A recorded sample checks routing only.
3. Sprint 4 adds separate opt-in collection and dictionary support labels. Sprint 5 validates 10–20 isolated signs with fluent signers before expanding to 50–100. Sprint 6 requires a real supported sign, reviewed text and exactly one remotely heard message.
4. Sprint 7 adds scalable presentation subtitles and explicit rehearsal labeling. Sprint 8 compares signing, chat and typed speech. Continuous translation of whole sentences and speech-to-sign remain separate research questions.

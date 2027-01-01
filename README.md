# imoBridge · Web + AI

An independent, non-commercial accessibility prototype for Uzbekistan. The browser can transcribe speech locally in Uzbek, Russian or English, recognize seven hand poses, edit text and route a test tone, local recording or optional confirmed Azure speech. **UzSL Beta** recognizes isolated signs experimentally. It can miss or confuse movements. The hand illustration on the idle screen is static. Never rely on this prototype as an interpreter.

## [Test UzSL Beta](https://imobridge.vercel.app)

1. Open **20 ishora** under the camera to see the vocabulary. Each entry links to its SHAROIT PLYUS demonstration.
2. Close the list and press **Kamerani yoqish**. Recognition loads after camera access. Keep your face, shoulders and hands in view. A fresh page starts in UzSL Beta with sequence review, body references, landmarks and a mirrored preview enabled. The model sees unmirrored coordinates.
3. Try **Salomlashish → Rahmat → Yordam**. Review the proposed words, tap any incorrect title to discard it, then choose **Matnga qo‘shish**. Compare the latest 12 accepted titles with the editable message. Use undo to restore an edit. Speech always requires a separate action. On the hosted demo, **Nusxalash** copies text to the clipboard.

Open **Sozlamalar** (sliders) to change modes, select personal gestures, adjust the overlay or choose an audio output. Tap the FPS indicator during tracking to view camera diagnostics. Opening a dialog pauses analysis and clears unconfirmed titles. The preview stays live. Closing the dialog keeps the draft. Start the sign again after closing.

**Ketma-ket ishoralar · sinov** uses a [local transition model](docs/uzsl-stream.md) to check several possible starting points together. You can keep your hands in view and move directly into the next sign. Each sign can span up to 16 seconds. The three-sign check uses joined dictionary recordings. Performance on natural signing by new people remains unmeasured. Repeat a word with **Ishorani takrorlash** before signing again or briefly lower both hands out of frame.

For isolated signs, turn off **Ketma-ket ishoralar · sinov**. Show a complete movement and move your hands out of view for about half a second or choose **Ishorani yakunlash**. In isolated hands-only mode, stable matches can enter the draft directly. Check the text before using it.

Keep both palms inside the frame where possible. The [hand tracker](docs/camera-performance.md) can recheck a fast entry at the edge in both UzSL modes. Brief losses of tracking can still interrupt a sign.

For the **Yuz va yelka · sinov** model, keep your face and shoulders in frame. Five green reference points locate the hands relative to the signer. Confirm a suggestion to insert it. This mode uses additional CPU and may reduce FPS. Uncheck it for the original hand model. See [context model and evidence](docs/uzsl-context.md).

The [updated models](docs/uzsl-variants.md) learn two forms of **Tanishmoq** from the dictionary. Both UzSL modes [check direction and movement order](docs/uzsl-phases.md) before proposing a word. If the direction or sequence is unconfirmed, compare with the dictionary and show the sign from beginning to end.

The panel below the video shows three live estimates and a final ranking including the other class. Scores can be high even for a rejected motion. Choose a word manually when offered. A manual pick edits the draft without changing the recognized word history.

If signing feels slow, tap **FPS** to compare camera input, preview and completed hand checks. **Kutish** means the scene has been still with no hands and the tracker skipped some repeated checks. Compare again with a moving hand in view. The [diagnostics](docs/camera-performance.md) include processing times. **UzSL hisoblash vaqti** appears only when the classifier has replied in the last measurement window. Timings stay on the device.

If **Video** and **Ko‘rish** both stay near 1 FPS, keep the camera view open for a few seconds. On supported cameras, imoBridge can request a higher capture rate once at the same resolution.

If **Video** is fast but **Ko‘rish** stays low, supported browsers can supply fresh frames directly to UzSL, including widescreen video such as 854×480. Check **Tahlil** after a few seconds to see the actual analysis rate. If only **Tahlil** is slow, the tracker may be limited by CPU speed. See [camera checks and limitations](docs/camera-performance.md).

See [model, test results and limitations](docs/uzsl-live.md). This experiment cannot translate continuous signing.

## Offline training experiment

The [training protocol](docs/training-pilot.md) describes an experimental CPU pipeline for isolated gestures. It requires separately authorized data. The public model is downloaded separately and verified by SHA-256. Training recordings are excluded. Starting the app does not download training media or collect examples.

## Clean Windows setup

Use Node.js 24 LTS with npm, curl.exe and tar.exe (included with modern Windows), current Chrome or Edge and a network connection for the first install. With Git installed, open PowerShell or Command Prompt and run

```powershell
git clone https://github.com/dirixtt/imoBridge.git
cd imoBridge
npm ci --ignore-scripts
npm run dev
```

Open http://127.0.0.1:3000 in the same computer's browser. Keep that terminal open. Stop with Ctrl+C. No account, database, CUDA, driver or Azure key required. Only dictation needs a microphone. Use a secure context for camera and output selection. The scripts bind to loopback only.

- Type into **Xabar matni**. Use the undo arrow to restore an edit or a cleared message. The interface language selector does not translate text.
- In **Sozlamalar → Ovoz chiqishi**, choose a known output and press **Sinash** for a short low-level tone. Import your own authorized audio file up to 10 MiB via **«Salom» audiosini yuklash** and press its play button. The square stops all app playback. **Ovozni o‘chirish** cancels and mutes it. The file is independent of the editor.
- **Kamerani yoqish** requests only video. Check landmark overlay, mirroring, pause/resume and stop. If a meeting owns the camera, turn off meeting video. Keep windows side by side. A denied camera does not disable text or audio.
- Windows call routing and the separate remote acceptance steps are in [the hardware checklist](docs/call-tests.md). A browser cannot create a virtual microphone.

## SHAROIT PLYUS dictionary

Choose **Lug‘at** in the header. Search in Uzbek, Russian or English and select a category. Open a result and press **Ishorani ko‘rish** for a muted online demonstration. The **SHAROIT PLYUS** link opens the original page. **Matnga qo‘shish** appends the Uzbek title after review. The 20 experimental titles are marked in the local catalog.

The catalog and videos are excluded from Git. With permission from [SHAROIT PLYUS](https://imo-ishora.uz/dictionary), run `npm run dictionary` and restart the app to enable local title search. Playing a demonstration contacts the publisher. Read the [usage and privacy notes](docs/sharoit-plyus.md).

## Personal gestures

1. Choose **Sozlamalar → Shaxsiy ishoralar**, close settings and open **7 ta holat** under the camera. Enter your own phrase next to any pose, for example “Salom” for an open palm, and press **Saqlash**. This is a personal shortcut. No linguistic meaning is preassigned. An empty field leaves only the symbol. Changes stay in the tab until reload.
2. Click **Kamerani yoqish** and hold one hand clearly in view. The seven supported poses are listed in the dialog. If recognition is uncertain, improve lighting, move your other hand away and hold still.
3. Review the suggestion. Choose **Matnga qo‘shish** to append the phrase or **Rad etish** to dismiss. Lower the hand out of view before repeating or choose **Takrorlash**. The editor is always available. Speech requires a separate confirmation.

Personal gestures run locally with Google MediaPipe on CPU. Read the [gesture model and test notes](docs/gestures.md) for limits and failure handling.

## Call setup assistant

Open the link at the bottom of the page to check a Windows call. Choose Telegram Desktop, Google Meet or Zoom Web. Follow the microphone instructions for that client. If VB-CABLE is installed, select CABLE Input here and CABLE Output as the meeting microphone. The assistant shares the main output selector. It refuses the system default and asks you to verify an unidentified output manually. Use headphones and test with consent. Do not select a private audio clip for this step.

Use the dedicated tone button. Local playback never supplies a remote result. Ask the listener, enter the answer and optionally save an English Markdown report before switching platforms or closing the dialog. The report contains no message, audio, device label or ID. Record versions, latency and failures separately in [call tests](docs/call-tests.md). A tone does not verify remote speech.

## Local speech recognition

1. In **Xabar matni** choose the spoken language next to **Ovozli kiritish**. Uzbek is the default. The top navigation changes the interface separately.
2. Click **Ovozli kiritish**. The first load may take a while. Allow microphone access and wait for **Tinglayapman** before speaking. Use the default physical microphone. This is local dictation, not capture of a remote participant or a meeting audio stream.
3. Speak a short phrase, press **Yakunlash** and check **Tanilgan nutq**. Edit it, then press **Matnga qo‘shish**. This appends to the current message in one undoable step. Over 500 characters, shorten the text first. The cross discards the draft.
4. Stop after at most 60 seconds per turn. Switching away during capture or muting cancels the active turn. Playback is locked during capture. Use headphones to avoid nearby meeting audio. Transcribe others only with their consent.

The new speech models are independent from the UzSL sign classifier. Vosk runs on the CPU in a browser worker. There is no automatic speech service fallback. Only the optional confirmed text-to-speech action uses Azure, with an Uzbek voice.

On the first dev or build, scripts/speech-models.mjs downloads about 133 MiB total from Alpha Cephei. It verifies the ZIP digests, caches the archives locally and repacks them into the format required by the WASM runtime. Allow additional space for extracted models and browser storage. Linux requires curl, unzip and tar. Windows uses curl.exe and tar.exe. Startup continues if a model download is unavailable. Check connectivity, run `npm run models` and restart. To fetch a single model run `npm run models -- uz`, replacing uz with ru or en if needed. Set IMOBRIDGE_SKIP_MODELS=1 to skip automatic speech downloads. This leaves the other features usable. Clearing site data removes the browser's model cache. No audio or transcripts are saved by the app.

## Assets and optional speech

Dev and build run the reviewed local script in scripts/assets.mjs. It uses the locked MediaPipe Tasks Vision 0.10.35 runtime and downloads [Google Gesture Recognizer float16 v1](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer) (about 8 MiB) plus the fallback [Google Hand Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) once. Expected SHA-256 is fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1. UzSL uses the verified hand tracking subtask inside the pinned gesture archive. Personal shortcuts use the complete archive. The browser loads the worker, WASM and task from the local app. If the first download fails, check connectivity and curl, run npm run assets and restart the server. Move aside any mismatched artifact and verify provenance. Text, local audio and camera preview work without successful tracking. Rerun assets and restart after worker edits.

For optional TTS, copy apps/web/.env.example to apps/web/.env.local, set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (for example eastus if that is your resource region) and restart. Never use NEXT_PUBLIC for credentials. The configured voice is uz-UZ-MadinaNeural. Region availability and billing depend on the account. The text button requires a nonempty message, a provider and an unmuted output. Review the text in the confirmation dialog. Approving sends the message through the local server to Microsoft Azure. No other app feature sends messages, recordings or camera data to an external provider. Do not expose this local prototype publicly.

## Verification

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm run start
```

For the additional synthetic English dictation test, enable SPEECH_FIXTURE=1 before running the browser tests. This requires FFmpeg with libflite. For example, in PowerShell run `$env:SPEECH_FIXTURE="1"`. With dev running on port 3000, use `npm run bench:vision` in a second terminal for a 12-second headless synthetic video benchmark. It reports input, preview and completed analysis rates, median and p95 timing for frame preparation, the vision worker, dispatch gaps and three ONNX passes on blank inputs. CPU covers Chromium processes relative to one logical core. See the [camera measurements and troubleshooting guide](docs/camera-performance.md). Set `PALM_FIXTURE=1` for one generated open palm or `PALM_FIXTURE=2` for two. The benchmark also separates the first worker response from steady-state measurements and reports browser layout count and main-thread time per completed analysis. No live call is made.

Browser tests start their own production server on port 3100 after build. Run with an empty speech configuration. If using an existing Chromium binary, set CHROMIUM_PATH to its full path and skip the browser installation command. Tests use synthetic sources only. Stop dev before production start on port 3000.

## Engineering notes

- [Status and limitations](docs/status.md) · [architecture and roadmap](docs/architecture.md)
- [Reference audit](docs/research.md) · [rights and attribution](docs/third-party-licenses.md)
- [UzSLR input compatibility and model availability](docs/uzslr.md)
- [AI admission checklist](ai/README.md) · [proposed pilot](docs/pilot.md)

Keep credentials, participant material, extracted landmarks, recordings, consent records and unapproved models out of Git. No research collection is enabled in the app.

## Vercel test site

Import the repository root with the Other preset. The root vercel.json runs `npm run build:hosted` and serves `apps/hosted/out` over HTTPS. Keep automatic production deployments on main. No environment variables are required. The build needs network access, curl, unzip and tar. Static hosting includes the camera, seven personal poses, local dictation and audio tests. It links to the original dictionary. The approved UzSL v2 weights are served by Vercel. Azure endpoints, the private catalog and training records are excluded. See /licenses.txt on the site for notices.

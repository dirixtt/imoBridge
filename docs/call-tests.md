# Windows hardware and call acceptance

No physical device, remote recipient or Windows test has been verified. “Playback finished” describes the local audio element only. Fill one row per trial, including failed trials. Never store a recording or a transcript here.

| Destination | Date / OS | Browser / client versions | Output → mic / headphones | Camera state | Median / p95 latency | Remote count / echo | Faults / result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Telegram Desktop | pending | — | — | — | — | — | untested |
| Google Meet | pending | — | — | — | — | — | untested |
| Zoom Web | pending | — | — | — | — | — | untested |

## In-app preflight

The footer opens a client-specific checklist. Select a destination and a known output. Only an explicitly selected sink can play a tone inside the checklist. An unrecognized label requires manual confirmation. Verify both endpoints first. The main screen's system speaker test remains independent of this restriction.

After local playback, record a listener report only if the listener actually responds. The default is Unverified. Save each trial separately. The Markdown file is a manual note about a tone, never an automatic remote measurement. No edit to this table is automatic. Verify the local sample and confirmed speech separately.

## Run in order on Windows 10 or 11

- [ ] Record versions and CPU / RAM. Start with current Chrome, repeat with Edge. Use localhost. Keep input text non-sensitive. Confirm normal headphone output without a driver. Decline camera access and repeat typing and playback.
- [ ] Select the system output explicitly for a local check. Sinash plays one quiet 440 Hz tone for 650 ms. Import your own short “Salom” recording, press play once, stop it and try mute during a longer clip. Do not assume the tone or the file reads the text.
- [ ] If authorized to use Azure, type Salom, review the disclosure, cancel once and then confirm once. Check provider failures, duplicate clicks, emergency mute during the request and again during playback. Check that no late audio plays after unmuting.
- [ ] Optional routing requires an existing [VB-CABLE](https://vb-audio.com/Cable/) installed separately by the Windows user. No system microphone is registered by the page. Leave the Windows default output unchanged. Set imoBridge output to **CABLE Input** and the meeting microphone to **CABLE Output**. Route meeting speakers to headphones. Do not enable loopback monitoring.
- [ ] If the output is missing or unnamed, check Windows sound settings and browser site permissions. Use the browser output picker where offered. Camera permission may reveal labels. Avoid sending private speech to an unidentified device. Only the separate dictation control requests a microphone. If the browser cannot select an output, stay in local speaker mode.
- [ ] With a consenting second device or participant, check the sound test, sample and typed speech separately. Ask the listener to count each clip. Require exactly one audible message per deliberate action, no echo, no notification or incoming voice leakage. Record zero, duplicate and distorted results. Disconnect the selected output during playback. Require silence, no fallback and deliberate reselection.
- [ ] With the FPS panel open and moving hands visible, compare input, preview and analysis for at least three two-second windows after startup. If the input starts near 1 FPS, check whether the same stream recovers at unchanged resolution. Check lighting, motion blur and CPU before and during the call. Record aggregate timings only.
- [ ] Test with meeting video off and on. If busy, disable meeting video and retry. Show both hands, toggle overlay and mirror, check alignment, pause/resume, revoke permission, unplug and stop. Confirm the camera indicator clears after stop. Test a background tab, minimized window, return warning and side-by-side windows.
- [ ] Measure elapsed time from confirmation to local playback start and separately to remote onset. Document measurement method, sample size, median and p95. Measure analysis FPS and CPU under call load. Separate recognition from confirmation time in a later model trial.
- [ ] Repeat independently in Telegram Desktop, Meet and Zoom Web. Mobile scope is text and local speakers. Phone microphone injection is outside v1.

**Milestone remains open.** A file, a tone and typed TTS each prove different paths. Only a validated supported sign, user approval and the listener hearing the intended message exactly once complete the sign milestone.


## Sprint 2 hardware checks · pending

- [ ] On Windows Chrome and Edge, start with microphone permission denied. Verify typing, playback and camera still work. Confirm camera startup never requests a microphone.
- [ ] Switch dictation languages independently of UI language. Verify a short phrase in each language with fluent speakers. Check partial and final words, edit, insertion, undo, the 500-character limit, cancellation, revocation, mute, backgrounding, unplug and permission recovery. Confirm the physical microphone indicator turns off on stop and no audio is saved or echoed.
- [ ] With a consenting participant, repeat on the intended CPU-only laptop with both hands, crossing and briefly occluding hands. Record slot swaps, FPS, CPU, memory and median/p95 latency for idle, tracking, tracking plus dictation and a real call separately. Check 4 GB feasibility. No call outcome has been recorded yet.

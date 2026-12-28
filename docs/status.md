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

# Rights and provenance

[Audit scope, attribution, sources and snapshot IDs](research.md). “Unknown” means no sufficient grant verified for that use. No upstream implementation, model, sign examples or participant data incorporated. See the [UzSLR compatibility review](uzslr.md) for the independently implemented input layout and its limitations. Names here identify sources only.

| Source | Code | Model weights | Training / example media | Derived data | Names and marks |
| --- | --- | --- | --- | --- | --- |
| Adil & Nathan, Signchat | README states MIT. No standalone license found in inspected tree. Obtain full notice and retain copyright and license before any copying | ASL ONNX rights unverified | PopSign / Kaggle conditions separate, unknown here | label maps and trained outputs unverified | README explicitly excludes Signchat and signchat-voice |
| akkomron, UzSLR | no license located | verify with the rights holder | author attributes preview performances to self. Other releases and consent unknown | arrays, labels and exports unknown | no permission assumed |
| seojedaperez, Babel | README claims MIT, linked LICENSE not identified in tree | unknown | unknown, including voices and avatars | unknown | Microsoft and VB-Audio terms separate |
| Mrkomiljon, alphabet | no license located | pickle unknown | external images unknown | pickle features unknown | no permission assumed |
| Sign Sync, Devpost | description only, unknown | unknown | unknown | unknown | no permission assumed |
| VTHacks IX SignChat, Devpost | description only, unknown | unknown | own recordings and WLASL mentioned, unknown | unknown | no permission assumed |
| SHAROIT PLYUS | site reserves rights | no weights included | separate permission required for lookup, training and redistribution | no derivative data included | no endorsement or logo rights |

See [dictionary usage notes](sharoit-plyus.md). Before expansion, clarify media IDs, performer releases, cloud processing, training, derivatives, distribution, attribution, duration and withdrawal. Keep evidence private. Do not assume consent extends to new uses.

## Prototype dependencies

- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) by Google, Apache-2.0 library. Keep license and relevant notices with any distributed build. [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) float16 task v1 is fetched separately for local use from Google's model host. It detects landmarks only. Do not infer redistribution or training rights from the library license. Review the applicable model terms before redistribution. No third-party model included in source.
- Next.js, React and Tailwind CSS use MIT terms. Lucide uses ISC with MIT-derived Feather icons. Manrope via Fontsource uses SIL OFL 1.1. Preserve package licenses and font notices. See package-lock.json for resolved dependencies.
- [VB-CABLE](https://vb-audio.com/Cable/) is an optional user-installed product subject to VB-Audio terms. [Azure Speech](https://azure.microsoft.com/products/ai-services/ai-speech) is optional and subject to the account's service terms, data processing and charges. The optional [Anthropic API](https://www.anthropic.com/) has its own terms, retention rules and charges. No driver or voice model bundled. Use only your own or authorized local recordings.

## Local dictation dependencies

Reviewed 2026-12-27 by workspace clock. [vosk-browser](https://github.com/ccoreilly/vosk-browser) 0.0.8 by Ciaran O'Reilly is Apache-2.0 per package metadata. Inspected package.json, README, declaration files, UMD model wrapper and bundled worker message handling, archive format, IDBFS and final result logic. Use the worker locally. Keep upstream notices and the Apache license with any redistributed build. The runtime depends on WebAssembly, Worker, IndexedDB and microphone support. The npm package declares a deprecated uuid 9 dependency. The app uses its own per-worker recognizer ID.

[Alpha Cephei model catalog](https://alphacephei.com/vosk/models) lists each selected speech model under Apache 2.0. The pinned sources are [Uzbek small 0.22](https://alphacephei.com/vosk/models/vosk-model-small-uz-0.22.zip), [Russian small 0.22](https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip) and [US English small 0.15](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip). Reviewed the archive manifests and model README files. SHA-256 values are pinned in scripts/speech-models.mjs. Model weights are acquired separately and their archive layout changed for local inference. No rights to training recordings, derived datasets, branding or endorsement assumed. No sign language model included. Do not extrapolate published speech error rates to this prototype.

Local test tools only include FFmpeg libflite and eSpeak NG for artificial speech. No voice data, generated speech files, models or test executables are included in the source archive.

## Static pose classifier

Google [MediaPipe Gesture Recognizer](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer) float16 v1. Inspected the task API types, [published model card](https://huggingface.co/litert-community/MediaPipe-GestureRecognizer), nested bundle listings and SHA-256 of the [pinned artifact](https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task). The card declares Apache-2.0 for this exact digest. The archive contains hand_landmarker.task and hand_gesture_recognizer.task with the embedding and canned classifier networks. For the UzSL path the build also serves the unmodified nested hand_landmarker.task, 7,819,105 bytes, SHA-256 `1c454b1f487e6a9f46d1e2cda05454c00189735d250e427d3b472e30c843ede1`. The build verifies both the archive and nested digest. The static site carries the Google Apache-2.0 notice and license. Fetch separately for local browser inference. Preserve the license and applicable notices if redistributing. No training media, derived datasets, brand rights, rights to any UzSL weights or linguistic endorsement inferred. No model files in the source archive. The generated test shape is original to this project.


## Private training tools

Python 3.12 and NumPy 2.3.5 (BSD), MediaPipe 0.10.33 (Apache-2.0), PyTorch 2.8.0 CPU (BSD-style), ONNX 1.20.1 (Apache-2.0), Microsoft ONNX Runtime Web 1.23.2 (MIT), FFmpeg (license depends on system build). Use local package distributions and retain applicable licenses and notices. ONNX Runtime Web is a development dependency for a dedicated test worker. The training code and architecture are original to imoBridge. No external checkpoint or participant recording is included. The project uses the publisher's credited dictionary for a limited experiment. No endorsement or right to publish media, weights or participant information is implied.

## Live experimental model

UzSL v2 is an independent imoBridge ONNX model trained from selected [SHAROIT PLYUS dictionary](https://imo-ishora.uz/dictionary) demonstrations. The project owner confirmed training permission and permission to distribute the trained model to Vercel visitors. The site includes the approved model and links back to the demonstrations. No grant for others to copy the videos, redistribute datasets or use the publisher's branding is implied. No upstream UzSLR checkpoint is distributed. ONNX Runtime Web 1.23.2 is used at runtime under the [Microsoft MIT license](onnxruntime-license.txt).

## Face and shoulder references

The additional opt-in model uses the same authorized SHAROIT PLYUS inventory and Vercel distribution scope as v2. It is trained locally from scratch. Only classifier weights and the contract are released, with dictionary attribution. The five landmarks used for normalization are transient and no face template is created.

Google [MediaPipe Pose Landmarker Lite](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite), [float16 v1 task](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task). The LiteRT community model metadata lists Apache-2.0. The hosted demo includes Google's unmodified task archive and the Apache license. SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`.

## UzSL v4

The sign encoder is a modified derivative of the hand landmarks of [Slovo](https://github.com/hukenovs/slovo) by Kapitanov, Kvanchiani, Nagaev and Petrova, under its [public license with attribution and conditions reserved](https://github.com/hukenovs/slovo/blob/master/license/en_us.pdf). `packages/recognition/uzsl-v7.bin` carries the same license and includes reference vectors computed from the authorized SHAROIT PLYUS clips. See [details](uzsl-fewshot.md#rights).

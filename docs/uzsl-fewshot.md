# One-example UzSL classifier

`uzsl-v4-fewshot` replaces the v3 classifiers, the phase verifier and the learned start detector in the app.

## Why the previous version failed at the camera

Every inspected SHAROIT PLYUS clip shows its sign **twice**, with a rest at the waist in between. Earlier training treated the whole clip as one sign. The phase verifier was also taught that 18–45% of a clip is a fragment to reject, which is about the length of one performance. Retraining both models with the repository code and replaying one performance from the same clips reproduced the failure. The verifier passed 22/22 full clips and **0/22** single performances by the same signer.

## How it works

1. `ai/sign_encoder.py` maps one sign to a vector. It sees hand shape, path and the distance between the hands, without body references. It was pretrained on the hand landmarks of [Slovo](https://github.com/hukenovs/slovo), 1,000 Russian signs by 193 people. Augmentation covers mirrored signing, loose boundaries and a resting hand that the camera may or may not see.
2. `ai/dictionary_signs.py` cuts dictionary clips into single performances.
3. `ai/export_fewshot.py` stores up to four reference vectors per word in the ONNX graph. The closest word wins. A constant score stands for other movements.

One sign at a time with hands only is the default. Face and shoulder references did not improve accuracy in the check below and remain optional. After a sign, the closest words are offered as buttons. Movement order is no longer verified, so a reversed sign may be accepted.

## Checks

| Check | Result |
| --- | --- |
| 20 random Slovo signs excluded from training, people excluded from training, one example | 84.4% top-1 |
| Same with three examples from different people | 91.5% |
| 20 random UzSL words, references from one dictionary signer, performed by the other | 82–87% top-1 |
| The same UzSL recordings through the app's isolated gate | 68% proposed correctly, 4% wrong, 27% unsure. The right word is among the offered options in 92% |
| Word outside the list, isolated gate | 87% unsure, 13% wrong word |
| Browser test, 22 dictionary clips shown once through a simulated camera | 19 proposed the right word last, 21 offered it at least once |

The first two rows use an encoder trained without the tested signs and people. The shipped encoder uses all of Slovo. The UzSL rows cover 47 words recorded by two women, mostly outside the 20 app words. Decision thresholds were chosen on those recordings, so the gate figures are optimistic. In the browser test the app already knows the signer, so it checks integration and not accuracy on new people.

### Proposals below the strict gate

First use on a live camera showed "other" ranked first and the signed word second. "Other" is a constant score of 0.45, not a learned class. When the strict gate rejects a sign, the app now compares the words with each other and proposes the best one if its mean similarity is at least 0.30 and leads the next word by 0.08. Such a word is marked as uncertain. In the same two-signer simulation (651 signs, 93 outside the list), right proposals rose from 69% to 79%, wrong ones from 3% to 5%, and proposals for a word outside the list from 9% to 26%. The last figure is the cost of this change, and since every proposal now enters the draft at once, such words must be removed by hand. These limits were also chosen on those recordings.

**No measured webcam trial, fluent signer review or independent UzSL signer has been tested.** Consecutive-sign mode gives more false words than the default. Eshitmoq and Tinglamoq are the closest pair and are easily confused.

## Reproduce

Put `slovo_mediapipe.json` and `annotations.csv` from Slovo in `private/slovo`, prepare the v2 inventory and tracks with `ai/pilot_sources.py` and `ai/extract_context.py`, then run

```bash
python ai/slovo.py
python ai/train_encoder.py --holdout
python ai/train_encoder.py
PRIVATE_TRACKS=private/tracks python ai/export_fewshot.py
```

Set `IMOBRIDGE_PILOT=v2` first. Thresholds are in `ai/fewshot_gates.json`.

## Rights

The encoder is a modified derivative of Slovo by Alexander Kapitanov, Karina Kvanchiani, Alexander Nagaev and Elizaveta Petrova. Slovo uses its own [public license with attribution and conditions reserved](https://github.com/hukenovs/slovo/blob/master/license/en_us.pdf), reworked from CC BY-SA 4.0. `packages/recognition/uzsl-v4.bin` is provided under the same license, without warranty. No Slovo or dictionary recordings or landmarks are included. Dictionary reference vectors fall under the [SHAROIT PLYUS permission](sharoit-plyus.md).

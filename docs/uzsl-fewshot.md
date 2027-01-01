# One-example UzSL classifier

`uzsl-v6-fewshot` replaces the v3 classifiers, the phase verifier and the learned start detector in the app.

## Why the previous version failed at the camera

Every inspected SHAROIT PLYUS clip shows its sign **twice**, with a rest at the waist in between. Earlier training treated the whole clip as one sign. The phase verifier was also taught that 18–45% of a clip is a fragment to reject, which is about the length of one performance. Retraining both models with the repository code and replaying one performance from the same clips reproduced the failure. The verifier passed 22/22 full clips and **0/22** single performances by the same signer.

## How it works

1. `ai/sign_encoder.py` maps one sign to a vector with two small networks whose similarity scores are averaged. Both see hand shape, path and the distance between the hands, without body references. The second also sees finger angles and was trained with simulated camera faults. They were pretrained on the hand landmarks of [Slovo](https://github.com/hukenovs/slovo), 1,000 Russian signs by 193 people. Augmentation covers mirrored signing, loose boundaries and a resting hand that the camera may or may not see.
2. `ai/dictionary_signs.py` cuts dictionary clips into single performances.
3. `ai/export_fewshot.py` stores up to four reference vectors per word in the ONNX graph. The closest word wins. A constant score stands for other movements.

Hands only is the default. One sign at a time is available when continuous translation is off. Face and shoulder references did not improve accuracy in the check below and remain optional. After a sign, the closest words are offered as buttons. Movement order is no longer verified, so a reversed sign may be accepted.

## Checks

Signs and people in these rows were excluded from encoder training. "Camera faults" adds simulated dropped frames, jitter and lost hands to the tested sign.

| Check, one example per word | One encoder (v4) | Two encoders (v5) |
| --- | --- | --- |
| 20 random Slovo signs, clean | 84.8% | 88.6% |
| Same with camera faults | 83.0% | 87.1% |
| 20 random UzSL words, other signer, clean | 75.3% | 78.5% |
| Same with camera faults | 74.7% | 77.9% |
| 47 UzSL words, other signer, camera faults | 66.0% | 69.7% |

The shipped encoders use all of Slovo. On the 47 words with camera faults they score 64.9% alone and 68.9% together.

The app rule was simulated on the same recordings, including words outside the list.

| App rule with the limits below | v4 | v5 |
| --- | --- | --- |
| Encoders trained without the tested Slovo signs: right / wrong word | 76% / 7% | 79% / 6% |
| Same, a word outside the list still gets a proposal | 48% | 37% |
| Shipped encoders: right / wrong word | 79% / 5% | 80% / 4% |
| Same, a word outside the list still gets a proposal | 26% | 27% |

So the shipped app rule is about as accurate as before in this simulation, and the gain is in ranking the words. The UzSL rows cover 47 words recorded by two women, mostly outside the 20 app words. The second encoder and the limits were chosen on those recordings, so these figures are optimistic. A replay of 22 dictionary clips through a simulated camera, inserted the right word last for 20 and offered or inserted it for 21. The app already knows that signer, so the replay checks integration and not accuracy on new people.

Each analysis takes about 5 ms per window in single-threaded WASM on the test machine. The weights grew from 2.3 to 4.7 MB.

### Signing without pauses

Continuous translation is on by default. `packages/recognition/phrase.ts` scores seven sign lengths every quarter second and keeps the split of the phrase with the highest total. A word is fixed about 0.6 s after its sign ends, or when the hands leave.

The check uses 35-word lists, references from one dictionary signer and signs by the other. Phrases were assembled from four single performances, either with the natural rest between them or cut and joined by a straight movement. "Extra" counts wrong or surplus words per real one.

| | Previous sequence mode, right / extra | Continuous translation, right / extra |
| --- | --- | --- |
| Four signs with a short rest (80 phrases) | 70% / 16% | 71% / 20% |
| Four signs joined directly (80 phrases) | 66% / 12% | 72% / 13% |
| One sign (94 clips) | 65% / 11% | 77% / 11% |
| One sign outside the list, words written per clip | 27% | 37% |

Six phrases of three or four words, joined from dictionary video without pauses, were replayed in the browser and written correctly. Their signers are also the references. The floor was chosen on the same recordings. Assembled phrases are easier than real conversation, where neighbouring signs change each other, and facial grammar is not read at all. **News interpreting has not been tested.**

### Ninety words

`uzsl-v7-fewshot` has 90 words. The encoders did not change. All 1,674 readable dictionary clips (1,455 titles) were compared, and the list grows by a simple rule: a new sign must stay below 0.4 cosine with every word already in it, and must rarely win on unrelated Slovo signs.

The rule matters more than the size. With random rivals, first-place accuracy on the other signer falls from 72% at 35 words to 59% at 200 and 32% at 1,455. With rivals below 0.35 cosine, it stays at 71 to 75% up to about 160 words.

Continuous translation with the actual lists, 35 words against 90. "Extra" counts wrong or surplus words per real one.

| | 35 words, floor 0.50, lead 0.08 | 90 words, floor 0.52, lead 0.12 |
| --- | --- | --- |
| Four signs with a short rest | 80% / 5% | 78% / 15% |
| Four signs joined directly | 76% / 4% | 74% / 10% |
| One sign | 80% / 5% | 78% / 10% |
| One sign outside the list, words written per clip | 14% | 33% |

The cost is two to three times more surplus words. Tested words are the 47 recorded by both signers, each added to the list in turn, with list words that resemble them left out. The new words themselves have one signer and are not tested on another. Floor and lead were chosen on the same recordings. A list of 117 words at a 0.45 limit gave 22% extra words and was rejected.

In the browser, dictionary clips of the 55 new words were joined into phrases of five without pauses. 53 words were written in the right place. Svetofor and Chaqirmoq, each the last in its phrase, were missed. These clips are also the references.

Fine-tuning both encoders on every dictionary word outside the tested ones did not help: 73% against 72% at 35 words and 31% against 32% at 1,455. More signers per word are needed, not more words.

### Growing the vocabulary

`uzsl-v6-fewshot` has 35 words. The encoders are the same as in v5, so adding a word only needs its dictionary clip. All 15 new words have one clip, except Metro (three clips) and Narx (two).

63 everyday titles were compared first. Three more pages could not be read. A word was kept back if its reference reached 0.5 cosine with a word in the list, for example Ko‘mak and Yordam (0.86), Yubormoq and Eshitmoq (0.68), Kelmoq and Javob bermoq (0.64). Of the 30 that were left, the 15 that won least often on 1,500 unrelated Slovo signs were added.

Each row adds one tested word, recorded by another dictionary signer, to the real app list. It uses the app gates on 119 recordings (116 for 50 words).

| List | Right | Wrong | Unsure | Proposal for a sign outside the list |
| --- | --- | --- | --- | --- |
| 20 words (v5) | 79% | 8% | 13% | 34% |
| **35 words (v6), floor 0.35** | **76%** | **8%** | **16%** | **35%** |
| 50 words, floor 0.30 | 69% | 14% | 17% | 42% |

The batch size and the floor were chosen on these recordings. The new words themselves have not been tested with another signer. In the browser, 18 clips of them shown through a simulated camera were all inserted correctly, but these clips are also their references.

Held back for now: Ota, Oila, Bemor, Dori, Yo‘tal, Mashina, Pul, Bormoq, Bilmoq, Ishlamoq, Dam olmoq, Topmoq, Unutmoq, Ochmoq, Yopmoq. They are distinct from the list but attract unrelated signs. A second recording by another signer or a stronger encoder should come before the next batch.

### Proposals below the strict gate

First use on a live camera showed "other" ranked first and the signed word second. "Other" is a constant score of 0.45, not a learned class. When the strict gate rejects a sign, the app now compares the words with each other and proposes the best one if its mean similarity is at least 0.35 (0.30 before v6) and leads the next word by 0.08. Such a word is marked as uncertain. In the same two-signer simulation (651 signs, 93 outside the list), v4 right proposals rose from 69% to 79%, wrong ones from 3% to 5%, and proposals for a word outside the list from 9% to 26%. The last figure is the cost of this change, and since every proposal now enters the draft at once, such words must be removed by hand. These limits were also chosen on those recordings.

**No measured webcam trial, fluent signer review or independent UzSL signer has been tested.** Eshitmoq and Tinglamoq are the closest pair and are easily confused.

## Reproduce

Put `slovo_mediapipe.json` and `annotations.csv` from Slovo in `private/slovo`, prepare the v3 inventory and tracks with `ai/pilot_sources.py` and `ai/extract_context.py`, then run

```bash
python ai/slovo.py
python ai/train_encoder.py --plain
python ai/train_encoder.py
PRIVATE_TRACKS=private/tracks python ai/export_fewshot.py
```

Set `IMOBRIDGE_PILOT=v4` first, or v3 and v2 for the smaller inventories. Add `--holdout` to train without the tested signs and people. Thresholds are in `ai/fewshot_gates.json`.

## Rights

The encoder is a modified derivative of Slovo by Alexander Kapitanov, Karina Kvanchiani, Alexander Nagaev and Elizaveta Petrova. Slovo uses its own [public license with attribution and conditions reserved](https://github.com/hukenovs/slovo/blob/master/license/en_us.pdf), reworked from CC BY-SA 4.0. `packages/recognition/uzsl-v7.bin` is provided under the same license, without warranty. No Slovo or dictionary recordings or landmarks are included. Dictionary reference vectors fall under the [SHAROIT PLYUS permission](sharoit-plyus.md).

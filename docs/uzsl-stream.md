# Rolling sign review · stream-v5

Version 5 adds an optional learned transition detector to rolling review and allows a 16-second prefix. Version 4 checks the start and end of hand absence on each tracker reply. It retains the 8 Hz model input. The [current verifier](uzsl-variants.md) applies a stricter margin when searching multiple intervals. Version 3 added [motion order verification](uzsl-phases.md) to the winning window in both models. Earlier experiments below describe versions 1 and 2.

This opt-in experiment spots sequences of isolated dictionary titles. It works locally with the existing 20-title hands or face/shoulder model. The two classifiers share the updated motion verifier. Personal shortcuts remain independent.

## Why this changes the result

The isolated recognizer already models motion over 24 ordered samples. It waits for a manual end or a gap with both hands absent. Two complete signs can therefore become one stretched input. A correct landmark overlay cannot detect this error.

[RollingSigns](../packages/recognition/stream.ts) keeps up to 129 observations over 16 seconds in memory, on the model's nominal 8 Hz clock. It checks overlapping intervals of about 1.5–10 seconds, the available prefix and a possible restart after a hold. It requires at least eight visible samples spanning one second and four motion changes inside the interval. Regular scans run at most every 250 ms during motion with a final check on neutral. One worker request can be pending. New observations continue replacing old ones without a backlog of inference requests.

The search requires the model confidence threshold and similarity of at least 0.945 or the class floor, whichever is higher. Rank eligible intervals by 75% similarity and 25% model score. Reject close competing classes within 0.012. Require the same winner at an adjacent endpoint or a hold of at least 375 ms or a neutral ending. A strong learned transition can also trigger one check of the preceding ending. Recheck at the chosen end and 125 and 250 ms earlier. All three must agree, satisfy review rules and reach similarity 0.94. These are exploratory thresholds. The displayed percentages are model scores, not calibrated accuracy.

After acceptance only the last quarter second can overlap the next interval. Suppress consecutive duplicates until a different title, a neutral interval or explicit repeat. Reject stale results after a reset, gap above 550 ms or lag above 1.5 seconds. A gap or a loss of body references breaks the movement but preserves the repeat lock. Use the repeat button for intentional repetitions when neutral was not observed. Review up to eight words in order, remove errors and explicitly add the remainder to the editable draft. Speech requires a separate action. Pausing, stopping or switching modes clears pending words.

## Transition training and replay · 2026-12-30

[StartNet](../ai/train_boundaries.py) learns potential starts of signs. The two 20-title classifiers and the motion verifier are unchanged. Only rolling review loads this 39,192-byte ONNX file. The worker verifies the digest in the [contract](../packages/recognition/uzsl-starts.json) and returns 24 position scores. The score is a hint about timing. It never identifies a title or unlocks a repeat.

- Use 24 adjacent visible inputs at up to 8 Hz with zero padding on the left. The network uses both hand masks, wrist locations, fingertip offsets, signed differences and their magnitudes. Coordinates follow the selected classifier. The entire calculation runs locally on CPU.
- At each regular search, keep only positions with at least four earlier and four later observations. For the next word, search one extra window from the strongest start scoring at least 0.55. A score of 0.90 or higher at one of the two newest eligible positions can trigger one recheck ending immediately before the start. Space rechecks more than a second apart. Skip hints older than 1.25 seconds. The normal three endings, competing titles, phase checks and manual approval still apply.
- The 4-observation lookahead costs roughly half a second at 8 Hz for a learned boundary. The standard windows keep running independently. A repeated title still needs a release or manual reset. Each word is reviewed before insertion. A sequence of labels is not a grammatical translation.

### Training inventory

The founder confirmed training on [SHAROIT PLYUS](https://imo-ishora.uz/dictionary) material and public distribution of the trained model on Vercel. Use only the private approved inventory. Never publish source videos, extracted points or participant files. Training used the same 35 checked recordings as the current classifiers, with 22 examples for 20 titles and 13 other movements. The number of distinct people is unknown. There are zero held-out signers.

Train a small temporal convolution network on CPU with 400 AdamW updates of 96 windows. One quarter of each batch is uninterrupted. Other examples join distinct labels with independent speed, clipping, scale, jitter and zero to four blended observations. Never mix the two coordinate conventions within a window. Exclude the ordered title pairs in the main 22 replay chains across both variants. The source recordings still overlap, and the gates were developed using these diagnostics. Weighted batch loss fell from 0.828 to 0.125. This measures training fit only.

### Exact sequences

Each cell shows complete sequences before and after. A missing, duplicated, extra or out-of-order title fails the whole case. Both columns use the same examples. The baseline is commit `aa2f5f5`. All joins, changes of tempo and long durations are artificial. Replays feed real extracted training observations through ONNX Runtime Web. Isolated checks count a correct manual suggestion.

| Constructed scenario | Cases | Hands | Face and shoulders |
| --- | ---: | ---: | ---: |
| Two consecutive signs | 22 | 22 → 22 | 21 → 21 |
| Three consecutive signs | 22 | 22 → 22 | 20 → 21 |
| Three signs with changed speeds, trimmed ends and simulated transitions | 22 | 18 → 20 | 20 → 22 |
| Three signs with a 13-second middle movement | 22 | 21 → 21 | 21 → 21 |
| One 14-second movement in rolling review | 22 | 19 → 22 | 18 → 22 |
| One 14-second movement in isolated mode | 22 | 0 → 22 | 0 → 22 |
| Target, unrelated movement, target | 13 | 12 → 12 | 13 → 13 |
| Two unrelated movements, expect silence | 13 | 13 → 13 | 13 → 13 |

With the longer window and stricter motion count but the transition model disabled, changed-speed triples scored 18 and 20. With the start hint alone, the hands model missed one ordinary triple that a retrospective check recovered. A slowed Davom ettirmoq previously triggered Tanishmoq on a short fragment in both modes. The fourth motion requirement removed that error in this replay.

In rolling review, neither model emitted a title for any of the 22 reversed clips, 22 first halves or 13 unrelated clips. Both still accepted some reordered movements. Swapping middle quarters triggered five hands and four context results out of 22. Actual continuous camera footage from independent consenting signers is needed to measure recall, false activations per minute and sign-end latency. Collect natural pairs and triples with and without holds, include negatives and split people before augmentation.

### Reproduction

Use the local training environment and the digest-checked private tracks from the [variant experiment](uzsl-variants.md). Set `PRIVATE_TRACKS` to the temporary extraction directory. With the approved inventory available, run the following locally.

```sh
.venv/bin/python ai/train_boundaries.py
cmp private/uzsl-boundaries/manifest.json packages/recognition/uzsl-starts.json
npm run assets
PRIVATE_DIAGNOSTIC=1 node tests/sequence-diagnostics.mjs
PRIVATE_DIAGNOSTIC=1 node tests/phase-diagnostics.mjs
PRIVATE_DIAGNOSTIC=1 node tests/phase-parity.mjs
```

Compare the contract and digest before release. Chromium checked the exported network against PyTorch on three synthetic tensors per input mode with maximum absolute difference below 0.00000008. The local worker replay included Salomlashish → Rahmat → Yordam at normal speed and with a 13-second Rahmat. Only aggregate results should be retained from private runs. Remove the experiment's temporary media and arrays when verification ends.

## Offline diagnostic · 2026-12-28

Chromium ran both real ONNX models in the local WASM worker on extracted tracks from eight authorized SHAROIT PLYUS training clips. Inputs were trimmed to visible hands. This is a fitted-data diagnostic with artificial joins and an 8 Hz replay clock. Each step awaited inference. It cannot measure live latency or accuracy on new people.

| Input | Result for each model in rolling review |
| --- | --- |
| Rahmat immediately followed by Yordam | Rahmat, Yordam |
| Yordam immediately followed by Rahmat | Yordam, Rahmat |
| Forward pair sampled every other frame at the original clock | Rahmat, Yordam |
| Forward pair with 14 extra copies of the last Rahmat pose | Rahmat, Yordam |
| Rahmat, six empty frames, Rahmat | Rahmat, Rahmat |
| Each movement played backwards in the forward pair | Both words still triggered. Direction remains unreliable. |
| Five individual titles | Salomlashish, Rahmat, Yordam and Gapirmoq matched. Tanishmoq was missed. |
| Three fitted distractors | No proposals |

Before this change the isolated gate on the forward pair suggested Javob bermoq at 99% for the hand model. The context version abstained. A separate experiment scoring a reversed copy of the winning interval failed to reject reversed movements reliably and was dropped. Temporary tracks were removed after the replay.

Run `npm test` for synthetic control-flow checks and `npm run test:browser -- -g "rolling review"` after a production build for the mobile-width fixture with simulated worker replies. Next, compare both modes on consented natural sequences with signer-disjoint splits, manually labeled boundaries, transitions, holds, unknowns and idle motion. Measure insertions, deletions, substitutions, word order, false triggers per minute, CPU and time from annotated end to review. Investigate motion direction and early partial matches before enabling any wider use.

## 2026-12-29 • Tracker interruptions and repeated endings

In stream-v1 a delay above 550 ms cleared the last accepted label along with partial motion. The same sign could immediately qualify again. Stream-v2 also protects the last accepted label when the review strip fills or face/shoulder references disappear. It retains no motion across these interruptions. A complete neutral interval, explicit repeat or different accepted label still allows the word again.

Compute motion once per pair of adjacent observations. The third most recent change must occur strictly after a candidate window starts. Rank each interval once and reuse the best unconfirmed match only when the neutral end has the identical last visible timestamp. Still check both earlier endings for agreement. A new visible sample, session boundary or invalidation discards the tentative result. This avoids an extra full scan on release without weakening the decision rules.

### Controlled comparison with df0aedf

Both versions ran in network-isolated Chromium with the two pinned ONNX models. Replayed four authorized **training** clips at a simulated 8 Hz, with artificial joins, time changes and interruptions. The 775 ms gap was modeled by adding 650 ms to the standard 125 ms interval between two copies of Rahmat. It contained no observed neutral. This tests repeat policy, not the intent of a human signer.

| Scenario | Before, both models | After, both models |
| --- | --- | --- |
| Rahmat twice with the gap and hands still visible | Two suggestions | One suggestion |
| Rahmat twice with six empty frames | Two suggestions | Two suggestions |
| Rahmat then Yordam across the gap | Both in order | Both in order |
| Forward, opposite order, double speed and a held pose | Both in order | Both in order |
| Separate Salomlashish, Rahmat, Yordam and out-of-list Futbol | Three matches and one abstention | Same |
| Both movements reversed | Two false suggestions | Still two false suggestions |

Across these 12 scenarios the hand model processed 1,464 → 1,477 windows and the context model 1,447 → 1,475. Suppressing the duplicate keeps scanning the rest of the movement instead of advancing the accepted boundary. Savings at release do not guarantee lower total inference work. Temporary arrays were deleted. Natural transitions, device latency and unseen signers remain untested.

### Isolated JavaScript cost

Run `node tests/stream-benchmark.mjs` at each revision with the same script. Node 24, two shared logical CPUs, 20 warmups and 100 timed replays per process in v1/v2/v2/v1 order. Each replay feeds 81 synthetic moving hand observations at 125 ms intervals and six empty frames, with synthetic background replies. No camera, neural inference, worker transport or UI is included.

| Version | Requests | Total windows | Windows on neutral | Median / p95 ms per replay |
| --- | ---: | ---: | ---: | ---: |
| v1 | 38 | 248 | 10 | 6.99 / 17.85 |
| v2 | 37 | 238 | 0 | 1.68 / 4.48 |
| v2 | 37 | 238 | 0 | 1.55 / 4.18 |
| v1 | 38 | 248 | 10 | 6.97 / 12.75 |

Most of the wall time in live capture remains in MediaPipe. See [camera measurements](camera-performance.md) for a separate full-pipeline comparison.

## Release timing

The previous gate sampled hand presence on the same 8 Hz schedule used for classification. When the tracker produced 10–15 FPS, it could discard the first or last blank frame of a complete release. It could also discard a brief hand return, joining two short absences into one long one. Both gates now observe each valid capture timestamp before sampling motion. They keep the 375 ms threshold. The isolated gate restarts the release timer after a stall over 1100 ms, even while locked after a manual end.

Run `node --test tests/neutral.test.mjs tests/live.test.mjs tests/stream.test.mjs`. Compare the same synthetic fixtures at 19245eb and this release. For each of six frame rates, vary the first movement from 24 through 53 observations. Each row represents 180 trials **per mode**. Isolated mode counts completed segments. Rolling review uses simulated model outputs to count proposed titles.

| Expected behavior | Isolated before → after | Rolling before → after |
| --- | ---: | ---: |
| Two segments after at least 375 ms with both hands absent | 75 → 180 | 75 → 180 |
| One segment when a brief hand return interrupts the pause | 146 → 180 | 146 → 180 |

The real ONNX classifiers and phase verifier also replayed three authorized SHAROIT PLYUS training examples (Salomlashish, Rahmat and Yordam) in network-isolated Chromium. Repeating each with five generated empty observations at 100 ms intervals yielded the correct title twice in both modes and both models before and after the change. The rolling checks for forward and swapped word order, double speed, reversal and deliberate repeat also passed at both revisions. These fitted examples show no change and cannot establish accuracy on unseen signers. All three temporary track arrays and transient media from this replay were removed.

# Rolling sign review · stream-v4

Version 4 checks the start and end of hand absence on each tracker reply. It retains the 8 Hz model input. The [current verifier](uzsl-variants.md) applies a stricter margin when searching multiple intervals. Version 3 added [motion order verification](uzsl-phases.md) to the winning window in both models. Earlier experiments below describe versions 1 and 2.

This opt-in experiment spots sequences of isolated dictionary titles. It works locally with the existing 20-title hands or face/shoulder model. The two classifiers share the updated motion verifier. Personal shortcuts remain independent.

## Why this changes the result

The isolated recognizer already models motion over 24 ordered samples. It waits for a manual end or a gap with both hands absent. Two complete signs can therefore become one stretched input. A correct landmark overlay cannot detect this error.

[RollingSigns](../packages/recognition/stream.ts) keeps up to 82 observations over 10.125 seconds in memory, on the model's nominal 8 Hz clock. It checks overlapping intervals of about 1.5–10 seconds, the available prefix and a possible restart after a hold. It requires at least eight visible samples spanning one second and three motion changes. Scans run at most every 250 ms during motion with a final check on neutral. One worker request can be pending. New observations continue replacing old ones without a backlog of inference requests.

The search requires the model confidence threshold and similarity of at least 0.945 or the class floor, whichever is higher. Rank eligible intervals by 75% similarity and 25% model score. Reject close competing classes within 0.012. Require the same winner at an adjacent endpoint or a hold of at least 375 ms or a neutral ending. Recheck at the chosen end and 125 and 250 ms earlier. All three must agree, satisfy review rules and reach similarity 0.94. These are exploratory thresholds. The displayed percentages are model scores, not calibrated accuracy.

After acceptance only the last quarter second can overlap the next interval. Suppress consecutive duplicates until a different title, a neutral interval or explicit repeat. Reject stale results after a reset, gap above 550 ms or lag above 1.5 seconds. A gap or a loss of body references breaks the movement but preserves the repeat lock. Use the repeat button for intentional repetitions when neutral was not observed. Review up to eight words in order, remove errors and explicitly add the remainder to the editable draft. Speech requires a separate action. Pausing, stopping or switching modes clears pending words.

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

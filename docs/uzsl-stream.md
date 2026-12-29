# Rolling sign review · stream-v1

This opt-in experiment spots sequences of isolated dictionary titles. It works locally with the existing 20-title hands or face/shoulder model. No new weights or vocabulary. The default isolated gesture mode and personal shortcuts retain their previous policies.

## Why this changes the result

The isolated recognizer already models motion over 24 ordered samples. It waits for a manual end or a gap with both hands absent. Two complete signs can therefore become one stretched input. A correct landmark overlay cannot detect this error.

[RollingSigns](../packages/recognition/stream.ts) keeps up to 82 observations over 10.125 seconds in memory, on the model's nominal 8 Hz clock. It checks overlapping intervals of about 1.5–10 seconds, the available prefix and a possible restart after a hold. It requires at least eight visible samples spanning one second and three motion changes. Scans run at most every 250 ms during motion with a final check on neutral. One worker request can be pending. New observations continue replacing old ones without a backlog of inference requests.

The search requires the model confidence threshold and similarity of at least 0.945 or the class floor, whichever is higher. Rank eligible intervals by 75% similarity and 25% model score. Reject close competing classes within 0.012. Require the same winner at an adjacent endpoint or a hold of at least 375 ms or a neutral ending. Recheck at the chosen end and 125 and 250 ms earlier. All three must agree, satisfy review rules and reach similarity 0.94. These are exploratory thresholds. The displayed percentages are model scores, not calibrated accuracy.

After acceptance only the last quarter second can overlap the next interval. Suppress consecutive duplicates until a different title, a neutral interval or explicit repeat. Reject stale results after a reset, gap above 550 ms or lag above 1.5 seconds. Review up to eight words in order, remove errors and explicitly add the remainder to the editable draft. Speech requires a separate action. Pausing, stopping or switching modes clears pending words.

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

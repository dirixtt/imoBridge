# UzSLR compatibility check

This repository provides no rights to third-party data, label maps or checkpoints. Verify permission to use, convert and distribute each artifact separately.

## What was checked

- [Upstream inference directory](https://github.com/akkomron/uzslr-isolated-dynamic/tree/main/inferencing), tree 23c8bdcac9fedde497626656d3656e8ff7477208. The three best_model.pth entries share Git blob 98f0631a42fe7bff4960746e9616e139255516b5. The inference download responded HTTP 200 to HEAD with length 7,074,663 bytes. This verifies availability only. No checkpoint was deserialized. No ONNX or safetensors classifier appeared in the inspected tree.
- The inference script flips camera frames horizontally before Holistic. Future extraction must reproduce that convention separately from preview mirroring and check anatomical hand assignment. Never use current display slots as hand IDs. The input code expects landmarks already in the reference orientation. The web camera currently has no face extractor.
- The reference packs 468 face triples, 33 body quadruples and two sets of 21 hand triples (right then left). Selection uses 40 lip, 21 left hand, 21 right hand, 4 nose and 32 eye landmarks. Body coordinates and depth are unused by this transform. Body tracking could still help associate hands. The last ten iris points in an extended face array are ignored.
- Center xy on the time mean of face landmark 17 and divide per axis by population standard deviation with a 1e-6 floor. Missing groups use zero coordinates before normalization. Each feature row concatenates normalized positions, current minus previous positions and positions two frames ahead minus current. Difference boundaries use zeros. Reject nonfinite input. Use features of shape [1,32,708] and a boolean mask [1,32] with every position valid for a complete capture. Expect 50 logits. Confirm tensor names, sampling rate and exact ordered labels with the model export before inference.
- UzWindow waits for both hands, allows five missing-hand observations and clears on the sixth. Local safeguards also reset on nonmonotone time or a gap over 800 ms and abstain if no face appears in the entire window. Call reset on pause, visibility loss, camera change and disposal. Only pass immutable snapshots. There is no camera connection or classifier in this module yet.

## Independent parity test

Run `npm test` for the input contract. For a synthetic end-to-end preprocessing comparison, install NumPy in a local Python environment and Chromium through Playwright. From the repository root run `node tests/uzslr-parity.mjs`. PYTHON and CHROMIUM_PATH can point to existing installations. No model or network required for the comparison. The script generates one asymmetric sequence with missing groups, sends identical values to NumPy and Chromium and checks all features and mask entries. Tolerance is 1e-5. This checks the two local implementations. Upstream PyTorch parity, ONNX inference, real gesture accuracy and linguistic mappings remain open.

## Next evidence

Verify authorization for the checkpoint and label mapping separately from the dictionary. For a private browser trial, seek an authorized trusted ONNX export or safe tensor source with a version, digest, ordered labels, input conventions and a non-identifying example with expected logits. Keep the files out of Git. Validate output parity and abstention before enabling camera-based text suggestions. The upstream greeting identifier assalomu_alaykum needs linguistic validation before mapping to any different phrase.

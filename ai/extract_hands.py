"""Extract only hand xy and visibility from a small private dictionary pilot."""
import json
import os
import subprocess
from hashlib import sha256

import mediapipe as mp
import numpy as np

from pilot_sources import WORK, ROOT

TASK = ROOT / "apps/web/public/vision/hand.task"
DIGEST = "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1"
FPS = 8
WIDTH, HEIGHT = 512, 288
MAX_SEC = 20


def extract(path):
    vision = mp.tasks.vision
    opts = vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(TASK)),
        running_mode=vision.RunningMode.VIDEO, num_hands=2)
    # Decode RGB only, with a fixed aspect-preserving canvas, ignoring audio.
    command = ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1",
               "-protocol_whitelist", "file", "-i", str(path), "-map", "0:v:0",
               "-an", "-sn", "-t", str(MAX_SEC), "-filter_threads", "1",
               "-vf", f"fps={FPS},scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease,"
                      f"pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2",
               "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1"]
    frames = []
    fingerprint = sha256()
    with vision.HandLandmarker.create_from_options(opts) as tracker:
        with subprocess.Popen(command, stdout=subprocess.PIPE) as decoder:
            try:
                while chunk := decoder.stdout.read(WIDTH * HEIGHT * 3):
                    raw = np.frombuffer(chunk, np.uint8).reshape(HEIGHT, WIDTH, 3)
                    fingerprint.update(chunk)
                    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=raw)
                    result = tracker.detect_for_video(image, len(frames) * 1000 // FPS)
                    pair = np.zeros((2, 43), dtype=np.float32)
                    for i, hand in enumerate(sorted(result.hand_landmarks, key=lambda h: h[0].x)):
                        pair[i, :42] = np.array([(p.x, p.y) for p in hand]).flatten()
                        pair[i, 42] = 1
                    frames.append(pair)
            finally:
                decoder.stdout.close()
            if decoder.wait() or not frames:
                raise ValueError("Failed decoding")
    data = np.stack(frames)
    if not np.isfinite(data).all():
        raise ValueError("Invalid landmarks")
    return data, fingerprint.hexdigest()


def main():
    if sha256(TASK.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Check Hand Landmarker provenance")
    entries = json.loads((WORK / "sources.json").read_text(encoding="utf8"))
    features = WORK / "landmarks"
    features.mkdir(exist_ok=True, mode=0o700)
    summary, processed = [], {}
    for item in entries:
        digest = item["sha256"]
        record = {key: item[key] for key in ("entry", "title", "role", "video", "path", "sha256")}
        if digest not in processed:
            path = WORK / "media" / (digest + ".mp4")
            if sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError("Video changed")
            data, fingerprint = extract(path)
            np.save(features / (digest + ".npy"), data, allow_pickle=False)
            counts = data[:, :, -1].sum(axis=1)
            processed[digest] = dict(decoded=fingerprint, frames=len(data),
                                     detected=int((counts > 0).sum()), both=int((counts == 2).sum()))
        record.update(processed[digest])
        print(record["entry"],record["title"],record["frames"],record["detected"],record["both"],record["decoded"][:8],flush=True)
        summary.append(record)
    (WORK / "inventory.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf8")


if __name__ == "__main__":
    os.umask(0o077)
    main()

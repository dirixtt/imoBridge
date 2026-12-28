"""Private retraining on the approved, hash-pinned dictionary inventory."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

import mediapipe as mp
import numpy as np

from pilot_sources import ROOT, ALLOWED, fetch
from extract_hands import WIDTH, HEIGHT, FPS, MAX_SEC

HAND = "1c454b1f487e6a9f46d1e2cda05454c00189735d250e427d3b472e30c843ede1"
POSE = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
WORK = ROOT / "private/uzsl-context"


def options(asset, digest):
    path = ROOT / "apps/web/public/vision" / asset
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("Tracker checksum mismatch")
    return dict(base_options=mp.tasks.BaseOptions(model_asset_path=str(path)),
                running_mode=mp.tasks.vision.RunningMode.VIDEO)


def extract(file, output):
    command = ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1",
               "-protocol_whitelist", "file", "-i", f"/proc/{os.getpid()}/fd/{file.fileno()}",
               "-map", "0:v:0", "-an", "-sn", "-t", str(MAX_SEC), "-filter_threads", "1",
               "-vf", f"fps={FPS},scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease,"
                      f"pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2",
               "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1"]
    vision = mp.tasks.vision
    hand = vision.HandLandmarkerOptions(num_hands=2, **options("hands-1c454b1f.task", HAND))
    pose = vision.PoseLandmarkerOptions(**options("pose-59929e1d.task", POSE))
    rows, anchors = [], []
    with (vision.HandLandmarker.create_from_options(hand) as tracker,
          vision.PoseLandmarker.create_from_options(pose) as body,
          subprocess.Popen(command, stdout=subprocess.PIPE) as decoder):
        try:
            while chunk := decoder.stdout.read(WIDTH * HEIGHT * 3):
                image = mp.Image(image_format=mp.ImageFormat.SRGB,
                                 data=np.frombuffer(chunk, np.uint8).reshape(HEIGHT, WIDTH, 3))
                ms = len(rows) * 1000 // FPS
                hands = tracker.detect_for_video(image, ms).hand_landmarks
                points = body.detect_for_video(image, ms).pose_landmarks
                pair = np.zeros((2, 43), np.float32)
                for i, h in enumerate(sorted(hands, key=lambda h: h[0].x)):
                    pair[i, :42] = np.array([(p.x, p.y) for p in h]).flatten()
                    pair[i, 42] = 1
                anchor = np.zeros((5, 3), np.float32)
                if points:
                    for i, j in enumerate([0, 9, 10, 11, 12]):
                        p = points[0][j]
                        anchor[i] = (p.x, p.y, p.visibility)
                rows.append(pair)
                anchors.append(anchor)
        finally:
            decoder.stdout.close()
        if decoder.wait() or not rows:
            raise ValueError("Invalid video")
    np.savez(output, hands=np.stack(rows), anchors=np.stack(anchors))
    print(len(rows), sum(a[:, 2].min() >= .5 for a in anchors), flush=True)


def main():
    directory = Path(os.environ["PRIVATE_TRACKS"])
    records = json.loads((ROOT / "private/uzsl-v2/sources.json").read_text())
    for i, r in enumerate(records):
        dest = directory / f"{i}.npz"
        if dest.exists():
            continue
        if not re.fullmatch(ALLOWED, r["url"]):
            raise ValueError("Unknown host or path")
        try:
            data = fetch(r["url"], 20 * 1024 * 1024)
            if sha256(data).hexdigest() != r["sha256"]:
                raise ValueError("Dictionary source changed")
            with tempfile.TemporaryFile(dir=directory) as f:
                f.write(data)
                f.flush()
                del data
                print(i, end=" ", flush=True)
                extract(f, dest)
        except (subprocess.SubprocessError, ValueError) as e:
            print(i, type(e).__name__, flush=True)
        time.sleep(.35)


if __name__ == "__main__":
    os.umask(0o077)
    main()

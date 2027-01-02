# imoBridge reel

A 34-second vertical video (1080×1920, 30 fps) for Instagram Reels. The picture is drawn in code and the music is synthesised, so there are no third-party recordings. The hand motion is symbolic and does not show real signs.

Run `npm ci --ignore-scripts` in the repository root first. Python 3 with NumPy and ffmpeg are also needed. Set `CHROMIUM_PATH` if Playwright's own Chromium is not installed.

```sh
python3 media/reel/music.py
node media/reel/render.mjs
```

The video and cover are written to `media/reel/out/`, which Git ignores. For single frames, run `node media/reel/render.mjs --stills 2.5,16.1`. To preview with motion, serve the repository root and open `/media/reel/index.html`.

- `index.html`, `reel.css`: text, phone and layout
- `reel.js`: timeline, where every frame is a function of time
- `hand.js`: the 21-point hand
- `music.py`: soundtrack and cues, 120 BPM

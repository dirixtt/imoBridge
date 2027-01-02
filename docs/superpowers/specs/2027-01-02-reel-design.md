# imoBridge reel · design

**Why:** show the project to the public in an Instagram Reel and get people to try https://imobridge.vercel.app.

**Agreed:** Uzbek text, 30–40 s with original music, the app's glowing hand plus a recreated phone screen. 1080×1920, 30 fps MP4, a cover image and the source.

**Must not:** present the drawn motion as real signs (label it "Ramziy animatsiya"), promise an interpreter (show "Beta"), use SHAROIT PLYUS media, or show speech output, which the public demo only has when an Azure key is set. The reel has to make sense on mute.

## Approaches

1. **Animate in code (picked).** Sharp text, the app's own colours and artwork, easy to edit.
2. Record the real app. Nobody signs on camera, so the view would be empty.
3. AI video. Distorts hands and invents signs.

## Storyboard (120 BPM, scene changes on bars)

| Time | Picture | Text |
| --- | --- | --- |
| 0–4 | Points join into the hand | Qo‘llar ham gapiradi. |
| 4–8 | The hand breaks up | Lekin hamma ham tushunmaydi. |
| 8–12 | Five fingers become the five bars of the logo | imoBridge · Ishoradan matnga |
| 12–22 | Phone: camera on, three words, copy | Salomlashish, Rahmat, Yordam |
| 22–26 | Vocabulary wall, counter | 90 ta ishora |
| 26–30 | Points bounce inside the phone, lock closes | Video qurilmangizdan chiqmaydi. |
| 30–34 | Phone folds into the logo | Brauzerda sinab ko‘ring · imobridge.vercel.app |

Builder's calls: Manrope, Playwright frames encoded with ffmpeg, music synthesised with NumPy. Text stays between y = 220 and 1560 and clear of the right-hand buttons.

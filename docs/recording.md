# Recording page

`/record` lets a helper show every word of the vocabulary once, and 32 words that the dictionary lacks, such as "I", "where" and "no". The two kinds take turns, so a short recording holds both. It is not linked from the app. Share the link only with adults you have asked.

## What is kept

- The tracker runs in the browser. Only 21 points per hand with their times are stored. No video, face, body or sound.
- The recording stays in the helper's browser storage until they send the file or delete it. The page makes no upload.
- The file has a random six-character code, the consent version and time, and the clips. No name or contact.
- Hand movement can still identify a person. Treat files as personal data, keep them in `private/signers`, never in Git, and do not forward them.
- When someone names their code and asks for deletion, remove the file and every model input made from it. A released model cannot be taken back, which the consent text says.

## Steps for a helper

1. Put the phone somewhere steady and stand so that you are visible down to the waist.
2. Read and accept the terms, then start. The word is shown in Uzbek, with a link to its dictionary entry. New words have no link, so helpers should be fluent signers.
3. Lower your hands. When the edge turns green, sign once and lower your hands again. The next word follows by itself.
4. Skip a word you sign differently. Stop at any time, even after a few words. Each code gets its own word order, so short recordings still cover the whole list.
5. Send the file.

## Cutting a sign

`packages/recognition/capture.ts` compares each hand with the places where hands rested before the cue, in palm lengths. The number of visible hands is ignored, because folded hands often count as one. On 35 dictionary recordings with a clear opening rest, 34 were cut once and one too early. Six dictionary clips played through a simulated camera gave 23 cuts, and the current model named all 23 correctly. Those clips are also its references. No real helper has used the page yet.

## Using the files

Put them in `private/signers`, prepare the v4 inventory and tracks, then run

```bash
IMOBRIDGE_PILOT=v4 PRIVATE_TRACKS=private/tracks python ai/signers.py
```

It reports how often the first and the top three words are right for each person, with the dictionary alone and with the other people added as examples. This is the first test on signers the model has never seen.

The 32 new words have no dictionary example. The script counts how many people recorded each, and can test one only after two people have. They are not part of the app's model yet.

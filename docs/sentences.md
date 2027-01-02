# Sentences from signs

The recognizer writes dictionary words: nouns without endings and verbs in the infinitive. Uzbek needs case, person and tense. This step turns a row of words into a sentence.

## What happens

1. Words enter the draft as before. 2.5 seconds after the last one, the browser sends the new words to `/api/sentence`.
2. The server asks the Anthropic API for one or two readings. A second one appears only when the meaning can differ, for example who does the action.
3. The person picks a reading, and it replaces the words. One tap brings the words back. Nothing is replaced or spoken without a choice.
4. Chosen sentences are left alone. Only the words after them are sent next time.

The button also works on typed text. A new word cancels a running request.

## Privacy and limits

- The feature stays hidden until the server has both settings. Nothing is sent before the person agrees in a dialog that names the service. The switch in Settings withdraws this.
- Only the words leave the browser, never video or hand points. The app does not log or store them. The provider's own retention rules apply.
- The browser remembers the permission, not the text.
- The endpoint has the same checks as speech: same origin, JSON only, 500 characters, and 30 requests a minute per server instance. A determined person can get around these, so set a monthly spending limit in the Anthropic Console.
- The model guesses what the signs leave out. Facial grammar is not read, so a question or negation shown only on the face is lost. Do not use this for medical or legal decisions without an interpreter.

## Setup

Set `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` in the Vercel project, or in `apps/web/.env.local`, and redeploy. Choose a current Opus or Sonnet model from the [model list](https://platform.claude.com/docs/en/about-claude/models/overview).

## Not tested yet

Automated tests use synthetic replies. The quality of real Uzbek sentences and the response time have not been measured, because no key was available. A fluent Uzbek speaker and a signer should judge at least 30 word rows before this is shown to others.

## Missing words

The dictionary has no signs for "I", "where", "no" or "today". `packages/recognition/new-words.json` lists 32 such words. The [recording page](recording.md) asks for them, and they join the vocabulary once several people have recorded them.

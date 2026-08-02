# GRE Vocab Podcast App — Build Guide for Claude Code

I've already parsed your PDF (`manhattan_prep_1000_gre_words__copy.pdf`) into
`words.json` — **995 words with definitions**, in original list order. You
don't need to re-parse the PDF. Put `words.json` in your project root and
hand Claude Code the prompt below.

`words.json` format:
```json
[
  { "id": 1, "word": "abase", "definition": "Degrade or humble; to lower in rank, status, or esteem" },
  { "id": 2, "word": "abate", "definition": "Reduce, diminish" }
]
```

---

## Prompt to paste into Claude Code

```
Build a single-page web app that plays my GRE vocabulary list out loud
continuously, like a podcast. `words.json` is already in the project root
with 995 entries in the shape { id, word, definition } — do not attempt to
parse any PDF, just load this file directly.

STACK
- Plain HTML/CSS/JS. No framework, no build step, no bundler. Must run by
  opening index.html directly or serving the folder as static files.
- Files: index.html, style.css, app.js, words.json (already provided).

CORE FEATURE: continuous "podcast mode" read-aloud
- Use the browser's built-in SpeechSynthesis API — no external API or keys.
- On pressing Play, step through words.json in order (or shuffled, see
  below), and for each entry:
    1. speak the word
    2. short pause (~500ms)
    3. speak the definition
    4. short pause (~800ms) before moving to the next word
- It should keep playing hands-free through the whole list without any
  tapping required, the way a podcast auto-advances between tracks.
- When the list ends, loop back to the start (toggleable "repeat" setting).

CONTROLS
- Play / Pause (single button, toggles)
- Skip to next word / previous word (manual override, also usable mid-speech
  — cancel current utterance and move on)
- Shuffle on/off — when toggled, reshuffle order but never repeat a word
  until the full list has been played once
- Playback speed slider, 0.5x to 2x (maps to SpeechSynthesisUtterance.rate)
- Voice selector — populate from speechSynthesis.getVoices() (handle the
  async voiceschanged event, since voices load asynchronously in some
  browsers)
- Progress indicator: "current index / 995" and a slim progress bar

ON-SCREEN DISPLAY
- Show the current word (large, bold) and its definition (smaller, below).
- Visually indicate whether the word or the definition is currently being
  spoken (e.g. the active one is bold/highlighted, the other dimmed).
- Keep it readable at a glance — someone might be glancing at their phone
  screen while mainly listening.

PERSISTENCE
- Use localStorage to persist: current index, shuffle state, playback
  speed, chosen voice, repeat setting — so refreshing the page resumes
  where I left off instead of resetting.
- Do NOT use any other browser storage API.

STYLING
- Clean, minimal, mobile-first — I'll mostly use this on my phone with the
  screen on but not necessarily looking at it constantly. Big, easy-to-tap
  buttons (at least 44px touch targets). Support both portrait phone widths
  and wider desktop windows.
- Respect prefers-color-scheme (light/dark) if easy to add.

EDGE CASES TO HANDLE
- Some browsers pause SpeechSynthesis when the tab loses focus or the
  screen locks on mobile — add a visibility change handler that resumes
  playback if it was mid-play when the tab/screen becomes active again,
  and/or warn the user this can happen on their platform.
- Handle the case where speechSynthesis.getVoices() returns an empty array
  on first load (common on Chrome) by re-checking after the voiceschanged
  event fires.
- Guard against rapid double-taps on Play/Pause causing overlapping
  utterances — cancel any in-flight utterance before starting a new one.

HOSTING — make this dead simple to deploy as a static site
- Everything must work with zero backend/server — just static files.
- Add a README.md with three deployment options, each 3 steps or fewer:
  1. Netlify drop: drag the project folder onto app.netlify.com/drop
  2. Vercel: `npm i -g vercel` → run `vercel` in the project folder → follow
     prompts
  3. GitHub Pages: push the folder to a repo → enable Pages, source =
     main branch, root folder
- Use only relative paths (./style.css, ./app.js, ./words.json) so it works
  identically on localhost and once deployed — no absolute paths, no
  assumptions about a specific subdirectory.

FINAL STEPS
- After building, start a local static server (e.g. `npx serve .` or
  `python3 -m http.server`) so I can preview it before deploying.
- Confirm words.json loaded correctly by logging the total count and the
  first/last word to the console on load.

Ask me before installing any dependency.
```

---

## Notes on the data

A handful of entries have alternate spellings joined in the `word` field
(the PDF listed them that way), e.g.:

- `largess or largesse`
- `stoic or stoical`
- `per se`

The TTS will read these fine as-is (it'll just say "largess or largesse"),
but if you'd rather it only speak the first variant, tell Claude Code to
split on `" or "` and only use the first part for the spoken word (while
still displaying the full text on screen).

## Quick sanity check before you deploy

Once the app is built, confirm in the browser console that it reports
**995** total words loaded — if it shows fewer, something broke during
`fetch('./words.json')` (usually a hosting path issue, not a data issue,
since the file itself has been verified to contain all 995 entries).

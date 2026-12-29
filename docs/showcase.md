# Console showcase

For screenshot capture, all publication destinations, delivery encoding, and the
pre-PR synchronization decision, follow [Console media synchronization](media-sync.md).
This guide covers the local recording studio and composition tools. Building the
showcase alone does not refresh README or website media.

The local showcase uses the real sign-in, team, API token, credits, rental,
machine, history, and settings components with a browser-only simulated API.
It approves a fixture email and creates a funded fixture team in the focused
first-team setup screen, then opens compute directly. It previews Add credits and
automatic rebill without submitting payment, launches two GPUs with vLLM cloud-init,
releases the machine, and reviews its history. Only then does it return to teams,
grant a simulated teammate SSH access in Members, and create an API token limited
to that team's SSH permission, before changing appearance and the default image.
The browser walkthrough is about 82 seconds. The finished composition is about
99 seconds at 118 BPM, including the logo card, URL typing, extra hold on
Add credits, and the closing card with a reading pause.
Cloud-init startup is compressed to three seconds in this isolated showcase fixture.
No real email, payment, credential, or machine operation is used. Unknown requests
fail locally; there is no real API fallback. Simulated history remains in memory.
The team's creator has all four team roles, matching live team creation. The
simulated teammate starts with Operator only and gains User in the walkthrough.

## Build and open

With the normal development process already running:

```sh
bun install --cwd tools/showcase --frozen-lockfile
bun run showcase
```

This generates narration locally with Kokoro's Heart female voice and FFmpeg, then
builds preview assets. It uses the fixed voice at its original pitch and speed.
The first run downloads the public 82M model into ignored `tools/showcase/.cache/`.
Speech runs on the CPU; narration is not sent to a speech service. Native media tools
have a separate dependency lockfile and are not installed for application builds.
Keep `@huggingface/transformers` on Kokoro's supported 3.x line: narration configures
the same module's model cache before loading Kokoro. Upgrading the direct dependency
to 4.x alone would configure a separate instance, not Kokoro's runtime.
It does **not** start or restart a development server. On systems without those
tools, `bun run preview` builds a caption-only version when no generated clips exist.
Open Chrome's Hot Aisle profile at:

```text
https://preview.localhost:8787/__preview/showcase.html
```

Use a 1920 × 1080 **content viewport**, excluding browser toolbars. Record its
original window position, size, zoom, and any emulation before changing them, and
restore them afterwards. Camera movement defaults to off so controls and text stay
in place during each interaction; the studio button can explicitly enable it. Status animation is enabled
temporarily during playback. Browser preferences are restored on completion,
cancellation, or failure. Reset reloads fixture state without deleting storage.

With camera movement enabled, a gentle 0.975–0.995 scale transition runs at the
start of each section and settles before its controls are used. The framing is
held throughout that section's actions. Scrolling also settles before a click,
so neither camera easing nor scroll animation moves text under the pointer.

## Record

Play walkthrough rehearses the story. Record video asks Chrome to share a tab;
select **only the Showcase studio tab**. Chrome requires a direct click while the
tab has focus. Monitor and window capture are rejected and stopped. Capture has
no microphone or system audio; generated narration routes directly into the video
without playing through desktop speakers. The recording includes scene captions,
a white arrow pointer with click feedback, optional camera movement, and a visible
simulated-data label. Each narrated app scene shows one large caption with the
exact spoken text instead of a separate headline and subtitle. Camera movement
stays off by default.

After completion, save the WebM video, SRT captions, and JSON timing. Stop cancels
pending actions and releases capture/audio resources. A missing or disabled control
fails with a visible error rather than silently skipping an action. Use Reset
before each new take. A partial recording can be saved after interruption.
Release playback selects the visible “End” label rather than its styling class,
so shared button styling changes do not break the walkthrough.
Email approval waits until its narration and scene have finished, keeping the
“Check your email” screen visible before transitioning to team creation.
The Members and API token captions stay in the right gutter beside the
wide management screens, including the one-time simulated token display.
Settings navigation finishes before its theme caption and narration begin.

Convert a recording to a broadly playable 1080p MP4:

```sh
bun run showcase:export recording.webm recording.mp4
```

For background recording through the Chrome relay, use its tab-scoped CDP
`Page.startScreencast` with JPEG frames at 1920 × 1080. Read the event cursor before
starting; save each `Page.screencastFrame` with its `metadata.timestamp` and
acknowledge its `sessionId` promptly. Keep capturing throughout playback, then call
`Page.stopScreencast`. Save a `frames.json` array beside the frame files, containing
`{ "file": "frame-000001.jpg", "time": 1790000000.123 }` entries. Use the studio's
Save timing output to align narration and trim setup footage:

```sh
bun run showcase:compose frames.json timing.json showcase.mp4
```

For this composition path, hide `.showcase-captions` only in the capture tab while
recording: the composer adds a transparent caption layer afterwards. Do not capture
live captions and then overlay another copy. Remove that temporary capture style
and restore any motion emulation together with the original window settings.

This composition uses frame timestamps to preserve pacing and adds the generated
voice clips at each scene's actual start. It renders a single caption with the
exact spoken text and follows the recorded theme click for contrast. The intro
uses large captions over the browser artwork; the final line sits below the
closing logo. Both composition and browser playback reject stale voice clips
after their text changes; regenerate them instead of exporting mismatched
subtitles. Capture only this preview tab and keep Chrome in the background.
Never use real account pages in the recording.

Composition opens on the fully visible logo and website card for about one second.
It is the very first encoded frame, so a player using frame one as its poster
shows the brand rather than a blank browser. The card fades into a browser
animation with an arrow pointing to `console.hotaisle.app` as it’s typed.
The greeting and invitation to tour the Console both finish before the
recorded sign-in screen appears. This artwork does not navigate a browser
or record address-bar history. The page stays at its final size and position
as the toolbar reveals it. The Add credits page
holds for another 1.92 seconds; later footage, narration, and captions shift
together while the music continues. The closing card fades in with the final
spoken line and stays on screen briefly after it ends. Composition can scale
the complete edit from the 125 BPM source grid to another tempo, including
the artwork, credits pause, footage, speech, and captions.
`worker/scripts/showcase-edit.ts` controls their timing.

The distributed video uses fixed app framing with the studio camera off. The
exporter does not add another scaling effect. Launch descriptions and estimates
reserve space in the showcase so changing a size or image does not push later
controls around. Sign-in mounts in dark mode before playback; the exporter also
excludes pre-playback setup frames from its opening still and footage.
The source walkthrough always uses its 125 BPM edit grid; composition retimes it
to the supplied music BPM.

Pointer movement settles before each click; wait-only steps leave it parked.
Composition blends complete dark and light frames over 650 ms at the recorded
theme click, keeping the page geometry fixed and avoiding mismatched intermediate
text/background colors. The studio applies the real theme choice normally.
Reduced-motion preferences disable spatial pointer/caption
movement in the studio; an explicitly animated recording may temporarily emulate
no motion reduction in that capture tab, then clear the override during cleanup.

For website delivery, keep a separate 1080p H.264 MP4 with fast-start metadata below
[Cloudflare’s 25 MiB static-asset limit](https://developers.cloudflare.com/workers/platform/limits/#static-assets).
Retain the full-quality master. Verify the delivery copy decodes fully, preserves its duration,
and copies the AAC audio unchanged before replacing the website asset.

The closing artwork reuses `web/public/favicon.svg`. Composition exports its
PNG and SVG beside the video; the SVG contains a clickable link to
<https://console.hotaisle.app>. The address is visible in the video. Edited SRT
captions and a timing sidecar are also saved alongside the MP4. Use the original
capture timing as composition input, so the added pauses are applied only once.

## Music and beat timing

The current music excerpt is tracked at
[`tools/showcase/assets/flavour-trip-brunch-excerpt.m4a`](../tools/showcase/assets/flavour-trip-brunch-excerpt.m4a).
It contains two minutes starting at 33.04 seconds of the supplied recording, at
118 BPM. The current walkthrough fades out before the vocals near the end of
the edit. See the [source credit and edit details](../tools/showcase/assets/README.md).

Analyze the excerpt before building the preview:

```sh
bun run showcase:music tools/showcase/assets/flavour-trip-brunch-excerpt.m4a "Flavour Trip — Easy Morning Brunch House Music Mix"
bun run preview
```

The analyzer measures a steady bass pulse over the opening section and writes an
ignored local beat grid. Review its tempo and offset before recording; variable
tempo material may need a manually measured grid. The current storyboard
uses fixed chapter times arranged around 125 BPM bars. Clicks and selections wait for the next beat, and
holds begin 700 ms early so confirmation lands on the beat. Asynchronous API status
updates still happen when their polls complete. Actual event times are included in
the timing JSON. With no generated grid the timed walkthrough still works. Change
the storyboard chapter times when using music with another tempo. If a scene runs
past its slot, playback reports the overrun instead of exporting a successful take.

Pass the same tracked audio excerpt to composition:

```sh
bun run showcase:compose frames.json timing.json showcase.mp4 tools/showcase/assets/flavour-trip-brunch-excerpt.m4a 118 96
```

The music fades in and out and is automatically lowered under narration by no more than 6 dB.
The full recording and generated voice caches remain untracked; the retained
music excerpt stays outside production assets. The source recording's spoken
introduction ends near 31.5 seconds; the tracked excerpt already begins at 33.04
seconds, so do not trim the start again. The optional BPM argument retimes the
capture without changing the music's playback speed or the voice's pitch. The
optional final argument ends the music at that many seconds into the edit without
cutting narration or video. This take ends the music at 96 seconds, before the
vocals. No publishing or distribution is performed by these scripts.

## Edit the story

`web/dev/showcase/storyboard.ts` defines typed scenes: narration,
focus targets, actions, and minimum scene durations. Actions use actual visible
controls, including keyboard holds for destructive confirmation. Each action waits
briefly before proceeding. Captions and speech share the same narration field,
word for word. Every clip must fit its timed scene. Change narration here and
rerun `bun run showcase` to regenerate voices. The funds scene opens Add credits
and backs out without submitting checkout.

The showcase and all preview imports are separate build entries only in preview
mode. Production builds exclude them. The existing asset assertion also rejects
preview directories and documentation during Worker packaging. Generated narration,
preview builds, and `artifacts/showcase/` recordings are ignored by Git; none is
published with the app.

# YouTube Shorts Visual Retention & Remotion 2D Animated Storytelling Research

> Compiled during `/research` against primary YouTube Creators / Google Help docs and Remotion official documentation (`remotion.dev/docs`).

## 1. YouTube Shorts Retention & Storytelling Principles
- **"Stayed to watch" (Primary Hook Metric):** YouTube Studio measures the percentage of impressions where viewers stay past the opening seconds rather than swiping away; high early drop-offs restrict Shorts feed distribution ([YouTube Help: Shorts Analytics](https://support.google.com/youtube/answer/14959146)).
- **The 1–3 Second Hook:** YouTube Shorts Lead Todd Sherman and creator Jenny Hoyos note creators effectively have ~1 second to hook viewers; open *in media res* mid-action or on visual intrigue with zero wasted frames ([YouTube Blog — Todd Sherman & Jenny Hoyos](https://blog.youtube/inside-youtube/youtube-shorts-deep-dive-a-conversation-with-product-lead-todd-sherman-and-creator-jenny-hoyos/)).
- **Pattern Interrupts Every 1.5–3.5 Seconds:** Holding static framing for 4+ seconds drives swipe-aways; high-retention Shorts reset attention continuously with scene shifts, camera punch-ins, character state changes, kinetic captions, and SFX hits ([YouTube Creators](https://www.youtube.com/creators/)).
- **Off-Screen Voiceover ("Show, Don't Tell"):** Instead of placing a static narrator on screen, use off-screen voiceover to drive stakes while the full canvas animates the **actual characters, objects, and action** of the story ([YouTube Creators](https://www.youtube.com/creators/)).
- **9:16 Safe Zones (`1080×1920`):** Keep critical badges, characters, and captions inside the guaranteed unobstructed zone (`y: 288..1248` for zero-occlusion ceiling; organic mobile UI covers roughly top `~180px`, bottom `~390px`, right `~140px`) ([Google Ads Help: Video Ad Specifications](https://support.google.com/google-ads/answer/6397444)).

## 2. Remotion Programmatic Animation & Performance
- **Strict Determinism:** Never use CSS `transition` or `@keyframes` inside Remotion compositions — headless concurrent rendering requires pure frame-driven `spring()` and `interpolate()` ([Remotion Docs: Flickering](https://www.remotion.dev/docs/flickering)).
- **Transitions & SFX:** `@remotion/transitions` (`<TransitionSeries>`, `wipe()`, `slide()`, `fade()`) overlaps scenes cleanly, while `@remotion/sfx` (`whoosh`, `whip`, `ding`, `vineBoom`) mounted in `<Sequence>` punctuates cuts ([Remotion Docs: @remotion/transitions](https://www.remotion.dev/docs/transitions); [Remotion Docs: @remotion/sfx](https://www.remotion.dev/docs/sfx)).
- **Deterministic Camera Shake & Parallax:** `@remotion/noise` (`noise2D()`) creates organic camera shake and float without `Math.random()` flicker ([Remotion Docs: @remotion/noise](https://www.remotion.dev/docs/noise)).
- **Headless Performance:** Avoid `backdrop-filter: blur()` and heavy dynamic `box-shadow`s, which force expensive CPU compositing in headless Chrome ([Remotion Docs: Performance](https://www.remotion.dev/docs/performance)).

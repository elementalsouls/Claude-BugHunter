# ad-creative (continued - part 4)

```
| # | Segment | Motivation (verbatim source) | Format | Visual action | Spoken line | Caption |
```

Generate across the matrix, not down a single column — ten hooks for ten segment×motivation cells beat thirty rewordings of one cell. This is the same angle-diversity principle as the static template library: matrix diversity is audience diversity.

---

## Hook Opening Moves

A menu of proven opening structures. Cycle through them like the static templates — don't cluster on favorites:

| Move | Shape | Watch out |
|---|---|---|
| **Curiosity gap** | Withhold the noun: "Nobody tells you what actually causes this" | Must pay off within the ad or it's clickbait that poisons CVR |
| **Bold claim** | A specific, falsifiable statement: "This replaced my entire morning routine" | Needs substantiation on screen or in the on-ramp |
| **First-person confession** | "I was doing [common thing] completely wrong" | Reads fake without lived-in detail |
| **Contrast / before-after** | Two states shown or named in the first beat | The transformation must be visually honest — see compliance notes in SKILL.md |
| **Relatability / POV** | Mirror a hyper-specific situation: "POV: it's 3pm and you're on your fourth coffee" | Specificity is the entire mechanic; generic POV is invisible |
| **Question** | Ask the exact question the buyer types into search or ChatGPT | Use their phrasing verbatim from the corpus |
| **Countdown / gamified** | A timer or on-screen challenge that promises a payoff at the end | Payoff must exist; hold-rate collapses on cheats |
| **Proof-first** | Lead with the receipt — the result screenshot, the stat, the demo money-shot | Strongest when the proof brags by itself |

---

## The Diagnostic Funnel

Each metric in the delivery funnel isolates a different component. When an ad underperforms, read the funnel to find *which part* to fix instead of scrapping the whole ad:

| Stage | Metric | If it's weak, the problem is | Fix |
|---|---|---|---|
| Stop | Thumbstop / 3-sec view rate | **Visual action** (and caption) | New visual opening; same everything else |
| Stay | Hold rate (3s → 15s / 50% view) | **The on-ramp** — what follows the hook | Rework seconds 3–15, not the hook |
| Click | CTR | Desire/offer clarity mid-ad | Sharpen the promise, CTA, or proof |
| Convert | CVR post-click | Congruence — the page doesn't continue the ad | Fix the landing page or the claim, per **cro** |

Two rules this table enforces:

- **A great thumbstop is not a great ad.** A clickbait visual that attracts the wrong viewers shows up as high thumbstop + collapsed hold/CVR. Read the whole funnel before declaring a winning hook.
- **One component per iteration.** Change the visual OR the on-ramp OR the offer framing per test cycle — matching the one-variable rule in Common Mistakes.

---

## The On-Ramp Rule

The on-ramp is seconds ~3–15: the bridge from hook to body. **A good on-ramp logically extends the hook's premise; a bad one pivots to a product pitch that abandons it.** If the hook promises "what actually causes this," the next beat must start explaining the cause — not introduce the brand story.

Corollary: **every hook test is also an on-ramp test.** Swapping a new hook onto an existing ad body usually breaks the premise-bridge; when testing hooks, re-write the on-ramp to match each one. Hold rate is the on-ramp's metric — diagnose it separately from thumbstop.

---

## Fidelity Laddering

Match production cost to evidence strength (production tiers are defined in [creative-roadmap.md](creative-roadmap.md)):

- **Hunches ship low-fidelity within a day or two:** statics, text-on-screen video, voiceover-over-b-roll, remixes of existing footage. The goal is a cheap signal on the *angle*, not a polished ad.
- **Validated angles earn high-fidelity:** creator shoots, street interviews, staged demos. Only spend production budget on hooks whose low-fi version already showed a funnel signal (even a single-metric win — a hold-rate spike on an ugly static is evidence).

Testing a hunch with an expensive shoot and testing a proven angle with a throwaway static are both mistakes — the ladder runs in one direction.

---

## Grounding Rules (inherited, non-negotiable)

Hooks inherit every grounding rule from SKILL.md: every hook cites the corpus source its motivation came from; no invented claims, stats, or testimonials; verbatim customer language over paraphrase. Additionally, mine **organic content in the niche** (top-performing TikToks/Reels/posts, via the **scraping** skill or the social listening tooling in **social**) for the audience's actual vocabulary — the words the niche uses ("GLP-1" vs. the clinical term, the slang for the pain) belong in the caption and spoken line. Organic mining is language research, not copying: take the vocabulary and the visual conventions, never a creator's specific creative.

---

## Common Failure Modes

- **Thirty rewordings of one cell** — variation without matrix coverage; diversity of segment×motivation is the point
- **Components duplicating each other** — three slots saying one thing
- **Hook tested, on-ramp inherited** — premise-bridge broken, hold rate blamed on the hook
- **Funnel read stops at thumbstop** — clickbait winners scale into CVR craters
- **Polished hunches** — high-fidelity production spent on unvalidated angles
- **Marketing-voice captions** — the corpus and the niche's organic content define the vocabulary; "revolutionary formula" appears in neither

---

## Reference: `references/imessage-video-ads.md`

# iOS-Native Reveal Video Ads (iMessage, ChatGPT, Apple Notes, AirDrop)

A family of 9:16 social-native video formats that recreate a familiar iOS surface in real time and let the brand emerge inside it. The flagship is the **iMessage chat reveal** — someone sends a screenshot of a result or product, a friend reacts and asks what it is, and the conversation reveals the brand, usually with a promo code. Message bubbles pop in over ~15–22 seconds with authentic send/receive sounds, then a static brand end card lands the CTA. The same architecture powers **ChatGPT reveals**, **Apple Notes reveals**, and **AirDrop reveals** — covered in [Other iOS-Native Reveal Surfaces](#other-ios-native-reveal-surfaces) below.

The format works because it borrows the most-read UI on earth. A chat thread is a familiar, high-attention dramatization — it mirrors how real recommendations happen, so the viewer leans in instead of scrolling past. The CTA arrives conversationally ("use code FREEPACK") instead of as a hard sell, which keeps the ad-skip reflex from firing until the pitch has already landed. Run it only as a clearly labeled paid placement (Meta's "Sponsored" tag does the disclosure work); never seed it organically as if it were a real leaked conversation.

Credit: this reference distills the format popularized by Shiv Sakhuja and the Gooseworks team ([@shivsakhuja](https://x.com/shivsakhuja), [gooseworks-ai/gooseworks-ads-skills](https://github.com/gooseworks-ai/gooseworks-ads-skills)), who report the format performing strongly on Meta.

---

## When to Use This Format

**Good fit:**
- Reaction/discovery ads where the punchline is the recipient's curiosity ("wait, what app is that?")
- Promo-code offers — the conversational delivery feels far less ad-like than a code on a slate
- Products with a screenshot-able result: a number, a dashboard, a receipt, a before/after
- UGC-style angles when you don't have UGC creators on tap

**Poor fit:**
- Considered B2B purchases where a casual text exchange undercuts credibility
- Products with nothing visual or numeric to screenshot (fix the hook first, not the format)
- Brands whose compliance review can't approve dramatized conversations (regulated industries — check first)

**Platform fit:** Built for Meta Reels/Stories placements (9:16, 1080×1920) with a 1:1 center-crop variant for feed. Works on TikTok and YouTube Shorts with the same master file.

---

## Compliance and Grounding

This is a **dramatization** — a scripted conversation, not a real one. That's a standard, legitimate ad device, but two rules keep it honest and on the right side of FTC guidance:

1. **Every claim in the thread must be true of the product.** The race time, the savings math, the "5 minutes a day" — ground each one in a real customer result, review, or verifiable product fact, exactly as the Grounded Inputs rules in SKILL.md require. The conversation is fictional; the facts inside it can't be.
2. **Don't present the thread as a real testimonial.** No real customer names, no "this is an actual text from a customer" framing, no fabricated endorsements. The format persuades through recognizability, not through pretending to be found footage.

If a claim needs a disclaimer on your landing page, it needs one on this ad too.

---

## Concept Angles

Most iMessage ads fit one of six angles. Pick the angle before writing any copy — the most common failure mode ("script is fine but the ad feels off") is an angle mismatch, not bad lines. The strongest hooks share one of three traits: a specific number, a small act of self-trust, or a physically novel product mechanic.

| Angle | The hook attachment | The reveal |
|---|---|---|
| **Result-as-screenshot** | A number that brags by itself — race time, app summary, dashboard stat | "X minutes a day. that's it." |
| **Setup flex** | A photo of your space — tiny apartment gym, race-kit corner, desk setup | "this is the whole setup" |
| **Cancellation moment** | A confirmation receipt — gym cancellation email, "subscription cancelled" page | "$X/mo → $Y/mo. do the math" |
| **Feature-as-punchline** | A short clip of the product mechanic in motion | The mechanic *is* the brand |
| **Friend-asks-friend (inverse)** | The *peer* opens with the wow — "how are you doing this 😭" | *You* reply with the brand |
| **Receipt-as-hook** | A mundane financial document — statement, App Store receipt | A small act of self-trust |

---

## Anatomy of the Ad

```
0:00  Hook attachment lands (the screenshot the whole chat is about)
      ↓ short reactions, 250–450ms apart ("bro no way" / "wait is that real")
0:06  The question — "what app is that??"
      ↓ typing indicator … then the brand-name reply
0:12  The pitch, in texting voice — one or two bubbles max
0:15  The code — "use FREEPACK, first pack's free" (code renders link-underlined)
0:17  Beat of silence, then the closer — "bet" / "ok downloading"
0:18  300ms crossfade → static brand end card: logo, code, tagline (~3s)
```

**Script rules:**

- **8–14 bubbles total.** Shorter reads thin; longer loses the scroll-past viewer.
- **Write in real texting voice.** Lowercase, fragments, one emoji max per message, no marketing adjectives. Read it aloud as two friends — any bubble that sounds like ad copy gets cut.
- **The brand appears once, late.** The thread is about the *result* until someone asks. Naming the brand in bubble two kills the reveal.
- **Pacing has rhythm, not a metronome.** One-word reactions fire 250–450ms apart; sentence replies get 600–900ms of air after them; leave ~600ms of silence before the final reaction so it lands.
- **Typing indicators go before sentence-length peer replies**, optional before short reactions. The indicator appearing is silent (see SFX rules below).
- **The promo code goes inside a bubble**, styled with iOS's link-detection underline, *and* on the end card. Conversational delivery first, reinforcement second.

---

## Production Routes

Three ways to produce it, in order of control:

### Route 1: Off-the-shelf skill (fastest)

Gooseworks distributes their pipeline as an installable agent skill — `npx gooseworks install --all`, then invoke the goose-ads skill from your agent. It handles rendering, recording, SFX, and stitching end to end. Use this to validate the format before building anything custom. (Their ads-skills source repo is public but carries no open-source license — treat it as reference reading, not code to vendor.)

### Route 2: Code-based pipeline (full control)

The architecture that produces a convincing result: render the chat as HTML/CSS mimicking the iMessage UI, drive the animation with a timeline script, record it headlessly with Playwright, and assemble audio + end card with ffmpeg.

1. **Script as data.** Store the thread as JSON: participants (peer name, initials, avatar color), ordered messages (`from`, `text`, attachment paths, typing-indicator flags), theme, header. The script is reviewable and re-renderable without touching code.
2. **Render the chat UI in HTML/CSS.** Dark theme reads most native. Two variants: full-bleed chat, or the chat inside an iPhone frame (status bar + Dynamic Island) over a brand-relevant background photo — the framed variant reads more native in-feed and is the better default.
3. **Animate with a timeline, record in ONE continuous session.** All bubbles exist in the DOM but hidden (`display: none` — not `opacity: 0`, or the thread pre-allocates space and never "grows"). A driver script walks a timeline array revealing each bubble, driving the composer, and auto-scrolling. Never record scene-by-scene and concat — every page reload causes a visible micro-flicker.
4. **Type the composer for every sent bubble.** The typed text must exactly equal the sent text (a mismatch reads fake on second watch). Pace ~12–15 chars/sec with ±30% per-character jitter so it feels like thumbs, not a script.
5. **Record at native output resolution.** Set both the Playwright `viewport` *and* `recordVideo.size` to 1080×1920 — if you omit `recordVideo.size`, Playwright records a scaled-down video by default. Recording small and upscaling ships soft, blurry bubble text.
6. **Layer audio with ffmpeg.** SFX cues computed deterministically from the same timeline that drove the recording, so sounds land exactly on bubble pops.
7. **Stitch: chat → 300ms crossfade → static end card.** ffmpeg's `xfade` requires both inputs to match in resolution, pixel format, and frame rate — render the end card to a fixed-frame MP4 at the same specs as the chat recording before fading. Export the 9:16 master plus a 1:1 center crop.

### Route 3: Remotion (templated scale)

Once a winning script structure emerges, rebuild it as a Remotion composition (see [generative-tools.md](generative-tools.md)) with the thread JSON as props. Then variations — new hooks, new codes, new personas — are data changes, not re-productions. Right move at the "we're testing 10 script variants a week" stage, not for the first ad.

---

## Craft Rules (the details that sell the illusion)

These are the difference between "feels like a real chat" and "feels like a mockup":

- **The real send/receive sounds, never generic notification sounds.** The iMessage feel is mostly the audio. BigSoundBank hosts recordings of Apple's message sounds under CC0: send whoosh (`bigsoundbank.com/UPLOAD/mp3/1313.mp3`, ~0.5s) and receive tritone (`bigsoundbank.com/UPLOAD/mp3/1111.mp3` — trim to ~1.4s with a 400ms fade). Normalize loud (≈ -9 LUFS) so they cut through the music. Note the recordings being CC0 doesn't mean Apple has licensed its sound marks or UI trade dress — this is standard practice in the format, but regulated brands and risk-averse legal teams should review the iMessage mimicry as a whole; a generic chat-app skin (neutral bubbles, non-Apple sounds) is the fallback that keeps the mechanic.
- **No sound on the typing indicator.** iOS is silent when someone starts typing. Play the receive sound only when the actual bubble replaces the dots. This is the single most common tell.
- **Music bed: quiet lofi/hip-hop instrumental.** ~30% volume, highpass around 60Hz to clear room for the SFX, fade out ~1.5s before the code reveal so the CTA lands in relative silence.
- **Static end card — no zoom, no Ken Burns drift.** The brand slate must land hard; a drifting end card reads as filler.
- **Real brand logo SVG on the end card, never CSS-styled text.** Font-approximated wordmarks look amateur even when close. Pull the official SVG from the brand's press kit, Wikimedia, or brandfetch.com.
- **Hook screenshots: mimic the real app's UI, don't AI-generate it.** AI-generated app UIs ship garbled chrome that reads as slop. Build a small HTML page copying the actual app's brand colors, typography, and layout conventions (the Strava-orange strip, the "Public · 2h ago" timestamp) and screenshot it. Reserve AI image generation for *photographic* hooks — a beach photo, a lifestyle shot, the framed variant's background.
- **Audio mixing gotcha:** ffmpeg's `amix` divides volume by input count by default — pass `normalize=0` or the whole mix comes out mysteriously quiet. Then run the mix through a limiter with the ceiling just under full scale (e.g. `alimiter=limit=0.95`, ≈ -0.4 dB) so it's loud without clipping.

---

## Quality Checklist

Before shipping:

- [ ] Every factual claim in the thread traces to a real review, result, or product fact (Grounded Inputs)
- [ ] Script reads as real texting voice when read aloud — no marketing adjectives in bubbles
- [ ] Brand name appears only after the peer asks
- [ ] No sound on any typing indicator; receive SFX fires when the text bubble lands
- [ ] SFX land exactly on bubble pops (spot-check first and last)
- [ ] Every sent bubble had a full composer drive; typed text equals sent text
- [ ] No micro-flicker anywhere in the chat — the only cut is chat → end card (300ms crossfade)
- [ ] Promo code is link-underlined in its bubble and repeated on the end card
- [ ] End card is static with the real logo SVG
- [ ] Master is native 1080×1920; 1:1 variant is a crop, not a squeeze
- [ ] Final bubble gets ~600–800ms of air before the crossfade
- [ ] Audio is limited just under full scale (no clipping); music never fights the SFX

---

## Iterating the Format

Treat the thread as the variable and the pipeline as fixed. Test in this order — hook first, everything else after:

1. **Hook attachment** — the screenshot is the thumbnail and the first 2 seconds; it decides the scroll-stop
2. **Angle** — result-flex vs. cancellation vs. inverse changes who the viewer identifies with
3. **Code reveal phrasing** — "first pack's free with FREEPACK" vs. "FREEPACK gets you one free"
4. **Peer persona** — name, avatar, and texting style shift the perceived audience
5. **Length** — try a 12-bubble and an 8-bubble cut of the same script

The same architecture extends to further surfaces too — WhatsApp, Slack, a search box — same timeline-driven recording, different UI shell.

---

## Other iOS-Native Reveal Surfaces

Everything above about production (UI mockup → timeline-driven continuous recording → deterministic SFX cues → static end card), grounding, and disclosure carries over unchanged. What changes per surface is the *persuasion mechanic* and a handful of craft details.

| Surface | Persuasion mechanic | Reach for it when |
|---|---|---|
| **iMessage** | A friend's recommendation — social proof through dialogue | The product is discovered through results people share ("what app is that?") |
| **ChatGPT** | An authoritative answer to the viewer's own question | The problem is question-shaped — something people would literally type into ChatGPT |
| **Apple Notes** | A private confession made public — first-person, no dialogue | The angle is transformation or realization ("things nobody told me about 45") |
| **AirDrop** | A spontaneous peer share — "someone nearby thought this was worth sending you *right now*," with a built-in accept/decline decision | The product is something people pass to each other (a deal, a link, a find, a file) and the accept-tap can *be* the reveal |

The strongest signal for choosing: which of these surfaces already fills your audience's day. Recommendation products want iMessage; advice-seeking problems want ChatGPT; identity/transformation stories want Notes; and anything people spontaneously pass to each other wants AirDrop.

### ChatGPT Reveal

The viewer identifies with the *asker*. The typed question is the hook and must be the target customer's verbatim question — awkward phrasing and all ("why is my stomach so bloated all of a sudden at 47?"). The streaming answer names the problem's real mechanism, then the solution category; the brand lands in the answer's recommendation or in a typed follow-up ("what's the best one?").

**Craft details:**
- **Stream the answer in word chunks**, not character-by-character (that's typing, not generation) and not whole paragraphs at once. A subtle tick underneath the stream and a clean stop when the response completes; no iMessage tritones anywhere.
- **Type the question like thumbs, stream the answer like a model.** Two distinct rhythms — the contrast is what reads as "real ChatGPT."
- **Keep the answer scannable:** short paragraphs, a bolded phrase or a short list, exactly the way ChatGPT actually formats. A wall of text breaks the illusion and loses the viewer.
- OpenAI's interface is their trade dress — same legal-review posture as the Apple UI mimicry note above, with a generic "AI assistant" skin as the fallback.

**Compliance — stricter here than anywhere else in this family.** The "answer" is your ad copy wearing a lab coat: an authority costume. Every claim in it needs the same substantiation as a claim in your own voice, and the format's borrowed authority raises the bar, not lowers it. Do not put health, medical, or financial advice in a fabricated AI answer without legal review — that's the highest-risk version of this format. And never present the exchange as a real, unprompted ChatGPT output endorsing your product; it's a dramatization, same as the iMessage thread.

### Apple Notes Reveal

A different genre from the chat formats: **confession, not conversation.** The viewer watches someone type a private note — a list of realizations, a "things I wish I knew" entry — with the keyboard visible. The note's title is the hook and does the job slide 1 does in a carousel ("Things nobody told me about 45."). The product appears as one item in the list, named the way a person would actually write it to themselves — not the way a brand would.

**Craft details:**
- **Audio is keyboard taps only.** No chat SFX, no receive tones — a note has no other party. A quiet music bed still works underneath.
- **Type at real thumb pace with jitter**, same as the iMessage composer rule. One typo-and-correction reads as human; several read as staged.
- **Get the Notes chrome right:** title styled larger than body, the formatting bar above the keyboard, iOS-yellow accents. Same HTML-mimicry approach — and the same Apple trade-dress review note and generic-notes-app fallback — as everything else here.
- **Fit the note to the frame.** Write short enough that the whole note fits without scrolling, or scroll once, deliberately, late.
- **First person or it doesn't work.** The moment the note reads like ad copy ("[Brand] changed everything!"), the intimacy that makes the format convert is gone. The product mention should be the *least* enthusiastic line in the note.

The grounding rule hits differently here: the confession is a dramatization of a *composite, true* customer story — pull the realizations from real reviews and interviews (the Grounded Inputs corpus), and keep any numbers or outcomes to documented ones.

### AirDrop Reveal

The one interaction-native format in the family: the hook is an **incoming AirDrop request**, and the **Accept tap is the reveal**. The viewer watches from the *receiver's* POV — a translucent AirDrop card slides up, "[Sender] would like to share [preview]," with a gray Decline and a blue Accept. The curiosity is structural ("what is this and who's sending it?") and the accept/decline choice is a built-in micro-conversion beat baked into iOS itself. Tapping Accept transfers the item — and *that's* where the product, the offer, or the result lands.

**Craft details:**
- **The preview thumbnail is the hook.** It's the one image on the AirDrop card before Accept, so it has to earn the tap — same job as the iMessage screenshot attachment. Make it the result, the product money-shot, or the offer.
- **Cast the sender name like a real share.** "Sarah's iPhone," "Mom," "Jordan's MacBook" reads native; a brand name in the sender slot reads like an ad — save brand-as-sender for the reveal, not the incoming card.
- **The transfer progress ring is the signature motion — don't skip it.** Incoming card → a beat of hesitation ("accept?") → the Accept tap → the circular progress fills → the item lands + end card. That progress-ring beat is what makes it read as a real AirDrop and not a cut.
- **Audio is the AirDrop swoosh / received tone**, not the iMessage tritones. Same CC0-Apple-sounds sourcing and the same Apple trade-dress review note as the rest of the family, with a generic "nearby share" skin as the fallback.
- **Keep it short and get the material right.** The card's blur/translucency and the gray Decline / blue Accept button pair are the recognizable cues; a flat opaque sheet breaks the illusion. The whole beat is faster than the chat formats — the interaction *is* the ad.
- **Receiver POV by default; sender POV as the flex.** Receiving reads as discovery ("someone sent me this"); sending reads as a recommendation you're making ("had to AirDrop this to the group") — use sender POV when the angle is advocacy rather than discovery.

Grounding is the same family rule: it's a dramatization of a share, not a claim that a real person actually AirDropped your product. Every claim on the transferred item is substantiated per the Grounded Inputs rules, and the exchange is never presented as a real, unprompted endorsement.

---

## Reference: `references/meta-creative-formats.md`

# Meta Creative Format Taxonomy — Which Format to Make Next

A prioritized S→F catalog of ~51 Meta ad creative formats, built as a **decision aid for "which format do I make next,"** not an encyclopedia. Use it to pick a format before you brief it, and to stop pouring hours into formats that structurally can't do the job you need.

Distilled from Dara Denney's public tier list (10 yrs on Meta, teams that shipped ~20,000 creatives), re-expressed in this skill's voice — patterns credited, descriptions not copied.

## The one question that ranks everything

For any format, ask: **is this a *unicorn scaler* or a *supporting cast member*?**

- **Unicorn scaler** — punctures *cold, net-new* audiences and holds up as you scale spend. These are rare and worth disproportionate investment.
- **Supporting cast** — converts people already in the mid/low funnel. Useful, necessary, but it will *not* open new audiences no matter how much you spend on it.

That distinction is the whole ranking. A format isn't "bad" for being supporting cast — it's bad only when you expect it to scale into cold audiences and it structurally can't. **Build a portfolio:** a few unicorn scalers doing the puncturing, a bench of supporting cast doing the converting.

## Why creator-fronted formats top the list (Andromeda)

Meta's **Andromeda algorithm is persona-based** — it targets *personas*, not just interests. Creator-fronted formats win because they reach a persona *natively*: through a creator that persona already follows and trusts. The seed audience for a partnership ad literally starts from the creator's own audience. That's why founder content, partnership ads, and authority ads dominate the top — the format is doing the targeting.

**Practical signal to watch:** track rolling month-over-month *reach*. When it falls, you've saturated your current audience — deploy creator-fronted formats (especially partnership ads) to restore net-new reach.

## Production complexity legend

- **Low** — copy + one asset; you can make it today (statics, founder's letter, text-driven).
- **Med** — needs a creator, a shoot, a script, or an edit (yapper, green-screen, VSL script).
- **High** — multi-party, rights, or heavy production (celebrity, warehouse shoot, AI animation, press).

---

## S-tier — unicorn scalers (invest here first)

| Format | Funnel role | Complexity | When to use / when to skip |
|---|---|---|---|
| **Founder content** | Cold scaler | Low–Med | The reliable *first* winner at any production level. Tell the story of *why* you built the brand — you auto-connect with same-problem buyers. **Use** early, when you have no proven creative yet. Rarely a skip. |
| **Partnership ads** | Cold scaler | Med | **#1 investment priority.** "Making or breaking brands on Meta right now"; not running them is "a butter knife to a gunfight." Best path to personas + net-new reach. **Use** always, and deploy when rolling reach drops. Skip only if you genuinely can't source creators. See #529. |
| **VSL (video sales letter)** | Cold scaler | Med–High | Top-tier for anything that needs upfront **education** — health, wellness, fitness, complex mechanisms. **Use** when the buyer must understand *why it works* before buying. **Skip** for impulse/low-consideration products. Build the copywriting craft; the script is the ad. |

**S-tier tactic:** when you contract creators for partnership ads, *also* have each shoot a few low-fi creator statics (how they'd post a Story for the brand). Builds a mini-funnel per creator for near-zero marginal cost.

---

## A-tier — scales up nicely

Cold-capable with the right inputs; the next tier to test once your S-tier is running.

| Format | Funnel role | Complexity | When to use / when to skip |
|---|---|---|---|
| **Amateur investigation** | Cold scaler | Med | A creator "investigates" your product/niche (e.g. visiting competitors). Fresh, high-engagement. **Use** in categories where skepticism is the barrier. |
| **Yapper ads** | Cold scaler | Med | Creator yaps to camera with personal storytelling. **High ceiling, hard to nail** — needs the *right* creator + script + setting. **Skip** if you can't cast well; a mediocre yapper flops. |
| **David & Goliath** | Cold-capable | Low–Med | Position the brand as David vs. a big incumbent/obstacle; storytelling makes people root for you. **Use** when there's a clear villain (legacy category, bloated competitor). |
| **Grid-style statics** | Cold-capable | Low | Multi-product / SKU / bundle grid. Easy to make, was a top performer at a 9-figure brand. **Lowest-hanging fruit to test** — make some this week. |
| **Authority ads** | Cold scaler | Med | A doctor/dermatologist/expert fronts it. **Use** in hyper-competitive, trust-gated niches (supplements, beauty). Adds validation + creative diversity beyond UGC. |
| **Green-screen commentary** | Cold-capable | Med | Creator composited over content, commenting. **Use** in apparel especially, with an educational angle. |
| **Catalog / DPA** | Cold-capable | Low–Med | **Under-used truth:** not just retargeting — can run top-of-funnel/cold prospecting (DABA). Most brands leave this on the table. **Use** with a real catalog; currently a top performer for some accounts. |

---

## B-tier — solid supporting cast

Convert mid-funnel reliably; occasionally sneak into the top rotation with great messaging. Don't expect them to open cold audiences. Most are **Low** complexity (statics) unless noted.

TikTok love letter · Real short *(top-of-funnel support, Med)* · Callout ads · Before/after *(mid-funnel; watch claims)* · Progression *(mid-funnel)* · Tweet/Reddit statics *(great as the **first frame**; good in the $100k–250k spend range)* · Headline ads *(OG print-era; needs **amazing** messaging, pairs with callouts)* · Us-vs-them *(mid-funnel; sneaks into the top 8)* · Hot-girl IG stories *(mirror selfies / flat-lays)* · Creator low-fi statics *(the partnership tactic above)* · Objection-handling *(works fast, often top-15)* · Founder's letter static *(cranks during sales)* · Conversation ads *(Med; hard to execute)* · Educational infographics *(masquerades as content; under-used)* · Mood board *(apparel)* · Comment-reply · Challenging-your-beliefs *(Med; needs B-roll + known persona beliefs)* · Ugly / handwriting / post-it *(crush during sales periods)*

---

## C-tier — situational / operationally complex

Can win in narrow conditions but cost more than they return for most accounts. Reach for these only when the specific condition applies.

AI animation *(Pixar/claymation; High — hits net-new pockets initially, rarely holds long-term)* · Statistics ads *(luxury/retail + awareness/traffic objectives, **not** D2C ROI)* · Celebrity *(High; can crank or be a money pit)* · AI avatar *(has scaled **with** legal disclaimers, but phasing out as brands pick real creators)* · Warehouse *(High; great for sales, complex to shoot)* · Street interview *(often better to **fake/recreate** than capture live)* · Duet/reaction/stitch *(needs rights from the original creator)* · ASMR *(pet/beauty; needs specific ASMR creators)* · Regular UGC *(still works, but **general fatigue** on manufactured problem-solution VO + B-roll UGC)*

---

## D-tier — rarely moves the needle

Breaking-news ads *(born to replace unreliable press)* · AI billboard *(overdone/cheesy; only lands with punchy/taboo language in supplements)* · GRWM / day-in-my-life *(organic-native; doesn't scale on paid unless the product fits a morning routine)*

---

## E-tier — mostly skip

Text-only *(usually executed with bland AI copy; exception: founder's letter during sales)* · Testimonial statics *(marketers execute them badly — only worth it with golden-nugget testimonials)* · Listicles *(worked a year or two ago, dead lately)* · Carousel *(juice rarely worth the squeeze — multiple assets, unknown payoff)*

---

## F-tier — don't bother

Explicitly de-prioritized. These aren't just weak — they cost real time/rights and reliably underperform.

- **Press ads** — a rights/permissions nightmare now (Vogue et al. will come after you). Was a champion format years ago; the ground shifted.
- **Podcast ads** — a waste unless a **founder is on an actually well-known show**. Renting a studio or AI-generating a fake podcast clip doesn't pay off.
- **Notes-app / UX fake-native ads** — everywhere on guru reels, but **they do not convert**. The familiar UI makes *everyone* stop, so they fail to qualify the right people and **confuse the algorithm**. Skip regardless of how tempting the "native" look is.

---

## Cross-cutting principles

- **Portfolio, not silver bullet.** Only founder / partnership / authority / investigation / VSL / grid-static reliably scale cold. Everything else is a converter — staff both roles.
- **Andromeda is persona-based** → creator-fronted formats win because the format *is* the targeting.
- **Fake it when honest capture is painful** — street interviews and duet reactions can be recreated; don't wait for the perfect real moment.
- **Fatigue is real** on over-taught formats (manufactured UGC, notes-app, AI billboards). **Freshness itself is an edge** — a novel-but-honest format out-punches a saturated "best practice."

---

## Where the details live

This file is the **format map** — priority and selection. The *how-to-build* lives elsewhere:

- **Static formats** (grid, us-vs-them, headline, callout, before/after, founder's letter, FAQ, tweet/Reddit, etc.) → structural templates with copy slots in [static-ad-templates.md](static-ad-templates.md).
- **Video formats** (VSL, yapper, green-screen, UGC reaction, faceless/motion, iOS-native reveals) → the vertical-video production spec + creator-format library in [short-form-video-specs.md](short-form-video-specs.md), the motion-style pipeline in [motion-video-ads.md](motion-video-ads.md), and the iOS-native reveals in [imessage-video-ads.md](imessage-video-ads.md).
- **Deciding which specific concepts to make** (evidence-ranked, account-state-aware) → the Creative Strategy Loop in [creative-roadmap.md](creative-roadmap.md).
- **Kill/keep/scale math** once these are live → `ads` skill's [meta-decision-system.md](../../ads/references/meta-decision-system.md).

*Tier list and the unicorn-vs-supporting-cast framing adapted from Dara Denney's "I Ranked 51 Meta Ad Creative Types (Tier List)"; yapper/investigation craft informed by Oren John. Patterns credited, descriptions re-expressed. Tiers reflect a point in time — Meta's algorithm and format fatigue shift; re-verify against current account data.*

---

## Reference: `references/motion-video-ads.md`

# Motion-Style Video Ads (Faceless, Fully Generated)

> Format popularized by Borja ([@borjafat](https://x.com/borjafat)) and the open `super-video-maker` motion-collage recipe by [Bomx](https://github.com/Bomx/super-video-maker-skill); this guide is an original re-expression of the method, extended with a multi-style library and production lessons from building and shipping it end-to-end.

Produce a 15–45s faceless video ad or explainer from nothing but a concept: a styled
poster still (image model) → brought to life with subtle motion (image-to-video model)
→ narrated (TTS) → word-timed captions. No footage, no presenter, no editor. Cost per
finished video is roughly $3–6 in API calls; wall-clock ~15 minutes.

The format works because the *still* carries the idea (one literal, slightly surreal
visual per beat) and the *motion* only makes it breathe. Resist the urge to make the
video do the storytelling — this is animated poster design, not filmmaking.

## When to use

- Concept/explainer ads: one idea made concrete ("your CRM is a junk drawer")
- Top-of-funnel social video (9:16 Reels/Shorts/TikTok, 4:5 and 1:1 feed)
- Brand-response hybrids where a distinctive owned style beats stock UGC
- NOT for: demo/proof ads (screen recordings win), testimonial/UGC formats,
  anything requiring a real product shot as evidence

## Pipeline (provider-agnostic)

1. **Script** 3–6 beats, 20–45s of VO. One idea per beat. Calm and specific beats
   hype. End on a single CTA line.
2. **Poster stills** — one per beat, using a *style formula* (below). Generate beat 1,
   approve it, then pass it as a reference image for every later beat so the set reads
   as one series. Fix garbled label text by regenerating with a shorter phrase.
3. **Animate** each approved still with an image-to-video model (5–8s per beat).
   Motion belongs to the objects in the frame; the composition must not change.
4. **VO + captions**: one continuous TTS take, transcribe with word timestamps
   (whisper), cut beats at sentence boundaries, burn 2–3-word caption groups.
5. **Assemble**: concat beats trimmed to their VO spans (hold the last frame to pad),
   loudness-normalize to `I=-16:TP=-1.5:LRA=11`, export per-placement aspect.

**Provider options** (any combination works; the recipe is model-agnostic):

| Stage | One-key Gemini path | Alternatives |
|---|---|---|
| Stills | Nano Banana Pro (`gemini-3-pro-image-preview`) — excellent label typography | GPT-Image, Flux, Ideogram |
| Motion | Veo 3.1 fast image-to-video (note: 1080p requires 8s clips) | Seedance 2.0 via fal.ai, Kling, Runway |
| VO | Gemini TTS (calm voices: Charon/Kore) | ElevenLabs, OpenAI TTS |
| Captions | whisper word timings + PIL/ASS burn-in | CapCut, platform auto-captions |

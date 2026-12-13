# LegalNote Email Signature — Handoff Brief for Claude Code

This folder contains everything needed to **revamp the LegalNote HTML email
signature in alignment with the new legalnote.ai website design**. The current
signature works across Gmail (web + mobile), Apple Mail and Hotmail — the job is
to restyle it to match the new site, **without regressing the email-client
behaviour that took a long time to get right.**

Read the "Non-negotiable email constraints" section before writing any code. Most
of what looks obvious (border-radius, gradients, CSS classes, SVG icons) does not
survive being sent as an email. That section is the whole reason this is hard.

---

## 1. The goal

- Restyle the signature so it reads as part of the **new legalnote.ai website**
  (you have the site design in this Claude Code project — use its palette, type,
  spacing and component language as the source of truth).
- Keep the **same information and links** (Section 2).
- Keep it **rendering identically in a fresh compose AND in a reply/forward** —
  this was the single most painful bug and the fix is structural (Section 5).
- Output: a single self-contained `.html` file that renders the signature on a
  plain page, installed by the visual-copy method (Section 6).

---

## 2. Identity content (exact — do not change wording)

| Field | Value |
|---|---|
| Name | **Jazz Dennis** (with a blue verified-tick badge after the name) |
| Title | **Founder / Director** |
| Company | **LegalNote** (in brand terracotta) |
| Email | jazz.dennis@legalnote.ai → `mailto:` link |
| Website | legalnote.ai → `https://legalnote.ai` |
| LinkedIn | https://www.linkedin.com/in/jazz-dennis-46255b395/ |
| Tagline (italic serif) | *Protecting fee-earners when memory fades, and regulators examine files* |
| Button 1 (outlined) | **Visit LegalNote** → https://legalnote.ai |
| Button 2 (filled terracotta) | **→ Request Early Access** → https://legalnote.ai |

Notes:
- There is **no phone number** (deliberately removed — an old version had
  `7539371964`; do not reintroduce it).
- The small-caps `LEGALNOTE.AI` text link that appeared in some drafts was
  removed in favour of the two buttons.

---

## 3. Brand standards (current signature)

Swap these for the new website's tokens where the site differs — the website is
the source of truth — but these are what the signature uses today:

**Colours**
- Primary / terracotta: `#B5451B`  (buttons, company name, accents)
- Text dark: `#1a1a1a`  (name)
- Text mid: `#4a4a4a`  (title, tagline)
- Text light: `#6b6b6b`  (email)
- Border / hairline: `#e8e0d8`
- Card background: `#ffffff`

**Type**
- Brand serif (name, company, tagline, buttons): **Cormorant Garamond** →
  email-safe fallback **Georgia**
- Brand sans (title, body): **DM Sans** → email-safe fallback **Arial**
- ⚠️ Web fonts (`@font-face` / Google Fonts) **do not load in email clients.**
  The signature must use the fallbacks (`Georgia` / `Arial`) as the actual
  inline `font-family`. Use the brand fonts only if you also host and the client
  supports them — assume it won't. Design to look right in Georgia/Arial.

**Layout**
- Fixed card width **460px**, 1px border `#e8e0d8`, subtle rounded card.
- 3px terracotta accent bar across the top.
- Left column: globe + LinkedIn icons stacked, in a bordered sub-cell.
- Middle: logo → name+tick → title → company → email.
- Right: 140px headshot with rounded corners.
- Hairline divider → italic tagline → two buttons side by side.

---

## 4. Current structure (reference file)

`legalnote_signature_current.html` is the **live version in Jazz's emails right
now** (v11). Open it in a browser to see the target. It is table-based, fully
inline-styled, and every image is embedded as base64. Use it as the structural
starting point; restyle, don't rebuild from zero unless the new design demands it.

---

## 5. ⚠️ NON-NEGOTIABLE EMAIL CONSTRAINTS (read this)

Gmail (and Outlook) **rewrite the HTML when the email is sent**, stripping most
CSS. What looks perfect in the compose window breaks on arrival. These are the
rules that make it survive. Breaking any of them is what caused the bugs we spent
weeks on.

1. **All styling must be inline on the element.** No `<style>` block, no CSS
   classes, no `@keyframes` — Gmail deletes them on send.

2. **No CSS for structural lines/bars.** `border-radius`, `overflow:hidden`,
   `linear-gradient` and `box-shadow` are all stripped.
   - The top accent bar and the hairline divider must be **real PNG images**
     with explicit `width` and `height` attributes on the `<img>` tag — not a
     coloured/gradient table cell.

3. **Rounded photo corners must be baked into the PNG's alpha channel**, not done
   with `border-radius`. CSS rounding disappears on reply/forward and the photo
   goes square. Bake the rounded mask into the image pixels.

4. **Spacer cells: use a zero-width character with `line-height:0;font-size:0`
   applied together** — never `&nbsp;` held down by `font-size:0` alone. Gmail
   resets `font-size:0`, the `&nbsp;` springs back to ~20px, and you get a fat
   mystery bar. (This was the "thick orange block" bug.)

5. **Fixed widths everywhere.** Card = fixed px width, every `<td>` has an
   explicit width. This stops Gmail reflowing the layout differently between
   compose and reply.

6. **Buttons = table cells**, coloured with the `bgcolor` attribute (not just CSS
   background), with an explicit `height`. If `border-radius` is stripped they go
   square but stay the right size and colour instead of collapsing.

7. **Icons must be PNG, not SVG.** Gmail blocks `data:image/svg+xml` URIs — they
   render as broken images. Rasterise every icon to PNG.

8. **Animations: only animated GIF survives.** CSS animation is stripped. The
   current logo has a subtle shimmer as an **animated GIF** (plays in Gmail,
   Apple Mail, Hotmail; Outlook shows the first frame only, which is fine).

9. **Image hosting.** External hosting failed in testing — postimages.org blocks
   hotlinking, and GitHub `raw.githubusercontent.com` returned 403. So every
   asset is **embedded as base64** in the current file.
   - **Opportunity for the revamp:** now that legalnote.ai is a real site, hosting
     the images under the legalnote.ai domain (an `/assets/` path or the site's
     CDN) is the *proper* fix and keeps the HTML tiny. If you host there, use
     absolute `https://legalnote.ai/...` URLs with explicit `width`/`height`.
     Otherwise, keep base64 — it is the proven-safe fallback.

**Image-processing tip** (Python/Pillow): to make the solid logo transparent,
open the **JPG** (`assets/logo-solid-hires.jpg`), convert to `RGBA`, and set
alpha to 0 per pixel where brightness `(r+g+b)/3` is above a white threshold.

---

## 6. Install method (how the signature gets into Gmail)

The signature is **not** pasted as HTML source. It is installed by a visual copy:

1. Open the generated `.html` file in a browser.
2. `Cmd/Ctrl + A` to select the whole rendered page.
3. `Cmd/Ctrl + C` to copy.
4. Gmail → Settings → See all settings → General → Signature → (delete old one)
   → Create new → click in the box → `Cmd/Ctrl + V`.
5. Scroll down → **Save Changes**.

This pastes the *rendered* signature, not the code, and also sidesteps Gmail's
~10,000-character HTML paste limit. So the generated file should render **only
the signature** on a clean white page (no instruction boxes, no extra chrome —
anything else on the page gets selected by Cmd+A and pasted in too).

Two Gmail settings worth setting once (web only):
- Signature defaults: set the signature for **both** "new emails" and "reply/forward".
- Tick **"Insert signature before quoted text"** — removes the `--` line and
  puts the signature under your reply instead of at the very bottom of the thread.
- The Gmail **mobile app** ignores these and always appends at the chain bottom;
  turning off "Mobile Signature" in the app makes it fall back to the web signature.

---

## 7. Assets in this folder

| File | What it is | Use |
|---|---|---|
| `assets/logo-solid-hires.jpg` | 898×278 **solid** wordmark | **Primary logo source.** Make transparent as needed. |
| `assets/logo-solid-clean.png` | 312×104 tight clean crop of the wordmark | Lower-res alternative / quick reference. |
| `assets/headshot.jpg` | 847×847 final headshot (smiling, navy turtleneck, light background) | Resize to 140px wide, bake rounded corners into alpha. |
| `assets/icon-linkedin-source.png` | 980×980 blue LinkedIn tile | Recolour/resize to the icon style; export PNG. |
| `assets/icon-globe-source.png` | 626×556 globe outline | Resize to the icon style; export PNG. |
| `legalnote_signature_current.html` | The live v11 signature | Structural starting point / visual target. |

**⚠️ Logo warning:** a file named `LegalNote_Word-Logo_-_Black_on_White.png`
(the sketch/outline version) exists elsewhere and renders as a **near-black
box** — it is deliberately **excluded** from this pack. Use the `.jpg` solid
version. If you ever see the logo come out as a black rectangle, you've grabbed
the outline PNG.

Note: the verified blue tick badge and the shimmer are generated in code in the
current build (not separate source files) — regenerate them to match the new
design.

---

## 8. Suggested first prompt for Claude Code

> Here's my current LegalNote email signature and its brand/constraints
> (`LEGALNOTE_SIGNATURE_BRIEF.md`). Restyle it to match our new website design in
> this repo — same content and links, new look. It must obey every rule in the
> "Non-negotiable email constraints" section (inline styles only, PNG bars/icons,
> baked rounded corners, fixed widths, GIF-only animation). Render only the
> signature on a clean white page so I can install it with Cmd+A → Cmd+C → paste
> into Gmail. Show me the result before embedding/hosting the images.

Then iterate from there (colours, spacing, whether to host images on legalnote.ai
vs base64, headshot treatment, animation).

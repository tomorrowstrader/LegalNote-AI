# Brief: the data residency flight (landing page map)

Two parts. Part A is for you. Part B is the prompt pack to paste, shot by shot, into Higgsfield (or any image-to-video tool: Veo, Kling, Runway, Luma).

---

## Part A: what this film is for, and how to make it work

**The need.** The COLP scrolls through seven steps and should feel that a meeting physically travels: London, Frankfurt, Amsterdam, Dublin, back to London, and that every copy has a home and an end date. The film replaces the flat map panel on the right of the section, and the page scrubs it with the scroll, exactly as the map camera does now (canvas version 84).

**How it is built (the route I recommend).** A hybrid, not one long generated flight:
- The **brand map** (cream land, gold routes) stays as the thread between cities. The camera rises out of each city into the map, flies the gold route, and drops back down into the next city.
- At each stop, a short **real-city clip** (4 to 6 seconds), generated in Higgsfield from a still you create first.
- The city name, the gold route line, the dot and the labels ("Audio · 7 days", "Copy deleted") are **added on the page in code, not generated**. AI tools garble text and wander off a route.

**Why not one continuous AI flight.** Image-to-video tools make 5 to 10 second clips. They can't hold a single camera across 1,500 km of sea, and they invent geography. Joining clips through the map makes each cut look intended rather than covering a seam.

**Other routes I considered:**
| Route | Strength | Weakness |
|---|---|---|
| Higgsfield clips joined through the brand map (recommended) | Looks like cinema, on brand, quick to iterate | Cities are convincing but not accurate to the street |
| Google Earth Studio flight, graded to brand colours | Real 3D cities, a true continuous camera path, free | Needs "Google" attribution on screen; looks like Google Earth however it's graded; its terms don't allow its frames to be fed into AI tools |
| Licensed drone stock (Artgrid, Storyblocks) graded to brand | Real places, no AI artefacts | Costs money per clip, footage won't match across cities, and the grade needs a lot of work |
| Code only (the current map camera, plus 3D tilt and terrain) | Exact, live, light to load | Never feels like flying through a real city |

**The weak points of the recommended route, as a hard critic would put them:**
- *Accuracy (compliance).* The cities are where the providers' regions are, not where the buildings are. A data centre sits in an industrial park, not in front of the canals. Keep the shots to city atmosphere, with no building, campus or logo that suggests "this is the data centre". The labels on the page carry the facts.
- *Truth of Frankfurt.* Frankfurt is only true once `RECALL_REGION=eu-central-1` is confirmed in Railway (HQ task still open). Don't publish the film before that's confirmed.
- *Dublin.* "Copy deleted" is only true once the AssemblyAI deletion fix is merged and deployed.
- *Weight.* A scroll-scrubbed film is heavy. Target under 6 MB at 1280 px wide, encoded with every frame a keyframe (see Part B, section 6) so scrubbing doesn't stutter. Keep the code map as the fallback for reduced motion and slow connections.
- *Recognisable landmarks.* Brand guidance in the opening film brief forbids recognisable places. This film is the deliberate exception: the cities are the point. Still no signage, shop names, number plates or faces.

**What would change the answer:** if Higgsfield can't hold the palette across clips, switch to Google Earth Studio for the flight and use Higgsfield only for the close city moments.

---

## Part B: the prompt pack (paste from here)

### 1. Master style: paste at the end of every image and video prompt

> Cinematic aerial photography at golden hour turning to dusk, warm low sun, long soft shadows, light haze. Graded to a restrained cream-and-gold palette: highlights cream #FBF8F3 and #F4ECE1, midtones warm sand #F1E6D3 and #E7D6BA, accents antique gold #B08A45 and pale gilt #E6C987, deep tones espresso brown #2E221B and cognac #9C6B43. Desaturated, warm blacks, soft film grain, gentle bloom on highlights, calm and expensive, like a private bank's film. Smooth, unhurried camera, no shake. No text, no signage, no logos, no people visible, no cars in close-up, no number plates.

### 2. Negative prompt: use wherever the tool accepts one

> text, letters, words, captions, watermark, logo, signage, brand names, number plates, faces, people in close-up, hands, teal and orange grade, neon, cyberpunk, saturated blue sky, harsh midday sun, fisheye, drone shake, motion blur smear, morphing buildings, melting architecture, duplicated landmarks, sci-fi data streams, glowing circuit lines, servers, data centre exteriors, cartoon, illustration, map labels

### 3. Start frames: make these stills first (image model)

Generate each at 4:3 (the map panel is roughly 1.16:1, so 4:3 crops cleanly), 2K or larger. Keep the best one per city and reuse its seed for the end frames.

1. **Bird's-eye over north-west Europe.** "Extremely high aerial view of north-west Europe at golden hour from the edge of the atmosphere, Great Britain, Ireland and the Low Countries visible as warm sand-coloured land against a pale cream-grey sea, soft cloud wisps, the curvature barely visible, quiet and vast." + master style.
2. **London.** "Low aerial view over the River Thames in central London at golden hour, the river a ribbon of gold light, stone and brick rooftops, a distant cluster of towers softened by haze, camera above the river looking east." + master style.
3. **Frankfurt.** "Aerial view of Frankfurt am Main at dusk, the river Main catching gold light, a compact cluster of glass towers in soft focus behind older rooftops, warm windows beginning to glow." + master style.
4. **Amsterdam.** "Low aerial view over the concentric canals of Amsterdam at golden hour, narrow gabled houses, still water reflecting a cream sky, bare trees along the canals, no boats in close-up." + master style.
5. **Dublin.** "Aerial view of Dublin at golden hour following the River Liffey towards the sea, Georgian rooftops, bridges catching low sun, the bay a soft gold haze in the distance." + master style.
6. **Back to London (evening).** "High aerial view of London at blue hour turning to night, the Thames a dark gold line, city lights warm amber rather than white, calm and settled." + master style.
7. **Return to bird's-eye.** The same as frame 1, at dusk, with faint warm city lights in London, Amsterdam, Frankfurt and Dublin.

### 4. Shot list: image-to-video prompts

Each shot is 5 seconds unless stated. Each starts from the matching still in section 3. "Hand-off" says how the shot meets the brand map, which you add in the edit.

| # | Step on the page | Start frame | Video prompt (then add the master style) | Hand-off |
|---|---|---|---|---|
| 1 | Bird's-eye, before step 1 | 1 | "Very slow, smooth descent from high altitude towards south-east England, clouds drifting past below the camera, the land growing larger, steady and calm." | Ends dissolving into the brand map, zooming to London |
| 2 | 01 London: Consent comes first | 2 | "Slow forward glide along the Thames at rooftop height, gentle drift right, golden light flickering on the water, serene." | Begins out of the map; ends rising up into the map |
| 3 | 02 Frankfurt: LegalNote joins your meeting | 3 | "Camera descends through thin haze and levels out over the river Main, slow arc left around the towers, window lights coming on one by one." | In and out through the map; the gold route Frankfurt to Amsterdam is drawn in code |
| 4 | 03 Amsterdam: Your audio is stored | 4 | "Smooth low glide along a canal, slight push-in, reflections shimmering, a sense of a safe, quiet place." 6 seconds. | Ends rising fast into the map for the long flight |
| 5 | Flight Amsterdam to Dublin | none (map only) | Built in code or the edit: the map tilts slightly, the camera pulls up, the gold dot races across the North Sea and Britain, then the camera drops. Optional AI clip: "Fast, smooth flight just above soft gold-lit clouds heading west, sun low ahead, speed felt but stable." 4 seconds. | Speed lives here: the only fast moment |
| 6 | 04 Dublin: Speech becomes a transcript | 5 | "Camera sweeps in from the bay and slows over the Liffey, gentle bank right, low sun across the bridges." | Rises into the map; the route Dublin to London is drawn |
| 7 | 05 London: The transcript goes on the file | 6 | "Slow, settling descent over the Thames at blue hour, the camera coming to rest, lights warm, a feeling of arrival and safekeeping." 6 seconds. | Holds |
| 8 | 06 UK and EU: Your attendance note is written | 1 (dusk) | "Slow pull back and rise to high altitude over Britain and the near continent, the whole region in soft gold haze." | The page adds the "within the UK and EU" glow |
| 9 | 07 Day 7: The audio is deleted | 4 | "Same canal as shot 4, now at night, very slow push-in, one warm window light softly goes out." 4 seconds. | The page shows "Audio deleted, day 7" |
| 10 | Summary | 7 | "Very slow rise to the edge of the atmosphere, four warm city glows below, stillness." Hold the last frame. | Ends on the brand map with the KEPT / DELETED pill |

**Camera language to keep across all shots:** one direction of travel per shot, ease in and ease out, never a whip pan. The fast feeling comes from the transitions through the map (shot 5), not from the city shots.

### 5. Consistency tips for Higgsfield

- Lock the grade: generate all stills in one session with the same style text, and reuse seeds.
- If a clip drifts to blue or teal, re-run it with "warm cream and gold grade" moved to the front of the prompt.
- Reject any clip where buildings morph, rivers change course or text appears.
- Generate 3 to 4 takes per shot and pick on stability, not drama.

### 6. Edit and delivery

- **Edit:** join the clips in order. Between cities, cross-dissolve (about 0.6 seconds) into a screen recording of the brand map flying the route (record the canvas section at version 84 or later). Colour-match every clip to the map's cream and gold.
- **Length:** about 50 to 60 seconds in total. The page maps it to the same 1,950 px of scroll the section holds for now, so roughly 8 seconds per step.
- **No text in the film.** The page draws the labels, route line, dot and pill on top.
- **Export:** 1280 × 1100 (the map panel shape), H.264, every frame a keyframe so scroll scrubbing is smooth:

```bash
ffmpeg -i flight_master.mov -vf "scale=1280:-2,fps=24" -c:v libx264 -preset slow -crf 26 -g 1 -pix_fmt yuv420p -movflags +faststart -an residency-flight.mp4
```

- Also export a WebM (VP9, `-g 1`) and a poster still of the summary frame as the fallback.
- Send me the final file and I will wire it into the section: scroll scrubbing, step timings matched to the cuts, and the code map kept for reduced motion.

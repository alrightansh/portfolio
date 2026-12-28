# PROJECT.md: alrightansh.com reference

Working notes for anyone (human or agent) changing this site. Read this first.

## What the site is

- `/`: **the flight**. A scroll-driven three.js flight over a particle terrain that opens with the bio and skills, then
  experience and projects, then nine real-data map stops in a row, each linking to its section of the work pages. The
  order is the order of `STATIONS` in `src/scripts/content.js`. This is the site's identity; change it with care.
- `/work/` and its case studies: **reading pages** for recruiters and engineers. Normal document scroll, same type,
  colour and motion as the flight. Added in the Enterprise GIS upgrade (see below).

| Route | Purpose |
|---|---|
| `/` | The flight (unchanged experience; links into the work pages) |
| `/work/` | Overview: positioning, focus areas, experience, skills matrix, contact |
| `/work/utility-network/` | Case study: Smallworld to Esri, ArcGIS Utility Network, network data, PostGIS, FME, Python, Power BI |
| `/work/utilities-in-3d/` | Case study: AHN6 LiDAR over a block of Wierden, wires fitted as parabolas, tree clearance, sewers and where the water goes; charts from `src/data/lidar-figures.js` |
| `/work/ai/` | AI meets GIS: MCP server architecture with status labels |
| `/work/research/` | The four research projects in flight order, each linked to its stop in the flight; Utilities in 3D links on to its case study. The old `/work/earth-observation/` redirects here (301 in `public/_redirects` and `nginx.conf`) |
| `/work/maps/` | Five map sets (India and Kerala land cover, urban growth, a groundwater plume, glacial lakes): text in `src/data/maps.js`, images `public/work/map-*` from `tools/work/build_maps.py`. The glacial lakes notice and the source credits must stay |

Deep links into the flight: `/#utility-networks`, `/#utilities-in-3d`, `/#toolkit`, `/#remote-sensing`, `/#neugal`, `/#sun-and-wind`,
`/#himachal`, `/#himachal-from-orbit`, `/#groundwater-plume`, `/#india-land-cover`, `/#kerala`, `/#urban-growth`, `/#glacial-lakes`, `/#gispost`, `/#paper-peaks`, `/#makemedizzy` (ids live in `src/scripts/content.js`).

## Stack

- Astro 5 (static output, `trailingSlash: "always"`), three.js 0.170, no UI framework, no CSS framework.
- Fonts: Overused Grotesk 400/500, self-hosted in `public/fonts/`. Code uses the system monospace stack.
- Code highlighting: Astro's built-in `<Code>` (Shiki) with a custom theme; tokens become classes at build time
  (`src/scripts/code-theme.js`) because the CSP forbids inline styles.
- Hosting: Cloudflare Workers static assets (`wrangler.jsonc`). Every push to `main` builds and goes live through
  Workers Builds; other branches get a preview URL. A failed build leaves the live site as it was. Docker (node build,
  nginx-unprivileged) stays for local testing and as a fallback host. See `DEPLOY.md`.
- Headers and redirects exist twice: `public/_headers` and `public/_redirects` for Cloudflare, `security-headers.conf`
  and `nginx.conf` for Docker. Change both sides together.

## Performance (the flight)

`src/scripts/scene.js` picks a quality tier once (`QUALITY`). Image quality is full on every device (pixel ratio
1.5, full terrain mesh and dust); phones and machines with 4 or fewer cores get 2x instead of 4x multisampling and 14
volume-march steps instead of 18. `main.js` lowers the render scale only after a long run of very slow frames, and
never below 85% (`adapt`). `world.warm()` compiles every shader and uploads every texture as each map stop loads, so
no stop stalls on first view.

## Loading, fallback and accessibility (Phase 0 of the simulation upgrade)

- **On-demand stops.** Only the hero loads up front (about 0.9 MB: page, script, fonts). `main.js` (`manageStops`) loads a map
  stop when the flight is heading within 2.6 stations of it, one at a time, and disposes stops more than 2.8 stations
  away (geometry, materials, textures). The hint reads "Loading the map" if you arrive before it is ready.
- **Plain version (`#fallback` in `index.astro`).** Every stop as real HTML with links, built from `content.js`. Shown when
  WebGL cannot start (`main.js` `noFlight`), when the bundle has not started within 8 s (`public/fallback.js`), when
  the flight is not up within 8 s, and without JavaScript (`public/flight-noscript.css`). A late start removes it.
- **Reduced motion.** Scroll, swipe and keys step stop to stop (the camera cuts); ambient motion starts paused, with a
  "Play motion" button in the header (`#motionBtn`) for everyone.
- **Hidden tab.** No frames are drawn (browser), and the audio context suspends (`audio.sleep`).
- **Packed assets** (`tools/pack/pack_assets.py`, run after the stop builds). PNG data layers become lossless WebP
  (pixel-identical, checked); normal maps and the flood photo WebP q90; the LiDAR points and the Himachal elevation
  `.pack` files (zigzag deltas in byte planes, gzip), decoded in a worker (`unpack-worker.js`, `unpack.js`) with the
  browser's DecompressionStream. The original `.png`/`.bin` files stay in `public/` as the packer's input; the flight
  no longer requests them.
- KTX2/Basis was not adopted: over the wire WebP is smaller for these maps, the transcoder is about 200 KB, and ETC1S
  visibly softens the normal maps. Revisit if GPU memory becomes the limit on phones.

Baseline (live, 26 Dec 2026, before Phase 0): 41.5 MB before the hero was usable, 9 to 13 draw calls per frame,
116 MB JS heap after a full flight. Frame rate cannot be measured in the cloud container (software GPU).

## Engine core: `src/engine/`, no scene knowledge

The drone (Phase 2) was tried and removed at the owner's request: no craft, no free flight, no Rapier.

| Module | What it does |
|---|---|
| `clock.js` | Fixed 1/60 s step with accumulator, max 4 substeps a frame, alpha for interpolation. The scroll flight (`stepFlight` in `main.js`) runs on it, so it moves the same at 30, 60 and 144 fps. |
| `quality.js` | Tiers low / medium / high from measured frame time: 1 s over budget steps down, 5 s under 75% of budget steps up. Budget 60 fps (laptop, desktop), 30 fps (coarse pointer). Tiers set the render scale 0.8 / 0.9 / 1. |
| `stateMachine.js` | `boot → hero → cruise → approach → inspect → depart`. Mirrored to `body[data-flight]`. |
| `xpbd.js` | XPBD ropes and cloth (distance constraints, compliance, substeps) and a catenary solver. |
| `gpuSim.js` | Ping-pong render targets for grid simulations, float where renderable, else half float. |
| `debug.js` | `?debug`: fps, CPU ms, GPU ms (timer query, where available), draw calls, triangles, geometries/textures, heap, tier, state; `tune()` sliders. Separate chunk plus `/debug.css`. |

Tests: `npm test` (node:test): fixed-step determinism at 30/60/144 fps, stall cap, rope length (< 0.5%) and catenary
sag (< 3%), quality tier timing, state edges.

## Text layout rules (overlap audit, 27 Dec 2026)

- Checked by flying the whole site at 1280x800, 1440x900, 1366x768, 1920x1080, 390x844, 768x1024, 844x390, 740x360
  and 667x375 and testing every pair of visible text blocks for intersection: none left (stage titles mid-roll are
  clipped by their own masks).
- Short landscape screens (`orientation: landscape` and height up to 600 px, phones on their side included) get a
  compact layout at the end of `index.astro`'s styles; under 769 px wide it also undoes the portrait phone layout.
- Leaving station labels fade out in 0.28 s so they never sit under the next title.
- Map place names and the scale bar hide while they would cross the HUD's text (`makeResearchHud().place`).
- The motion button ("Pause" / "Play") sits in the footer beside Share; header and footer buttons take the label size.

## Hangs fixed (27 Dec 2026)

Cause: since stops load on approach, each stop's build ran mid-scroll on the main thread. Measured (long tasks,
software GPU): Himachal 1.3 s in one block (1.5 s of `texSubImage2D`: decoding and uploading two 4096 px images plus
ten 2048 px layers, about 250 MB of GPU memory with mipmaps), Neugal 0.4 s, and a 1-million-vertex Himachal mesh.
- `loadImage` (`stop-kit.js`) decodes with `createImageBitmap` off the main thread (no colour conversion, no
  premultiply, so data layers stay exact); falls back to `TextureLoader`.
- `world.warm()` uploads one texture per animation frame instead of all at once.
- Himachal uses the 2k albedo and normal maps and every second elevation sample (260k vertices) on every screen.
- Stops start loading 2.6 stations ahead (disposed beyond 2.8, so no more than five are on the GPU), so they are ready on arrival.
Result: no long task during the flight (was 2.4 s in total); two remain at page start, behind the loader.

## GPU only, and stop loading (28 Dec 2026)

- **GPU only** (`src/scripts/gpu.js`): when the browser draws WebGL in software (graphics acceleration off, no usable GPU),
  the flight does not start and the plain version explains how to turn acceleration on. Test it with Chrome's
  `--disable-gpu`. A reduced-quality light mode was live for a few hours before this and was dropped: too blurry.
- **Map data is retried** (`src/engine/fetchOk.js`): four more tries over about 15 s for dropped connections, 429 and 5xx.
  Before, one failed request removed a map for the rest of the visit. `#mapWait` shows "Loading the map..." in the middle
  of the screen while the flight waits for one (Himachal takes about 12 s at 10 Mbps).
- **Stops stay hidden until ready**: `loadStop` calls `world.warm(objects)`, which compiles the shaders, uploads the textures
  and draws each part once into one pixel, one per frame, before the stop is shown. `gridGeometry` (`stop-kit.js`)
  builds the large terrain grids in typed arrays.
- With a GPU the longest frame while flying is 30 to 55 ms once Chrome's shader cache is warm. The first visit in a new
  browser profile still has single 60 to 160 ms freezes: Chrome compiling its own page-drawing shaders. Drawing the labels
  early behind the loader, and removing text shadows or blend modes, did not change them.

## Hard constraint: Content Security Policy

`public/_headers` (live) and `security-headers.conf` (Docker) send `script-src 'self'; style-src 'self'`. Therefore:

- No inline `<script>` (except `type="application/ld+json"` data blocks with `is:inline`) and no inline `<style>`.
- No `style="..."` attributes in markup. Set styles from JS through CSSOM (`el.style.x = ...`), which CSP allows.
- `astro.config.mjs` sets `build.inlineStylesheets: "never"` and `vite.build.assetsInlineLimit: 0` so Astro never
  inlines small CSS or JS. Do not remove these.
- After a build, `dist/**/*.html` must contain no `<style` and no `<script>` without `src`, apart from JSON-LD.
  `npm run build` enforces this with `tools/check-csp.mjs` and fails otherwise, which also stops the deploy.

## Layout of the code

```
src/pages/index.astro            flight page (HUD markup + styles)
src/pages/work/*.astro           reading pages
src/layouts/Page.astro           shared head (meta, OG, JSON-LD), chrome, menu, contact outro, ticks
src/components/*.astro           Hero, Contours, Chapter, Flow, NetworkDiagram, Equation, CodeTabs, CodeBlock,
                                 Compare, SkillsMatrix, Status, Figure, ProjectCase, Cta
src/components/charts/*.astro    build-time SVG charts (Columns, BarList, DotRows) in a ChartFrame with a DataTable view
src/data/site.js                 person, links, nav, status vocabulary
src/data/{flows,skills,ai,projects,code}.js   structured copy for the reading pages
src/data/lidar-stats.json        Utilities in 3D figures (tools/lidar/analyse_lidar.py)
src/data/lidar-figures.js        chart rows, copy and flows for /work/utilities-in-3d/, all read from lidar-stats.json
src/styles/base.css              tokens, @font-face, reveal primitives, ticks, page-change bar (both page types)
src/styles/page.css              reading-page styles
src/scripts/main.js              flight orchestration (boot, virtual scroll, stops, deep links)
src/scripts/atlas.js              base of the five map stops (atlas-india, -kerala, -growth, -plume, -lakes): relief, close-up
                                 patches, exact class pixels, labels. Data: public/atlas/ from tools/atlas/build_atlas.py
src/scripts/ui.js                DOM motion primitives, shared by the flight and the reading pages
src/scripts/transition.js        page changes: the accent bar sweeps, the page fades to the background
src/scripts/page.js              reading-page entry
src/scripts/page-reveal.js       reveal on entering the viewport ([data-split], [data-block], [data-items], [data-img])
src/scripts/page-chrome.js       top bar, menu, hero drift, chapter ticks, magnet button, contour draw-in
src/scripts/page-flow.js         pipelines: rail draw-in, pulse, stage HUD, scroll-pinned mode
src/scripts/page-network.js      Utility Network schematic: energise-in, legend isolation, subnetwork trace
src/scripts/page-widgets.js      code tabs, equation highlight
src/scripts/page-charts.js       chart readouts on hover, tap and keyboard (every value is also in the table view)
src/scripts/contours.js          build-time contour field (noise + marching squares) for hero backgrounds
src/scripts/code-theme.js        build-time Shiki theme + style-to-class transformer (CSP)
src/scripts/content.js           flight copy (stations, with deep-link ids and links to the work pages)
public/work/                     WebP images for the reading pages (tools/work/build_images.py), versioned -v1
public/og.jpg                    1200 x 630 social image: a still of the flight's hero
```

Reveal markup on reading pages: `data-split` for headings (no links inside), `data-block` for paragraphs and blocks
(a flex or grid container gets its mask outside it), `data-items` or `data-items="fade"` for lists (use fade when the
item's own box must stay intact, e.g. chips or definition rows), `data-img` for figures, `data-delay` / `data-stagger`
to tune. Never put a hairline on the last item with `:last-child` inside a revealed list: the wrapper changes the
tree; put the closing line on the list instead.

## Motion inventory (source of truth: `src/scripts/ui.js`, `index.astro`)

| Pattern | Spec |
|---|---|
| Easing | `cubic-bezier(0.22, 1, 0.36, 1)` for every transform |
| Character reveal | Each char in an `overflow:hidden` mask rises from `translateY(110%)`, 320 ms transform, 280 ms opacity |
| Stagger | 14 ms (HUD heads), 18 ms (chrome), 22 to 25 ms (titles, labels), 30 ms (hero), 35 ms (outro); later parts start `min(chars x 12, 260)` ms after earlier ones |
| Hide | Chars roll up and out to `translateY(-110%)` |
| Paragraph reveal | One masked block, 420 ms transform, 360 ms opacity |
| Swap | Old text rolls up, new rolls in from below (`swapper`) |
| Ticks | 30 ms stagger per tick, 520 ms smoothstep growth; tall near the current item |
| Stage HUD | `NN / NN` index, name, text, progress segments (26 to 42 px, accent when on), 0.4 s ease |
| Highlight | Term glows white with an accent text-shadow and lifts 3 px, 0.35 s ease |
| Stat | Number fades up from 8 px, 450 ms |
| Magnet | Spring pull toward the cursor on the main button (k 280, damping 20, radius 220 px) |
| Hero | First name top left, last name bottom right; they drift apart and fade over the first 700 px of scroll |
| Loader | Dot grid, accent bar along the top, large percentage |

Reading pages reuse these functions directly (`splitInto`, `blockInto`, `wrapInto`, `wrapAround`, `show`, `swapper`,
`makeTicks`, `magnet`) and add only: reveal on entering the viewport (once, no replay), 60 ms stagger between list
items, an 800 ms clip reveal for images, and line drawing for diagrams (520 ms per segment, same easing). The case
study's migration pipeline pins on desktop and plays one stage per scroll step, like a map stop. Chapter ticks rise
while the page moves and sink once reading resumes, so they never sit over text for long.

Reduced motion (`prefers-reduced-motion: reduce`): reveals become short fades with no movement, no hero drift,
no autoplay or travelling pulses, scroll-pinned diagrams become plain lists, and the flight drops its scroll roll and zoom.

## Design tokens

`--bg #07090f`, `--fg #d2e4f2`, `--dim #a9b6c4`, `--accent #8fd3ff`, titles `#fff`, secondary `#bababa`,
coral `#ff6b57` (critical, open point), gold `#ffd27a` (in development, low voltage), mint `#9fe3c9`.
Small text is uppercase 11 to 14 px with `0.02em` tracking; big titles have negative tracking. Gutter `--pad` 40 px
(20 px on phones).

## Content rules (do not break)

- Never invent employers, clients, dates, titles, metrics, data volumes or implementations.
- No client or utility names, internal system names, screenshots or proprietary schema details. The user asked for
  **no attribute-level detail**: no asset group codes, no internal field names, no geodatabase metadata columns.
- Diagrams and code on the case study are illustrative and labelled so. SQL and Python must stay valid.
- AI work carries an explicit status: Implemented, Prototype, In development or Planned concept.
- Skills show depth tiers, never percentages.
- Keep it clean: one idea per screen, short paragraphs, no filler.

## Facts the copy relies on (all from existing site copy or project READMEs)

- PwC: geospatial data scientist on the first Esri Platinum team; multiple iterations of bulk utility migrations;
  enhancing Esri Utility Network systems and their deployment across EAM platforms; Python, FME and CI/CD automation;
  electric and gas (UPDM) models, asset packages and rule bases; team management and product development.
- Advanced degrees in Geography and Remote Sensing; ISRO-IIRS advanced certifications.
- Project numbers come from `src/scripts/{research,energy,himachal}.js` HUD copy and the north-india-renewables README.

## Needs the owner's verification

- Employment dates, exact job title history, and any earlier GIS roles (none shown; add to `src/data/site.js`).
- Status labels for the MCP / ArcGIS assistant (`src/data/ai.js`): set conservatively to In development and Planned.
- Skill tiers (`src/data/skills.js`): which items are professional versus project-level.
- Smallworld, PostgreSQL/PostGIS, ArcPy and Power BI are listed as professional tools based on the upgrade brief.
- GitHub link points to the public profile only (project repositories are private).
- No resume file exists; add one to `public/` and to `site.js` to show a CV action.

## Run

```bash
npm ci
npx astro dev        # or: npx astro dev --background (see AGENTS.md)
npm run build        # static output in dist/, then the CSP check
npx astro preview
npx wrangler dev     # builds, then serves dist/ as Cloudflare does (public/_headers, public/_redirects)
```

Publishing is a push to `main` (see `DEPLOY.md`).

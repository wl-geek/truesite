<p align="center"><img src="brand/truesite-wordmark.png" alt="TrueSite" width="360"></p>

**Point a phone at a QR code on site and the BIM model appears over the real site at true scale. Tap *Check as-built*: Gemini compares the photo with the design, the deviations are pinned on the model, and the issue is drafted.**

Google Cloud AI Builder Cup 2026 (JAPAC) · Theme: **Future of Work & Enterprise Productivity** · Team: Wai Lin (Leon, team lead) and Aung Nyein Chan (Lin-Chiang Lee, Michael)

**Live demo:** [truesite-1067044308557.asia-southeast1.run.app](https://truesite-1067044308557.asia-southeast1.run.app) · nothing to install: it runs in the phone's browser.

**Demo video (3:56):** [YouTube](https://youtu.be/Vt63z7iUrL8) · also [on the start page](https://truesite-1067044308557.asia-southeast1.run.app/#demo) ([MP4](web/public/media/truesite-demo.mp4)) · **Deck:** [TrueSite-deck.pdf](docs/TrueSite-deck.pdf) (also a download on the start page)

---

## Try it in a few minutes (no printer, no site)

1. Open the live demo. On the start page, tap **Try the virtual demo**, then pick a QR spot, P1 to P4 ("Step in at P1"). You stand on that spot inside a **simulated as-built site**: a realistic 3D model of the building as it was put up, with ten defects planted on purpose (`web/src/sim/asBuilt.ts`). Look around (drag, or turn your phone), then tap **Check as-built**. TrueSite takes your view as the site photo and sends Gemini three images: your view, the BIM design rendered from the same spot with numbered marks, and your view with each marked element's design outline. The result scores Gemini against what was planted in that view, so you can see what it caught and what it missed.
2. Read the findings. Each one has an evidence box on the photo, a rough offset ("about 30 cm right"), a severity set by TrueSite from the element type, and a "Why it matters" note from fixed rules, not from the model.
3. Tap **Draft issue** on a deviation. Gemini drafts it, in the crew's language if you pick one. You edit it and tap **Save issue**: it is saved with its check and finding, listed under the results, and **Copy issue** puts it on the clipboard for your issue tracker. After a check, **Write today's site report** has Gemini summarise this visit's checks, safety first.
4. Tap **Open in Checks** in the results, or **Checks** in the top bar: every check from this browser in one place, with how many findings still need a person's decision. A check opens with the photo next to the design, its findings ordered for review (most severe first, then the least sure), Gemini's confidence as a band ("Low · 0.55 — take a closer look"), **Confirm finding** or **Dismiss as false alarm** on each, and an audit trail.
5. Back on the start page, tap **Open the 3D model**. The last check's findings are pinned on it. Tap any element and **Ask Gemini** a question ("What concrete grade is this beam?"). Answers come only from that element's model data, and the fields used are shown.

*With a printer:* in Live AR, under **On your desk · 1:100**, tap **Download the desk sheet**, print it on US Letter at 100% and scan the code with your phone's camera. The building stands on the page as a 1:100 model. For life size on a car park, **Download the layout plan** sets out the four sheets P1–P4 ([filming guide](docs/demo/ipad-ar-filming.md)). Opened on a laptop, a live AR page shows a popup with a QR code of the page for your phone, and the sheet to print.


> The site's defects are planted on purpose (`web/src/sim/asBuilt.ts`), so there is something to find. The building doesn't exist yet, so every view of it is a simulated render of our own model, not a photo of a real site. That covers the virtual site and the four still photos at `/samples?photos` (`web/scripts/make-samples.mjs`, each labelled "Simulated photo"). Findings are labelled **"Visual check, not a survey."**

## Why

Field engineers make build decisions without the model in front of them, and mistakes surface as rework weeks later. In a survey of nearly 600 construction leaders, project team members lost more than 14 hours a week to hunting for project data, resolving conflicts and rework. Miscommunication and poor project data caused 48% of all rework on US jobsites ([FMI and PlanGrid, 2018](https://www.phcppros.com/articles/7960-research-identifies-factors-costing-construction-industry-177-billion-annually)). TrueSite puts the BIM model and a second pair of eyes where the work happens: scan a code, see the model, check the build.

## How it works

```mermaid
flowchart LR
  subgraph Phone["Phone browser (one web app)"]
    CAM[Camera] --> QR[zxing-wasm QR worker]
    QR --> POSE["Pose: homography, IPPE flip handling,<br/>LM refinement, One Euro smoothing"]
    SENS[Motion sensors] --> AR
    POSE --> AR["three.js overlay at true scale<br/>(fused with the motion sensors, levelled by gravity)"]
    POSE --> SNAP["Snapshot + ID buffer<br/>→ numbered marks, design render, outlines"]
  end
  SNAP -->|photo + render + outlines + visible elements| RUN
  subgraph GCP["Google Cloud"]
    RUN["Cloud Run: FastAPI<br/>limits · validation · severity"] --> GEM["Gemini 3.8 Flash<br/>on Agent Platform (global)"]
    RUN --> VER["Second look: close-up crops<br/>of thin, small and flagged marks"] -->|one call per mark| GEM
    RUN --> FS[(Cloud Firestore via the<br/>Firebase Admin SDK:<br/>runs · issues · daily cap)]
    RUN --> GCS[(Cloud Storage:<br/>photos · renders, 30-day lifecycle)]
  end
  GEM -->|JSON findings| RUN
  RUN -->|repaired findings + severity| Phone
```

1. **Anchor.** Each printed QR code carries a deep link (`/a/<project>/<anchor>`). The code's position, orientation and scale in the model are set once (`anchors.json`); the site's four sheets are set out on the ground from a layout plan.
2. **Pose.** The browser finds the code's four corners every frame and solves the camera pose:
   - planar homography, then IPPE with the previous frame as a prior against the "flip" ambiguity
   - Levenberg–Marquardt refinement
   - One Euro smoothing
   - optional 10-second self-calibration of the focal length
   - with the motion sensors on, sensor fusion (`web/src/scene/fusion.ts`): the code's orientation in the world is averaged over many views, and every frame is posed from it and the device rotation at that frame, so the model holds still instead of shaking with the QR noise.
3. **Overlay.** The model is drawn at true scale: 1:1 on the upright site sheets P1–P4, and at the sheet's own scale on a desk code (1:100 on the site's D1). It is levelled by gravity (`web/src/scene/level.ts`) and shows an alignment badge and the distance. See [AR modes](#ar-modes).
4. **As-built check.** From the snapshot pose, the browser renders an ID buffer to find the visible elements and numbers up to 25 of them, structure and guardrails first. Gemini gets the photo, a design render with the numbered marks, and the photo with a thin ring just outside each marked element's design position (`web/src/check/outlines.ts`). It judges each element at its own outline and returns JSON.
5. **Second look.** Gemini looks again at the marks a full-frame view most often gets wrong (`server/app/verify.py`), each on close-up crops of the same three images around its own mark. Alongside the first look: up to 20 thin or small marks (braces, purlins, truss members, guardrails, far elements) and up to 4 columns that fill at least 2.5% of the picture, the largest first. After it: up to 10 marks that the first look flagged or could not judge. **Two looks stand behind every flag:** a flag whose close-up failed or ran out of time is shown as "can't judge", and a flag raised by a close-up alone needs a second, wider close-up that agrees. A close-up clears a flag only when it is at least 0.85 sure the element fits its outline; on guardrails and columns a second close-up must agree before a flag is cleared, and a flag whose close-up timed out stays, at low confidence ("take a closer look"). A close-up not answered in 4 s is asked again alongside, and the check waits up to 10 s for close-ups. That is about 20 Gemini calls and about US$0.07 a check; the close-ups' tokens are added to the check's usage and cost.
6. **Server rules.** The server repairs the answer: one finding per mark, clamped boxes, low confidence becomes "can't judge", and offsets are rounded to 10 cm. **Severity comes from the element class in code** (structure, rebar and guardrails rate high), never from the model.
7. **Act.** Findings are pinned in 3D, and every check is listed on the Checks page (`/checks`) for a person to confirm or dismiss each finding. Questions are answered from the element's own properties, with the fields cited. Issues are drafted by Gemini, in the crew's language if you pick one (eight languages), and saved by a person. Gemini also drafts a site report from the checks, safety first.

**Google Cloud:**
- **Cloud Run** (`asia-southeast1`): API plus web app on one origin.
- **Gemini 3.8 Flash on Gemini Enterprise Agent Platform** (`global`): structured JSON output, low thinking, high media resolution. When it is busy (429 or 503) or a check hangs (504 or a timeout), the server tries Gemini 3.5 Flash, then 3.5 Flash-Lite, inside a 105-second budget per check.
- **Cloud Firestore, through the Firebase Admin SDK**: check runs, issues, and an atomic daily cap counter.
- **Cloud Storage**: photos and renders, with a 30-day lifecycle.
- **Cloud Build / Artifact Registry**: source deploys.
- **Secret Manager**: only for the API-key fallback.
- **Budget alerts.**

## AR modes

Scanning a code opens its live view. The demo has one mode on every phone and tablet, the camera overlay (**Start camera**). The other two stay in the code and appear only with `?xr=1` on the page URL; the printed codes don't carry it.

| Mode | Devices | What happens |
|---|---|---|
| **Camera overlay** (**Start camera**) | Every phone and tablet | The model locks on the code. With the motion sensors on, it holds still in the world and turns with the device, and it is levelled by gravity (corrections up to 8°). **Look-around:** when the code leaves the view, the sensors hold the model (turning only, not walking) for up to 90 s; point back at the code to re-align. |
| **Start AR (place by code)**, `?xr=1` only | Android Chrome (ARCore) | A WebXR session sends the camera frames to the same QR worker and pose maths. Move slowly left and right until the ring fills: estimates from many angles are fused, then the model is world-locked on the ground. Not yet tested on a device. |
| **Walk inside (AR)**, `?xr=1` only | Android, iPhone, iPad | The model at 1:1 in the device's own world tracking. Android uses a WebXR floor hit-test. iPhone and iPad open AR Quick Look with a USDZ built from the model at build time (`web/scripts/make-usdz.mjs`). Not yet tested on a device. |

While the camera runs, the view is full screen with an Exit button. **Transparency**, **Cut above** (a section height), **View distance** and **Layers** (structure, rebar, doors/windows/services, other) keep the model readable over a real place. Elements are **colour-coded by type** in the viewer, every AR mode and Quick Look: columns blue, beams cyan, truss members green, purlins yellow, bracing purple, concrete see-through grey, rebar orange-red. On the site sheets *Check as-built* is off, because nothing is built there yet; the live view points to the virtual demo instead.

**Building site (project `site`).** Set the four upright US Letter sheets P1–P4 out on a car park with `site-layout.pdf`, stand on each X, lock close to the code, step back and turn on the spot. The camera overlay levels the model with the motion sensors. The full filming checklist is in [docs/demo/ipad-ar-filming.md](docs/demo/ipad-ar-filming.md). Walk inside (Quick Look / WebXR) and Android Start AR are hidden for the demo; add `?xr=1` to the page URL to bring them back.

**Device status (30 Nov):** Live AR has been field-tested against the deployed service on an iPhone (17 Oct: the building at life size on a field, and at 1:100 on the desk sheet D1) and on a 13-inch iPad Air (29 and 30 Nov: the four site sheets outdoors by day and after dark, portrait and landscape, in Safari and Chrome). Scanning with the camera app, calibration, the lock, looking around and up on the motion sensors, tapping elements for their details and Ask Gemini all worked. What the iPad runs taught us is fixed in the code: spare printed codes in view could tip the model (now ignored), Chrome kept the page 1024 px wide after a turn to landscape (#68), and the page under the camera view could scroll (#69). Wind moving a loose sheet still moves the model: tape every sheet flat. On Android over the LAN (15 Oct) we tested the desk overlay, the QR scan and a live *Check as-built*. Live Gemini checks run in the virtual demo on the deployed service; on the site sheets the check is off by design. Not yet tested on a device: the two `?xr=1` modes.

## Projects and sheets

| Project | Model | Sheets |
|---|---|---|
| `site` (the start page) | A two-storey building under construction, 18 × 12 m on 6 m bays: RC ground storey (columns with visible cages, beams, slab cast over two bays, rebar mat in the third, edge protection), steel upper storey to 8.5 m eaves, trusses to about 10.5 m, purlins, bracing; 191 elements, nothing below the ground. Generated by `bim/truesite_bim/site.py` | **P1–P4** upright viewpoints (16 cm codes, centre 1.4 m above the ground, stand 1.5 m in front), **D1** desk sheet (62 mm code, 1:100), plus `site-layout.pdf` for setting out; all US Letter |

`site` is the only project: the start page offers its layout plan, P1–P4 and D1 to download, and the virtual demo. Every sheet is rendered for the deployed URL (see [Deploy](#deploy)).

## Who pays and how it scales

- **Who pays:** the main contractor, paid per site; the site's QA lead and engineers use it. The price is set with the pilot.
- **Cost to serve:** about US$0.07 of Gemini per check (3.8 Flash at 2026 prices; Google's list price doubles on 1 Jan 2027). Cloud Run, Firestore and Cloud Storage add little at site scale.
- **Pilot:** one or two Singapore contractors for 8 weeks, under US$800 of Google Cloud, measuring accuracy on real site photos (not measured yet).
- **Today:** one demo site, its model built into the container, a random session id per browser, and per-instance limits per IP. **Next:** sign-in and per-site teams (Firebase Auth, Firestore), IFC upload to Cloud Storage running the same converter (`bim/`) as a Cloud Run job, BCF export to the team's BIM tool, and a Gemini quota sized per customer.
- **Scale limits to plan for:** Gemini quota is the ceiling (each check makes about 20 Gemini calls); Cloud Run adds instances on demand, and Firestore and Storage need no sizing.

## Safety, honesty and cost

- **Visual check, not a survey.**
  - Offsets are given in tens of centimetres, never millimetres.
  - Unsure judgements are shown as "Can't judge from this photo".
  - Everything Gemini writes is a draft for a person.
- **The photo is untrusted input.** Gemini has no tools and no write access. Its output is schema-checked, element references must match the request, and severity is computed by code. Text visible in the photo is treated as scenery.
- **No accounts.** Each browser gets a random session id; checks, photos and issues are visible only to that session.
- **Audit trail.** Each stored check keeps the SHA-256 of the three images Gemini was sent, the server's receive time, the app version, the model, tokens, cost and time; a person's decision on each finding is stored with the server's time. Confidence bands (High from 0.85, Medium from 0.6) are set in one place, `web/src/check/confidence.ts`.
- **Limits** on the deployed service:
  - 60 checks per IP per hour on each Cloud Run instance (judges share office IPs) and 600 a day across all users, raised for the judging window at deploy time (`infra/gcloud.sh`; the defaults are 30 and 300)
  - questions, issue drafts and site reports share a daily budget of 300
  - 4 MB and 4 megapixels per uploaded image
  - at most 2 Cloud Run instances
- **Cost and time:** a check as deployed (two looks behind every flag, close-ups for columns) costs about US$0.07 of Gemini and took about 18 s on the server over 40 live checks on 29 Nov, and about 21 s on 30 Nov with the guardrail-and-column guard (the photo upload adds to that on mobile data; the app tells users 20 to 30 s). Cost is estimated from the token usage the service logs; a close-up asked a second time is billed twice, and only the answer used is counted, so the true cost is a little higher. Without the close-up second look it cost about US$0.013 and took 13.7 s (22 Nov).

## Accuracy

| What | Result |
|---|---|
| Pose, **simulation** (1280×720, 0.5 px corner noise, a 25 cm code at 0.5–3 m) | median 3.6 mm translation, 0.66° rotation |
| Self-calibration, **simulation** (30 tilted views) | focal length within 1% |
| Steadiness on a stand, **ray-traced test videos** (`web/e2e/tests/live-ar-stability.e2e.ts`) | 0.02–0.2 px a frame with the motion sensors across runs (0.02–0.1 px in the 30 Nov run), 0.04–0.55 px without them, down from 1–44 px before the steadiness fixes of 17 Oct |
| As-built check, **simulated**, measured on 29 Nov (two looks behind every flag, close-ups for columns): 40 live checks with Gemini 3.8 Flash, 5 sweeps of the four spots on a clean and a cluttered site | found 137 of 140 per view (135 before); **11 false alarms in 990 element comparisons** (17 before); about 18 s and US$0.07 a check (run of 29 Nov, 2.5% column threshold spot-checked on 7 more checks; the guardrail-and-column guard of 30 Nov came after this run; per-check results in [eval/runs](eval/runs/README.md)) |
| Virtual demo check at P2 on the deployed service (the run in the demo video) | first look: 2 of the 3 planted defects in view found, 2 false alarms; after the second look: 2 of 3 found, no false alarms |
| Overlay error on a real phone or tablet at 1, 2, 3 m | **Not measured on a device yet** (`eval/overlay.csv` has no rows) |
| Earlier settings, superseded. As-built check, **simulated**: the virtual demo's simulated as-built at P1–P4 with live Gemini 3.8 Flash on the deployed service, 16 planted defects in view across the four spots, 5 rounds of 4 checks | **With the close-up second look (25 Nov):** 12.2 of 16 found on average (11–13), 1.8 false alarms a round (1–3), 24.5 s a check. **Without it (22 Nov):** 9.2 found, 4.6 false alarms a round, 13.7 s a check. It finds elements not built, a column 60 cm off sideways and the missing edge protection every time; it still misses a 60 cm shift straight towards or away from the camera, and calls a far, partly hidden column "can't judge". |

Simulation numbers are not field accuracy, and no real site photos have been scored yet: the four ready-made photos are simulated too and not yet labelled (`eval/labels.json` is empty). We publish what we measure ([how, and the full check table](eval/README.md)).

## Run it locally

Requirements: Node 20.19+, Python 3.13 with [uv](https://docs.astral.sh/uv/), Docker (optional).

```bash
(cd web && npm ci)   # once: the web app's packages (make dev-web and make test need them)
make dev-server      # terminal 1: API on :8000 with an offline Gemini stand-in and an in-memory store
make dev-web         # terminal 2: web app on :5173 (proxies /api); phones: cd web && npm run dev:https
make test            # BIM, server and web tests, plus the TypeScript build
make sheets BASE_URL=https://<laptop-ip>:5173   # printable sheets for phone tests on the LAN
```

Rebuild the site model from `bim/truesite_bim/site.py` with `make models`.

## Testing

| Suite | Command | Result (30 Nov) |
|---|---|---|
| BIM pipeline (pytest) | `cd bim && uv run pytest -q` | 88 passed |
| Server (pytest, Gemini mocked) | `cd server && uv run pytest -q` | 674 passed, 11 skipped (they need the Firestore emulator) |
| Web (vitest) and types | `cd web && npx vitest run && npx tsc -b` | 697 passed; `tsc -b` clean |
| End to end (Playwright) | in `web/e2e`, below | 228 passed, 8 skipped (desktop, iPad, iPhone, limits, live AR) |

`make test` runs the first three. No suite calls live Gemini.

**End to end.** The Playwright suite in `web/e2e/` has its own `package.json`, so it isn't part of `make test` or the image. It drives the built app on the real FastAPI server with the offline Gemini stand-in and an in-memory store, in Chromium as a laptop, an iPad Pro 11 and an iPhone 15. It covers the start page, the laptop popup, the virtual demo (the three images in the upload, every planted defect marked, a draft and a report in Thai), the ready-made views, the 3D viewer, the Checks page (review decisions, session scoping, model text shown as plain text, long notes kept on screen), real 429s from a server with tight limits, axe-core WCAG 2.2 A/AA checks, tap targets and CSP reports. A `live-ar` project plays ray-traced camera videos with exact ground truth into the live view: in the 18 Oct run the overlay sat 6–9 px from the truth at P1–P4 and 2 px at D1, on a 1194 × 772 px view (the test allows 10 px, about half a degree). Each of the 13 bugs the suite found has a test that asserts the fixed behaviour (`web/e2e/support/bugs.ts`): 12 are fixed, and one, Tab leaving the usage-limit popup, is still a `test.fixme`. It is Chromium, not Safari: Quick Look and the iOS motion prompt still need a device.

```bash
(cd bim && uv run python -m truesite_bim.site --sheets-only --base-url https://127.0.0.1:8813 --sheets-dir ../web/public/sheets)
(cd web && npm ci && npm run build)
cd web/e2e && npm ci && npx playwright install chromium
npx playwright test        # starts the servers itself; the 8 skipped are handheld-only tests and 1 known-bug fixme
```

The live AR videos (about 1.7 GB, git-ignored) are made once with `web/e2e/scripts/live-ar-videos.py`; without them that project is left out. [web/e2e/README.md](web/e2e/README.md) has the details.

**Mutation, property and fuzz testing (17 Oct):**
- **StrykerJS** on the web app's logic, with 117 new tests: four key modules (Why it matters, the scorecard, the live-view helpers and pose quality) went from a mutation score of 83.8% to 97.5%. The survivors left look equivalent.
- **cosmic-ray** on `server/app/validate.py` and `server/app/severity.py`: no real mutant survives (30 did in `validate.py` before); the ones left are equivalent.
- **Hypothesis:** 34 properties on check repair, severity, the limits, uploads and the report schemas.
- **Schemathesis:** 4,162 generated API cases, with no 5xx and no response-schema violations.
- **bandit, pip-audit and npm audit:** no known vulnerabilities in the server's pinned packages (Pillow 13.0.0 and the rest, re-checked 2 Dec) or the web app's runtime packages; bandit notes one low-severity `assert`. npm audit in `web/` lists 10 high advisories, all under puppeteer-core and its browser-download helpers: a dev-only tool for `web/scripts/make-samples.mjs`, not in the image, fixed only in a major version that Dependabot will propose.

The bugs these runs found are listed in the [17 Oct audit](docs/audit-2026-10-17.md): 41 findings, none high.

## Deploy

On Google Cloud, in this order (see `infra/gcloud.sh`). Set `PROJECT_ID` to your project first (the script's default, `truesite-hack-2026`, is ours), plus `BILLING_ACCOUNT` if `make setup` should create the project and the budget alert: `PROJECT_ID=my-project make setup`.

1. `make setup`, once: APIs, a least-privilege service account, Firestore, the upload bucket, and the budget alert. It is safe to run again.
2. `make deploy`: renders every QR sheet for the service URL, refuses to deploy unless each sheet links to it, then builds the container on Cloud Build and deploys it to Cloud Run. `GEMINI_BACKEND=apikey make deploy` uses an AI Studio key from Secret Manager instead of Agent Platform.
3. `make verify`: fails unless `/api/health` reports `"gemini_mode": "live"` and `"store_backend": "gcp"`, the sheets are served as PDFs that link to the URL, the site layout plan, `site.usdz` and the sample photos are served, and one Ask round trip works.

## Security

- **No keys.** The Cloud Run service reaches Gemini, Firestore and Cloud Storage as its own least-privilege service account (Application Default Credentials). There is no API key in the code, the image or the environment; the optional AI Studio key route keeps its key in Secret Manager.
- **Settings come from the environment**, each one documented in [.env.example](.env.example).
- **Checked on every pull request:** the tests and a gitleaks secret scan ([CI](.github/workflows/ci.yml)), and Dependabot proposes updates weekly. The whole history was scanned on 25 Nov 2026: no secrets.
- **Data:** photos and checks are stored in Singapore (`asia-southeast1`) and deleted after 30 days.

[SECURITY.md](SECURITY.md) has the details, and how to report a vulnerability privately.

## Repository

| Path | What |
|---|---|
| `web/` | Vite + React + three.js app: pose maths (`src/pose`), QR worker, AR modes and sensor fusion (`src/scene`), check pipeline (`src/check`), virtual demo (`src/sim`), UI; the Playwright suite in `e2e/` |
| `server/` | FastAPI on Cloud Run: Gemini client, validation, severity, limits, Firestore (through the Firebase Admin SDK) and Cloud Storage store |
| `bim/` | Offline pipeline: IFC → glb with element GUIDs, `elements.json`, the site building (`bim/truesite_bim/site.py`) and its layout plan, printable QR sheets (ifcopenshell) |
| `eval/` | Overlay-accuracy and check-quality measurements, and the script that turns them into tables |
| `infra/` | `gcloud.sh`: setup, deploy and verify on Google Cloud |
| `SECURITY.md` | [How credentials, data and abuse are handled](SECURITY.md), and how to report a vulnerability |
| `DEVELOPMENT.md` | [How we work](DEVELOPMENT.md): conventions, commands, where things live, gotchas |
| `docs/` | [Brief](docs/BRIEF.md), [design spec](docs/specs/2026-10-11-truesite-design.md), [interface contract](docs/plans/2026-10-11-truesite-contract.md), [research notes](docs/research/research-notes.md), [audits](docs/audit-2026-10-17.md) |

## Freshness

Built from scratch during the hackathon. The repository was started on 11 Oct 2026, and every commit is dated. It contains no code, assets, prompts or data from earlier projects. The demo model, the photos and the brand were all made during the event. The start page's hero image (`web/public/hero-site.jpg` and `.webp`, 1200 × 1000) is a render of our own `site` model, added on 16 Oct 2026. The sample photos are renders of the same model, reproducible with `web/scripts/make-samples.mjs`.

## License

Copyright © 2026 Wai Lin (Leon) and Aung Nyein Chan (Lin-Chiang Lee, Michael). All rights reserved. The source is public for the Google Cloud AI Builder Cup 2026 judging.

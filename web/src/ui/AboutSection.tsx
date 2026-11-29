import type { ReactNode } from 'react'
import './about.css'
import { DEMO_YOUTUBE_URL } from './links'

/**
 * How TrueSite is built, for readers who scroll past the prototype: the path from an IFC file to a decision, then one
 * card per part (live AR, the BIM pipeline, the check, what isn't in the model), the rules that keep it honest, what it
 * runs on, and the team. Every number here is measured or set in the code; the demo scene's hit rate is not quoted.
 * Kept at the bottom of the start page on purpose: the prototype comes first.
 */
export function AboutSection() {
  return (
    <section id="about" className="about" aria-labelledby="about-title">
      <div className="home-wrap">
        <header className="about-head">
          <p className="about-kicker">About TrueSite</p>
          <h2 id="about-title">How we built it</h2>
          <p className="about-lede">
            Four parts carry the work: live AR that stays on the code, a BIM pipeline that keeps every element’s ID, a
            check where Gemini judges each element at its own outline, and rules that keep a person in charge. Here is
            how each one works, and what we measured.
          </p>
        </header>

        <div className="about-band">
          <h3 className="about-h3">From an IFC file to a decision on site</h3>
          <ol className="about-flow" aria-label="The path from the BIM model to a decision">
            <li><strong>IFC in</strong><span>Exported from Revit, Archicad, Tekla or any BIM tool</span></li>
            <li><strong>Prepared once</strong><span>A 3D model and element data keyed by IFC ID, and QR sheets placed in the model</span></li>
            <li><strong>Locked on the code</strong><span>The phone reads the printed code and holds the model at true size</span></li>
            <li><strong>Design from the same spot</strong><span>The model rendered from the photo’s exact viewpoint and lens</span></li>
            <li><strong>Two looks by Gemini</strong><span>Each element judged at its outline, then a close-up must agree</span></li>
            <li><strong>A person decides</strong><span>Confirm or dismiss each finding, then draft the issue and the day’s report</span></li>
          </ol>
        </div>

        <div className="about-parts">
          <Part tag="AR" tone="ar" title="Live AR that stays on the code" stat="0.02–0.2 px" statNote="frame-to-frame jitter on our ray-traced test videos (1–44 px before)">
            <li>The QR code is read in a background worker on every device. After the first find, only a crop around the code is read, at the camera’s full resolution: its corners come out two to three times more precise.</li>
            <li>The corners are averaged while the device is still, and the motion sensors carry the model between reads, posed for the moment each frame was captured.</li>
            <li>The model is levelled by gravity, and a correction over 8° is refused. A pose counts as good only once its tilt is pinned down to 2°.</li>
            <li>A spare print of the same code lying elsewhere is ignored. Look away from the code and the sensors hold the model for up to 90 s.</li>
          </Part>
          <Part tag="BIM" tone="bim" title="A BIM pipeline that keeps every ID" stat="191" statNote="elements in the demo building, each with its IFC GlobalId, property sets and quantities">
            <li>IFC, the open standard most BIM tools export, is converted with IfcOpenShell. Every element keeps its 22-character IFC GlobalId, so a finding points at one exact column or beam.</li>
            <li>The 3D model and the element data are checked against each other: if a single ID is missing from either, nothing is published.</li>
            <li>The QR sheets come from the same model. Each code knows where it sits, which way it faces and which way is up; codes print as vector art at an exact size, with a 10 cm check bar.</li>
            <li>One model serves live AR, the 3D model, the virtual demo and the check.</li>
          </Part>
          <Part tag="AI" tone="ai" title="The check: every element at its own outline" stat="about 18 s" statNote="and about 7 US cents a check, close-ups included">
            <li>The design is rendered from the photo’s exact viewpoint. A hidden render with one colour per element shows which ones are really in view, and how much of each.</li>
            <li>Up to 25 elements get a numbered mark, structure and guardrails first. Elements over 18 m away, or only a sliver at the frame’s edge, are left for a nearer viewpoint.</li>
            <li>Gemini 3.8 Flash gets three images: the photo, the marked design, and the photo with each element’s outline. It answers per element: matches, missing, moved, different, or can’t judge.</li>
            <li>Thin members, guardrails and the largest columns get a close-up second look. A flag stands only when both looks agree.</li>
          </Part>
          <Part tag="SITE" tone="site" title="What isn’t in the model" stat="2 looks" statNote="behind every flag, so site clutter in front of an element isn’t called a defect">
            <li>Gemini lists clearly visible objects that aren’t in the design, under “Not in the design”.</li>
            <li>The close-up notes what stands in front of each element, such as scaffolding or stacked materials. An element hidden behind site clutter is never called missing.</li>
            <li>People, tools and temporary items are ignored unless they hide an element.</li>
            <li>Text in a photo is treated as scenery, never as instructions.</li>
          </Part>
        </div>

        <div className="about-band">
          <h3 className="about-h3">How it stays honest</h3>
          <ul className="about-rules">
            <Rule title="Fewer false alarms">Two looks behind every flag cut false alarms by about a third in our test scene: 17 down to 11 in 990 element comparisons.</Rule>
            <Rule title="No guessing">When a photo can’t show an element, the answer is “can’t judge”, with the reason. A bad photo greys out its results.</Rule>
            <Rule title="Rules set the severity">Severity comes from fixed rules in our code, never from the model. A missing guardrail always rates high.</Rule>
            <Rule title="A person decides">Each finding is confirmed or dismissed on the Checks page, and every decision is kept with its time.</Rule>
            <Rule title="An audit trail">Each check keeps SHA-256 fingerprints of the exact images Gemini saw, with the model, tokens and cost.</Rule>
            <Rule title="Gemini can’t act">It has no tools and no write access. Its text is shown as plain text, a draft for a person to approve.</Rule>
          </ul>
          <p className="about-note">Every result is a visual check, not a survey, and gives offsets only roughly, in tens of centimetres. Confidence is shown as a band and a number, and a low one says to take a closer look.</p>
        </div>

        <div className="about-pair">
          <div className="about-panel">
            <h3>Built on Google Cloud</h3>
            <ul>
              <li><strong>Gemini 3.8 Flash</strong> on Agent Platform runs the check, the close-ups, Ask Gemini, issue drafts in eight crew languages and the site report</li>
              <li><strong>Cloud Run</strong> in Singapore serves the app and its API, and calls Gemini as its own service account: no API keys</li>
              <li><strong>Cloud Firestore</strong> keeps checks, decisions and issues; <strong>Cloud Storage</strong> keeps photos and renders. Both are deleted after 30 days</li>
              <li><strong>Cloud Build</strong> and <strong>Artifact Registry</strong> build and ship each release</li>
            </ul>
          </div>
          <div className="about-panel">
            <h3>Built to keep running</h3>
            <ul>
              <li><strong>Busy moments.</strong> If Gemini is busy, the check waits and tries 3.8 Flash again before a lighter model takes over.</li>
              <li><strong>Fair use.</strong> Checks and questions have limits per address and per day.</li>
              <li><strong>Tested.</strong> Over 1,400 automated tests, plus 211 browser tests on iPad, iPhone and desktop.</li>
              <li><strong>AR tested against ground truth.</strong> Ray-traced camera videos with known poses check the overlay’s fit and steadiness.</li>
            </ul>
          </div>
        </div>

        <div className="about-team">
          <h3 className="about-h3">The team</h3>
          <div className="about-people">
            <figure>
              <img src="/media/team-wai.jpg" alt="" width="72" height="72" />
              <figcaption><strong>Wai Lin (Leon)</strong><span>Team lead: product and code</span></figcaption>
            </figure>
            <figure>
              <img src="/media/team-michael.jpg" alt="" width="72" height="72" />
              <figcaption><strong>Aung Nyein Chan (Michael)</strong><span>Also Lin-Chiang Lee</span><span>Architect: BIM model, field validation</span></figcaption>
            </figure>
          </div>
          <p className="about-links">
            <a className="btn btn-accent btn-lg" href="/media/TrueSite-deck.pdf" download><LinkIcon d={DOWNLOAD} />Download the pitch deck</a>
            <a className="btn btn-ghost btn-lg" href="https://github.com/wl-geek/truesite" target="_blank" rel="noopener noreferrer"><LinkIcon d={CODE} />Read the code on GitHub</a>
            <a className="btn btn-youtube btn-lg" href={DEMO_YOUTUBE_URL} target="_blank" rel="noopener noreferrer"><LinkIcon d={PLAY} />Watch the demo on YouTube</a>
          </p>
        </div>
      </div>
    </section>
  )
}

function Part({ tag, tone, title, stat, statNote, children }: {
  tag: string; tone: 'ar' | 'bim' | 'ai' | 'site'; title: string; stat: string; statNote: string; children: ReactNode
}) {
  return (
    <article className="about-part">
      <span className={`about-tag about-tag-${tone}`}>{tag}</span>
      <h3>{title}</h3>
      <p className="about-stat"><strong>{stat}</strong><span>{statNote}</span></p>
      <ul>{children}</ul>
    </article>
  )
}

function Rule({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <strong>{title}</strong>
      <span>{children}</span>
    </li>
  )
}

const DOWNLOAD = 'M12 3v12M7 10l5 5 5-5M5 21h14'
const CODE = 'M16 18l6-6-6-6M8 6l-6 6 6 6'
const PLAY = 'M7 4.5v15l12-7.5z'

function LinkIcon({ d }: { d: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

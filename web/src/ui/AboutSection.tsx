import type { ReactNode } from 'react'
import './about.css'
import { DEMO_YOUTUBE_URL } from './links'

/**
 * How TrueSite is built, for readers who scroll past the prototype: the path from an IFC file to a decision, then one
 * card per part (live AR, IFC, the check, how it is measured), the rules that keep it honest, what it runs on, and the
 * team. Short on purpose (Wai, 30 Nov: the product comes first). Every number is measured or set in the code; the
 * demo scene's hit rate is not quoted.
 * Kept at the bottom of the start page on purpose: the prototype comes first.
 */
export function AboutSection() {
  return (
    <section id="about" className="about" aria-labelledby="about-title">
      <div className="home-wrap">
        <header className="about-head">
          <p className="about-kicker">About TrueSite</p>
          <h2 id="about-title">How we built it</h2>
          <p className="about-lede">One BIM model, one photo, two looks by Gemini, and a person who decides. Here is how each part works, and what we measured.</p>
        </header>

        <div className="about-band">
          <h3 className="about-h3">From an IFC file to a decision on site</h3>
          <ol className="about-flow" aria-label="The path from the BIM model to a decision">
            <li><strong>IFC in</strong><span>An IFC export from Revit, Archicad, Tekla or any BIM tool (run so far on our own model)</span></li>
            <li><strong>Prepared once</strong><span>3D model, element data and QR sheets</span></li>
            <li><strong>Locked on the code</strong><span>The model at true size, on site</span></li>
            <li><strong>Design from the same spot</strong><span>Rendered from the photo’s viewpoint</span></li>
            <li><strong>Two looks by Gemini</strong><span>Each element at its own outline</span></li>
            <li><strong>A person decides</strong><span>Confirm or dismiss, then draft the issue</span></li>
          </ol>
        </div>

        <div className="about-parts">
          <Part tag="AR" tone="ar" title="Live AR that stays on the code" stat="under 1 px" statNote="jitter from frame to frame, on a stand (1–44 px before)">
            <li>The code is read at full resolution, around where it last was.</li>
            <li>Motion sensors carry the model between reads; gravity keeps it level.</li>
            <li>Measured on ray-traced test videos with known camera positions.</li>
          </Part>
          <Part tag="BIM" tone="bim" title="IFC, the open BIM standard" stat="191" statNote="elements in the demo building, each with its IFC GlobalId">
            <li>Why IFC: every BIM tool exports it, so no one is locked in.</li>
            <li>IfcOpenShell keeps every ID, property and quantity.</li>
            <li>One model for live AR, the 3D model and the check.</li>
          </Part>
          <Part tag="AI" tone="ai" title="The check, element by element" stat="≈18 s · ≈7¢" statNote="per check on the server, Gemini 3.8 Flash, close-ups included">
            <li>Gemini sees the photo, the marked design and each element’s outline.</li>
            <li>Up to 25 elements, each judged at its own outline.</li>
            <li>A close-up second look must agree before a flag stands.</li>
          </Part>
          <Part tag="TEST" tone="site" title="Measured before it ships" stat="600+" statNote="live checks logged while tuning, on a test site with planted defects">
            <li>Clean and cluttered, from every spot and from turned views.</li>
            <li>Each change is measured against the one before.</li>
            <li>Too far or cut off: left for a nearer spot. Hidden: “can’t judge”.</li>
          </Part>
        </div>

        <div className="about-band">
          <h3 className="about-h3">How it stays honest</h3>
          <ul className="about-rules">
            <Rule title="Fewer false alarms">Two looks cut them by a third on our test site.</Rule>
            <Rule title="No guessing">An element it can’t see is “can’t judge”, with the reason.</Rule>
            <Rule title="Rules set the severity">From our code, not the model. A missing guardrail is always high.</Rule>
            <Rule title="A person decides">Every finding is confirmed or dismissed, with the time kept.</Rule>
            <Rule title="An audit trail">SHA-256 fingerprints of the images Gemini saw, with model and cost.</Rule>
            <Rule title="Gemini can’t act">No tools, no write access: its text is a draft for a person.</Rule>
          </ul>
          <p className="about-note">A visual check, not a survey: offsets are rough, in tens of centimetres, and a low confidence says to take a closer look.</p>
        </div>

        <div className="about-pair">
          <div className="about-panel">
            <h3>Built on Google Cloud</h3>
            <ul>
              <li><strong>Gemini 3.8 Flash</strong> on Agent Platform: the check, the close-ups, Ask Gemini, issue drafts in eight languages and the site report</li>
              <li><strong>Cloud Run</strong> in Singapore: the app and its API, calling Gemini as its service account, with no API keys</li>
              <li><strong>Firestore</strong> for checks and decisions, <strong>Cloud Storage</strong> for photos: both deleted after 30 days</li>
              <li><strong>Cloud Build</strong> and <strong>Artifact Registry</strong> build and ship each release</li>
            </ul>
          </div>
          <div className="about-panel">
            <h3>Built to keep running</h3>
            <ul>
              <li><strong>Gemini busy?</strong> The check retries, then a lighter model takes over.</li>
              <li><strong>A close-up times out?</strong> A guardrail or column flag stays, marked for a closer look.</li>
              <li><strong>Fair use.</strong> Limits per address and per day.</li>
              <li><strong>Tested.</strong> Over 1,400 automated tests and 228 browser tests on iPad, iPhone and desktop.</li>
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

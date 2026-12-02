import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { virtualDemoPathFor } from '../router'
import { AboutSection } from './AboutSection'
import { Link } from './Link'
import { DEMO_YOUTUBE_URL } from './links'
import { KIND_COLOURS } from '../scene/palette'
import { isNavId, type NavId } from './navSections'
import { CODE_HEIGHT_M, compass, SITE_VIEWPOINTS, STAND_OFF_M } from './siteViewpoints'
import { goToSection } from './TopBar'
import { ViewpointPlan } from './ViewpointPlan'
import { watchVideoStart } from './videoStart'
import './home.css'

type SectionId = NavId | 'demo'

/** In-page link: scroll to the section instead of leaving the page (new-tab clicks still work). */
function jumpTo(id: SectionId) {
  return (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    goToSection(id)
  }
}

/**
 * The demo video, encoded the way iPads and iPhones expect: H.264 High 4.1, tagged BT.709 throughout. An iPad never
 * started the first web copy (Remotion's export: level 5.0, sRGB transfer, no colour box; 2 Dec). `?v=2` is a new
 * address for the new file, so a browser can't reuse anything it kept from the old one.
 */
const DEMO_VIDEO_SRC = '/media/truesite-demo.mp4?v=2'

/** The demo video; if a device never starts it, a line under it offers the same cut on YouTube (videoStart.ts). */
function DemoVideo() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const sourceRef = useRef<HTMLSourceElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    return watchVideoStart(video, sourceRef.current, setStuck)
  }, [])
  return (
    <>
      <video ref={videoRef} className="home-video" controls playsInline preload="none" poster="/media/truesite-demo-poster.jpg" width={1920} height={1080}>
        <source ref={sourceRef} src={DEMO_VIDEO_SRC} type="video/mp4" />
        <track kind="captions" src="/media/truesite-demo.vtt" srcLang="en" label="English" />
      </video>
      <div role="status">
        {stuck && (
          <p className="home-video-help">
            The video hasn't started on this device.{' '}
            <a href={DEMO_YOUTUBE_URL} target="_blank" rel="noopener noreferrer">Watch the same 3:56 cut on YouTube</a>.
          </p>
        )}
      </div>
    </>
  )
}

/**
 * Start page, one page: hero, the demo video, then one section per nav item, in the nav's order (navSections.ts):
 * How it works, Live AR on the real site (the product), the 3D model with the other ways in without a site, the
 * virtual demo, Checks, About. The nav's marker follows the reader through them; the tools open from buttons inside.
 */
export function HomePage() {
  useEffect(() => { // /#about and friends: land on that section
    const id = window.location.hash.slice(1)
    if (isNavId(id) || id === 'demo') goToSection(id)
  }, [])
  return (
    <main className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-wrap home-hero-grid">
          <div className="home-hero-copy">
            <p className="home-eyebrow">AR × BIM × AI for construction</p>
            <h1 id="home-title"><span>See the design where you build.</span>{' '}<span>Check the build against it.</span></h1>
            <p className="home-lede">
              Scan a QR code and the BIM model appears on site at true scale, through the camera of a phone or tablet. Tap{' '}
              <strong>Check as-built</strong> and Gemini compares what is built with the design, pins the differences and
              drafts the issue.
            </p>
            <div className="home-ctas">
              <a href="/#live" className="btn btn-accent btn-lg" onClick={jumpTo('live')}>Start live AR</a>
              <div className="home-cta-stack">
                <a href="/#virtual" className="btn btn-ghost btn-lg" onClick={jumpTo('virtual')}>Try the virtual demo</a>
                <span className="home-cta-note">The quickest way to try it&nbsp;· <span className="nowrap">no printing, no site visit</span></span>
              </div>
            </div>
            <a href="/#demo" className="home-watch" onClick={jumpTo('demo')}><Icon name="play" />Watch the demo video (3:56)</a>
            <ul className="home-proof" aria-label="Highlights">
              <li><Icon name="check" />No app to install</li>
              <li><Icon name="check" />Made for phones and tablets</li>
              <li><Icon name="check" />Gemini on Google Cloud</li>
            </ul>
          </div>
          <HeroVisual />
        </div>
      </section>

      <div className="home-theme">
        <p className="home-wrap"><span className="home-theme-tag">Future of Work</span>
          Future of Work on site: the design on every crew's phone or tablet, and a Gemini check before the pour.</p>
      </div>

      <section id="demo" className="home-section home-wrap" aria-labelledby="demo-title">
        <div className="home-section-head">
          <div>
            <p className="home-kicker">Demo video · 3:56</p>
            <h2 id="demo-title">TrueSite, end to end</h2>
            <p className="home-sub">
              Live AR filmed in a park on an iPhone (17 October) and outdoors at night on an iPad Air 13-inch (30 November), then live Gemini checks in the virtual demo.
            </p>
          </div>
        </div>
        <DemoVideo />
        <div className="home-deck">
          <a className="btn" href="/media/TrueSite-deck.pdf" download><Icon name="download" />Download the pitch deck</a>
          <span>PDF · 18 slides: the problem, the product, the architecture and the business case</span>
          <a className="btn btn-youtube" href={DEMO_YOUTUBE_URL} target="_blank" rel="noopener noreferrer"><Icon name="play" />Watch the demo on YouTube</a>
          <span>The same 3:56 video, public on YouTube</span>
        </div>
      </section>

      <section id="how" className="home-section home-wrap" aria-labelledby="how-title">
        <p className="home-kicker">Four steps on site</p>
        <h2 id="how-title">How it works</h2>
        <ol className="home-steps">
          <Step n={1} tag="AR" icon="qr" title="Scan the code">
            Each code is fixed at a surveyed spot, and TrueSite knows where it sits in the model, so the camera view
            lines up with the design.
          </Step>
          <Step n={2} tag="BIM" icon="cube" title="See the design at true scale">
            The BIM model stands where it will be built, every element coloured by type and carrying its own data. Turn on
            the spot to look around and up.
          </Step>
          <Step n={3} tag="AI" icon="scan" title="Check as-built with Gemini">
            Gemini compares your photo with the design, pins what is off and drafts the issue, in the crew's language
            if needed. At the end of the day it writes the site report.
          </Step>
          <Step n={4} tag="You" icon="check" title="Review and confirm">
            Every check lands in <Link to="/checks">Checks</Link>. A person confirms or dismisses each finding, with its
            confidence and an audit trail. Checked from two spots? TrueSite compares the viewpoints: when they agree, the
            finding is surer.
          </Step>
        </ol>
        <p className="home-fineprint">Visual check, not a survey: offsets are rough, in tens of centimetres.</p>
      </section>

      <section id="live" className="home-section home-band" aria-labelledby="live-title">
        <div className="home-wrap">
          <div className="home-section-head">
            <div>
              <p className="home-kicker">Live AR</p>
              <h2 id="live-title">See the BIM model live, through your camera</h2>
              <p className="home-sub">
                Scan a TrueSite code and the model appears where it belongs: around you at 1:1 on site, or on a desk sheet as
                a 1:100 scale model.
              </p>
            </div>
          </div>
          <p className="home-device"><Icon name="phone" />
            <span><strong>Made for phones and tablets.</strong> Any recent phone or tablet works, in the browser.</span>
          </p>

          <div className="live-onsite">
            <div className="live-onsite-top">
              <div className="live-onsite-copy">
                <span className="home-card-tag">Main feature · field-tested on iPad and iPhone</span>
                <h3 className="live-onsite-title">Life size 1:1 on site</h3>
                <p className="live-onsite-lead">
                  Stand at a code on site and the design stands around you at full size, lined up with where it will be
                  built. Turn on the spot to look around and up, and tap any element for its data.
                </p>
                <p className="home-sub">
                  Our demo building is a two-storey frame under construction: concrete columns with their rebar showing, a
                  cast slab with an open bay, a steel upper storey and roof trusses. Set the four Letter sheets out on a car
                  park, stand at one and open its live view.
                </p>
                <ul className="home-specs" aria-label="Model size">
                  <li><strong>18 × 12 m</strong>footprint</li>
                  <li><strong>3.9 m</strong>clear inside</li>
                  <li><strong>10.5 m</strong>to the ridge</li>
                </ul>
              </div>
              <figure className="live-onsite-shots">
                <img src="/media/field-life-size.jpg" width={400} height={868} loading="lazy"
                  alt="Live AR on a field at life size: the design's concrete columns and slab stand around a person." />
                <img src="/media/field-tap-column.jpg" width={400} height={868} loading="lazy"
                  alt="A tapped column on site shows its data: RC column B1, 450 × 450 mm, concrete C30/37." />
                <figcaption>Our iPhone field test, 17 Oct 2026</figcaption>
              </figure>
            </div>

            <ul className="vp-grid">
              {SITE_VIEWPOINTS.map((v) => (
                <li key={v.id}>
                  <Link to={`/a/site/${v.id}`} className="vp-card">
                    <ViewpointPlan active={v} />
                    <span className="vp-text">
                      <span className="vp-title"><span className="vp-id">{v.id}</span>{v.name}</span>
                      <span className="vp-shows">{v.shows}</span>
                      <span className="vp-meta"><span className="nowrap">Stand at ({fmt(v.stand)}) m</span> · <span className="nowrap">facing {compass(v.look)}</span></span>
                    </span>
                    <span className="vp-go"><span className="vp-go-label">Open live AR</span><Icon name="arrow" /></span>
                  </Link>
                </li>
              ))}
            </ul>

            <ol className="home-protocol" aria-label="At the sheet">
              <li>Tap <strong>Start camera</strong> and allow camera and motion access.</li>
              <li><strong>Lock</strong> about 0.7 m from the code, a little to one side, until it says <span className="nowrap">Alignment: Good</span>.</li>
              <li><strong>Step back</strong> to the X, then turn slowly on the spot. Don't walk.</li>
            </ol>

            <details className="home-details">
              <summary>Print and set out the sheets</summary>
              <div className="home-details-body">
                <div className="home-downloads">
                  <a className="btn btn-primary" href="/sheets/site-layout.pdf" download><Icon name="download" />Download the layout plan</a>
                  {SITE_VIEWPOINTS.map((v) => (
                    <a key={v.id} className="btn" href={`/sheets/site-${v.id}.pdf`} download><Icon name="download" />Download sheet {v.id}</a>
                  ))}
                </div>
                <ul className="home-checklist">
                  <li>Print on US Letter at <strong>100%</strong> (not "Fit") and measure the check bar: it must read 10.0 cm.</li>
                  <li>Mount each sheet flat on a board, code centre <strong>{CODE_HEIGHT_M.toFixed(2)} m</strong> above the ground, board vertical.</li>
                  <li>Set out from point O with the layout plan. Square each board to its grid line: 1° off swings the far end about 20 cm.</li>
                  <li>Mark the X <strong>{STAND_OFF_M} m</strong> in front of each code. Calibrate each phone or tablet once in <strong>Setup</strong>.</li>
                </ul>
              </div>
            </details>
          </div>

          <div className="live-alt-head">
            <h3 className="live-alt-title">No site? Two quicker ways in</h3>
            <p className="home-sub">Step into the virtual demo, or put the building on your desk. Only the desk sheet needs a print, and just one Letter page.</p>
          </div>
          <ul className="home-cards live-alt-cards">
            <li className="home-card home-card-feature">
              <span className="home-card-tag">Start here · no print, no site</span>
              <Icon name="screen" />
              <h3>The virtual demo</h3>
              <p>Step into a simulated site on any screen: stand at a QR spot, look around, and tap <strong className="nowrap">Check as-built</strong>. Gemini compares what is built with the design and pins what is off.</p>
              <div className="home-card-actions">
                <a href="/#virtual" className="btn btn-accent" onClick={jumpTo('virtual')}>Try the virtual demo</a>
              </div>
            </li>
            <li className="home-card">
              <span className="home-card-tag home-card-tag-quiet">Live AR · one Letter print</span>
              <Icon name="desk" />
              <h3>On your desk · 1:100</h3>
              <p>Print the desk sheet on US Letter at 100%, lay it on a table and scan it. The building stands on the page as a 1:100 scale model you can walk around and inspect.</p>
              <div className="home-card-actions">
                <Link to="/a/site/D1" className="btn btn-primary">Open live AR</Link>
                <a className="btn" href="/sheets/site-D1.pdf" download><Icon name="download" />Download the desk sheet</a>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section id="virtual" className="home-section" aria-labelledby="virtual-title">
        <div className="home-wrap">
          <div className="home-section-head">
            <div>
              <p className="home-kicker"><span className="home-theme-tag">For judges</span> No printing, no site visit</p>
              <h2 id="virtual-title" className="title-lead">Try the idea in a <span className="title-mark">virtual demo</span></h2>
              <p className="home-sub">
                TrueSite is built for live AR on a real site. To try the idea without printing sheets or visiting a site,
                step into this virtual demo on your own device: stand where a QR sheet would be, look around the building,
                and let Gemini check it against the BIM design. It runs on any device, laptops included.
              </p>
            </div>
          </div>
          <div className="sim-why">
            <h3>Why a simulated building?</h3>
            <p>
              Our demo building doesn't exist yet, so there is nothing real to photograph. Instead you step into a{' '}
              <strong>simulated as-built site</strong>: a realistic 3D model of the building as it was put up, with ten
              defects planted on purpose, from a shifted column to missing edge protection.
            </p>
            <p>
              When you tap <strong>Check as-built</strong>, TrueSite takes your view as the site photo, renders the BIM
              design from exactly the same spot, and Gemini compares the two: model against model. In the product the
              photo comes from the device's camera on the real site; everything else is the same.
            </p>
          </div>
          <ol className="sim-steps">
            <li><strong>Pick a QR spot.</strong> You stand on its X, where the sheet's code places you in the model.</li>
            <li><strong>Look around.</strong> Drag, or turn your phone or tablet. You stay on the spot, as you would on site.</li>
            <li><strong>Check as-built.</strong> Gemini pins what's off on your view; Draft issue turns a finding into an issue.</li>
            <li><strong>Go again from a second spot.</strong> Switch spots at the top of the demo. TrueSite compares the two viewpoints, and <Link to="/checks">Checks</Link> keeps every finding for you to confirm or dismiss.</li>
          </ol>
          <ul className="vp-grid">
            {SITE_VIEWPOINTS.map((v) => (
              <li key={v.id}>
                <Link to={virtualDemoPathFor(v.id)} className="vp-card vp-card-sim">
                  <ViewpointPlan active={v} />
                  <span className="vp-text">
                    <span className="vp-title"><span className="vp-id">{v.id}</span>{v.name}</span>
                    <span className="vp-shows">{v.shows}</span>
                  </span>
                  <span className="vp-go"><span className="vp-go-label">Step in at {v.id}</span><Icon name="arrow" /></span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="sim-more">
            <span><strong>Real sites are messy.</strong> The cluttered site has the same four spots, with pallets, props,
              scaffolding and people around the work. You can also switch Site clutter on inside the demo.</span>
            <Link to={virtualDemoPathFor('P2', true)} className="btn">Open the cluttered site</Link>
          </p>
        </div>
      </section>

      <section id="model" className="home-section home-band" aria-labelledby="model-title">
        <div className="home-wrap">
          <div className="home-section-head">
            <div>
              <p className="home-kicker">3D model · no print needed · any device</p>
              <h2 id="model-title">The whole building, in 3D</h2>
              <p className="home-sub">The same BIM model that live AR places on site and the virtual demo checks against, open in your browser.</p>
            </div>
          </div>
          <ul className="home-cards model-cards">
            <li className="home-card way-model">
              <ModelVisual />
              <div className="way-model-copy">
                <h3>The 3D model</h3>
                <p>Orbit the BIM model, tap any element to see its data, and ask Gemini about it in plain language.</p>
                <ul className="home-ticks">
                  <li><Icon name="check" />Every element coloured by type: tap the colour key to hide or show a type</li>
                  <li><Icon name="check" /><span>A plan view from above, and <span className="nowrap">X-ray</span> to see through the frame</span></li>
                  <li><Icon name="check" />Your last check's findings, pinned on the model</li>
                </ul>
                <div className="home-card-actions">
                  <Link to="/model" className="btn btn-primary">Open the 3D model</Link>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section id="checks" className="home-section" aria-labelledby="checks-title">
        <div className="home-wrap home-split">
          <div className="home-split-copy">
            <p className="home-kicker">Checks · a person decides</p>
            <h2 id="checks-title">Review every check in one place</h2>
            <p className="home-sub">
              Every <strong className="nowrap">Check as-built</strong> you run from this browser lands in Checks, newest
              first. Gemini flags what looks off; a person confirms each finding or dismisses it as a false alarm.
            </p>
            <ul className="home-points">
              <li><Icon name="photo" /><span><strong>See what Gemini saw.</strong> The site photo with a box on each finding, next to the BIM design from the same spot.</span></li>
              <li><Icon name="check" /><span><strong>Confirm or dismiss.</strong> Each finding shows how confident Gemini was and a severity set by fixed rules, never by the model. Then draft the issue straight from the finding.</span></li>
              <li><Icon name="views" /><span><strong>Compare two viewpoints.</strong> Checked from two spots? Each finding shows what the other viewpoint saw. When they agree, the finding is surer; when they disagree, take a closer look.</span></li>
              <li><Icon name="list" /><span><strong>Keep the audit trail.</strong> Each check records when it arrived, the model, fingerprints of the exact images Gemini was sent, and every decision.</span></li>
            </ul>
            <div className="home-split-cta">
              <Link to="/checks" className="btn btn-primary btn-lg">Open Checks</Link>
              <span>Empty until you run a check: the virtual demo above is the quickest way to run one.</span>
            </div>
            <p className="home-fineprint">Checks are kept for 30 days and show only in the browser that ran them.</p>
          </div>
          <ChecksVisual />
        </div>
      </section>

      <AboutSection />

      <footer className="home-footer">
        <div className="home-wrap home-footer-row">
          <span className="home-footer-brand"><img src="/favicon.svg" alt="" width="20" height="20" />TrueSite</span>
          <span>Built by Wai Lin (Leon, team lead) and Aung Nyein Chan (Lin-Chiang Lee, Michael) for the Google Cloud AI Builder Cup 2026</span>
          <a href="https://github.com/wl-geek/truesite" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
        </div>
      </footer>
    </main>
  )
}

function fmt([x, y]: [number, number]): string {
  return `${x}, ${y < 0 ? '−' + -y : y}`
}

function Step({ n, tag, icon, title, children }: { n: number; tag: string; icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="home-step">
      <span className="home-step-icon"><Icon name={icon} /></span>
      <span className="home-step-n" aria-hidden="true">{n}</span>
      <span className="home-step-tag">{tag}</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </li>
  )
}

/** The model render with two app-style chips on it: the alignment badge and a finding pin. */
function HeroVisual() {
  return (
    <figure className="home-visual">
      <div className="home-visual-frame">
        <picture>
          <source srcSet="/hero-site.webp" type="image/webp" />
          <img src="/hero-site.jpg" width="1200" height="1000" fetchPriority="high"
            alt="The building site model: blue columns, cyan beams, green roof trusses, yellow purlins and orange rebar." />
        </picture>
        <span className="chip-align" aria-hidden="true"><span className="dot" />Alignment: Good · 1.5 m</span>
        <span className="chip-pin" aria-hidden="true">
          <span className="pin" />
          <span className="pin-label"><strong>Steel column</strong>about 30 cm off the design</span>
        </span>
      </div>
      <figcaption>The demo building, coloured by element type. The finding is illustrative.</figcaption>
    </figure>
  )
}

/** The colour key of the 3D model, in the model's own colours (scene/palette). */
const COLOUR_KEY = [
  ['column', 'Columns'], ['beam', 'Beams'], ['truss', 'Trusses'], ['purlin', 'Purlins'], ['brace', 'Bracing'], ['rebar', 'Rebar'],
] as const satisfies readonly (readonly [keyof typeof KIND_COLOURS, string])[]

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`

/** The model render as the 3D model shows it: its colour key, and the card a tapped element opens. */
function ModelVisual() {
  return (
    <figure className="way-model-visual">
      <div className="way-model-frame">
        <picture>
          <source srcSet="/hero-site.webp" type="image/webp" />
          <img src="/hero-site.jpg" width="1200" height="1000" loading="lazy"
            alt="The 3D model of the demo building, seen from above one corner." />
        </picture>
        <span className="model-chip" aria-hidden="true">
          <span className="model-chip-kind"><i style={{ background: hex(KIND_COLOURS.column) }} />Reinforced concrete column</span>
          <strong>RC column B1</strong>
          <span>450 × 450 mm · Concrete C30/37</span>
        </span>
      </div>
      <ul className="model-key" aria-label="Colour key">
        {COLOUR_KEY.map(([kind, label]) => <li key={kind}><i style={{ background: hex(KIND_COLOURS[kind]) }} />{label}</li>)}
      </ul>
      <figcaption>The demo building in the 3D model. Tap an element there for a card like this one.</figcaption>
    </figure>
  )
}

/** Confidence as the Checks page shows it, without a number: this picture is not a result. */
function Confidence({ band }: { band: 'high' | 'medium' }) {
  return (
    <span className={`conf conf-${band}`}>
      <span className="conf-bars"><i /><i /><i /></span>
      <span>Confidence <span className="conf-band">{band === 'high' ? 'High' : 'Medium'}</span></span>
    </span>
  )
}

/**
 * One check as the Checks page shows it, drawn with the page's own badges: a finding a second viewpoint agreed with,
 * confirmed, and one the viewpoints disagreed on, dismissed. A picture only: nothing in it can be tapped, and the
 * caption says the findings are illustrative.
 */
function ChecksVisual() {
  return (
    <figure className="home-checks-visual">
      <div className="cp" aria-hidden="true">
        <div className="cp-head">
          <span className="cp-where"><span className="cp-eyebrow">Virtual demo</span><strong>P2 · Under the slab</strong></span>
          <span className="cp-pill">✓ Reviewed</span>
        </div>
        <div className="cp-card">
          <span className="cp-title"><span className="mark-dot">1</span><strong>Edge protection east</strong></span>
          <span className="cp-status">Missing</span>
          <span className="cp-badges"><span className="badge badge-high">High severity</span><Confidence band="high" /></span>
          <span className="finding-risk"><span className="finding-src">Why it matters:</span> Fall hazard: keep people away from this edge until the guardrail is back.</span>
          <span className="cp-views cp-views-agree"><strong>Confirmed from P4.</strong> P4 sees it as missing too. Two viewpoints agree.</span>
          <span className="cp-decision cp-decision-confirmed">✓ Confirmed by you</span>
        </div>
        <div className="cp-card cp-card-dismissed">
          <span className="cp-title"><span className="mark-dot">2</span><strong>RC column C1</strong></span>
          <span className="cp-status">Misplaced, about 30 cm left</span>
          <span className="cp-badges"><span className="badge badge-high">High severity</span><Confidence band="medium" /></span>
          <span className="cp-views cp-views-differ"><strong>Viewpoints disagree.</strong> P1 sees it as built. Take a closer look on site before you decide.</span>
          <span className="cp-decision cp-decision-dismissed">Dismissed as a false alarm</span>
        </div>
        <div className="cp-audit"><strong>Audit trail</strong>Received · Model · Photo and design fingerprints · Decisions</div>
      </div>
      <figcaption>One check in Checks, after a person's review. The findings are illustrative.</figcaption>
    </figure>
  )
}

type IconName = 'check' | 'down' | 'arrow' | 'qr' | 'cube' | 'scan' | 'download' | 'photo' | 'desk' | 'phone' | 'play' | 'screen' | 'views' | 'list'

const ICONS: Record<IconName, string> = {
  check: 'M20 6 9 17l-5-5',
  down: 'M12 5v14M6 13l6 6 6-6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3',
  cube: 'M12 2 21 7v10l-9 5-9-5V7zM12 22V12M21 7l-9 5-9-5',
  scan: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M8 12l3 3 5-6',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  photo: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  desk: 'M3 10h18M5 10v9M19 10v9M8 10l2-5h4l2 5',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  play: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.5v7l6-3.5z',
  screen: 'M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4',
  views: 'M4 5h6v14H4zM14 5h6v14h-6z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
}

function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { Scene, WebGLRenderer } from 'three'
import { ApiError, getProject } from '../api/client'
import type { CheckResult, Finding, ProjectManifest } from '../api/types'
import { saveLastCheck } from '../check/lastCheck'
import { checkErrorMessage, readyMadeErrorMessage, savedFallbackMessage } from '../check/messages'
import { runCheck, storedRunId } from '../check/runCheck'
import { parseSampleIndex, parseSampleMeta, type SampleIndexEntry } from '../check/sampleMeta'
import { evalRunStatus, sampleCheckInput } from '../check/sampleRun'
import { findAnchor } from '../scene/arMath'
import { releaseRenderer } from '../scene/glContext'
import { disposeModel, loadModel, type LoadedModel } from '../scene/loadModel'
import { navigate, viewerPathFor } from '../router'
import { EvidenceView } from './EvidenceView'
import { FindingsPanel } from './FindingsPanel'
import { IssueDialog } from './IssueDialog'
import { Link } from './Link'
import { goToSection } from './TopBar'
import { VirtualSite } from './VirtualSite'
import './samples.css'

type Loaded = { project: ProjectManifest; model: LoadedModel; renderer: WebGLRenderer; scene: Scene }
/** `fallback`: why the live check didn't run when this is the sample's saved result, else null. */
type Outcome = {
  result: CheckResult; photoUrl: string; fallback: string | null; runId: string | null; projectId: string
  label: string; staged: string[] | null
}

/** Free an off-screen check renderer, its WebGL context and its model (audit A-56). */
function releaseLoaded(l: Loaded | null): void {
  if (!l) return
  disposeModel(l.model)
  releaseRenderer(l.renderer)
}

/**
 * To the start page's virtual demo section in place of this history entry, so Back doesn't re-open the spot just
 * left (audit C-27) or bounce off a bare /samples again.
 */
function backToVirtualDemo(): void {
  window.history.replaceState(null, '', '/')
  navigate('/') // the address is already '/': this re-renders the route without adding an entry
  goToSection('virtual')
}

async function getJsonFile(url: string): Promise<unknown> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

/**
 * The virtual site's tools (the details live on the start page, #virtual):
 *   /samples?at=P1    the 3D view at a QR spot (VirtualSite)
 *   /samples?at=P1&clutter   the same spot on the cluttered test site (pallets, props, scaffold, stains)
 *   /samples?photos   ready-made still photos of the same site, each with a saved result for when Gemini is busy
 *   /samples          goes to the start page's virtual site section
 */
export function SamplesPage() {
  const params = new URLSearchParams(window.location.search)
  const site = params.get('at')
  const photos = params.has('photos') || params.has('dev')
  useEffect(() => {
    if (!site && !photos) backToVirtualDemo()
  }, [site, photos])
  const [samples, setSamples] = useState<SampleIndexEntry[] | null>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [selectedMark, setSelectedMark] = useState<number | null>(null)
  const [draftFor, setDraftFor] = useState<Finding | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [evalStatus, setEvalStatus] = useState<string | null>(null)
  const evalResults = useRef<Record<string, CheckResult>>({})
  const loadedRef = useRef<Loaded | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  // Scroll to the result once React has put it on the page: the ref is only set at commit (audit C-08).
  useEffect(() => {
    if (outcome) resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [outcome])

  useEffect(() => {
    let cancelled = false
    getJsonFile('/samples/index.json')
      .then((json) => !cancelled && setSamples(parseSampleIndex(json)))
      .catch(() => !cancelled && setSamples([]))
    return () => {
      cancelled = true
      releaseLoaded(loadedRef.current)
      loadedRef.current = null
    }
  }, [])

  async function ensureLoaded(projectId: string): Promise<Loaded> {
    if (loadedRef.current?.project.project_id === projectId) return loadedRef.current
    const project = await getProject(projectId)
    const model = await loadModel(project.model_url, new Set(project.elements.map((e) => e.guid)))
    // Another project's sample: free the previous model and its WebGL context first (checks run one at a time).
    releaseLoaded(loadedRef.current)
    const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false })
    const scene = new Scene()
    scene.add(model.ifcRoot)
    const l = { project, model, renderer, scene }
    loadedRef.current = l
    setLoaded(l)
    return l
  }

  async function check(sample: SampleIndexEntry) {
    setRunning(sample.sample_id)
    setError(null)
    setSelectedMark(null)
    try {
      const base = `/samples/${sample.sample_id}`
      const [meta, photo] = await Promise.all([
        getJsonFile(`${base}/meta.json`).then(parseSampleMeta),
        fetch(`${base}/photo.jpg`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      ])
      const l = await ensureLoaded(meta.project_id)
      const anchor = findAnchor(l.project, meta.anchor_id)
      if (!anchor) throw new Error("This photo's QR spot no longer exists in the model.")
      const bitmap = await createImageBitmap(photo)
      const res = await runCheck(sampleCheckInput(meta, photo, bitmap, anchor, l))
      bitmap.close()
      const result = res.response?.result ?? res.saved
      if (!result) throw res.error ?? new ApiError('check failed', 0)
      if (outcome) URL.revokeObjectURL(outcome.photoUrl)
      const fallback = res.response ? null : savedFallbackMessage(res.error ?? new ApiError('check failed', 0))
      const runId = storedRunId(res.response)
      setOutcome({ result, photoUrl: URL.createObjectURL(photo), fallback, runId, projectId: meta.project_id, label: sample.label,
        staged: sample.staged ?? null })
      saveLastCheck(meta.project_id, { result, runId, at: new Date().toISOString() })
    } catch (e) {
      setError(e instanceof ApiError ? readyMadeErrorMessage(e) : e instanceof Error ? e.message : 'Check failed. Try again.')
    } finally {
      setRunning(null)
    }
  }

  const selectFinding = (f: Finding) => setSelectedMark(f.mark)
  const dev = new URLSearchParams(window.location.search).has('dev')

  // Dev only (?dev=1): run every sample and download results.json for eval/summarise.py (spec 10).
  // Only fresh responses count, never a saved fallback. Results stay on this page, so after the hourly
  // limit a second tap runs just the samples that failed and downloads everything collected so far.
  async function runAll() {
    const results = evalResults.current
    const failed: Record<string, string> = {}
    setEvalStatus(null)
    for (const s of samples ?? []) {
      if (s.sample_id in results) continue
      setRunning(s.sample_id)
      try {
        const base = `/samples/${s.sample_id}`
        const meta = parseSampleMeta(await getJsonFile(`${base}/meta.json`))
        const photo = await fetch(`${base}/photo.jpg`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
        const l = await ensureLoaded(meta.project_id)
        const anchor = findAnchor(l.project, meta.anchor_id)
        if (!anchor) throw new Error(`no anchor ${meta.anchor_id}`)
        const bitmap = await createImageBitmap(photo)
        const res = await runCheck(sampleCheckInput(meta, photo, bitmap, anchor, l))
        bitmap.close()
        if (res.response) results[s.sample_id] = res.response.result
        else failed[s.sample_id] = res.error ? checkErrorMessage(res.error) : 'no result'
      } catch (e) {
        failed[s.sample_id] = e instanceof ApiError ? checkErrorMessage(e) : e instanceof Error ? e.message : String(e)
      }
    }
    setRunning(null)
    setEvalStatus(evalRunStatus(samples ?? [], results, failed))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' }))
    a.download = 'results.json'
    a.click()
  }
  const ready = useMemo(() => samples ?? [], [samples])

  if (site) return <VirtualSite key={`${site}${params.has('clutter') ? ':clutter' : ''}`} viewpointId={site} clutter={params.has('clutter')} onExit={backToVirtualDemo} />
  if (!photos) return null

  return (
    <main className="page samples-page">
      <p className="eyebrow">Virtual demo</p>
      <h1>Ready-made views</h1>
      <p className="samples-lede">
        Still photos of the virtual demo building. Each keeps a saved result, so the check still shows findings when
        Gemini is busy. Pick one to run it. <a href="/#virtual" onClick={(e) => { e.preventDefault(); goToSection('virtual') }}>Back to the virtual demo</a>
      </p>
      {samples === null && <p className="status">Loading samples…</p>}
      {samples !== null && ready.length === 0 && <p className="status">No sample photos yet.</p>}
      <ul className="sample-grid">
        {ready.map((s) => (
          <li key={s.sample_id}>
            <button type="button" className="sample-card" disabled={running !== null} aria-busy={running === s.sample_id}
              aria-current={outcome?.label === s.label ? 'true' : undefined}
              onClick={() => check(s)}>
              <span className="sample-thumb">
                <img src={`/samples/${s.sample_id}/photo.jpg`} alt="" width="1280" height="720" loading="lazy" decoding="async" />
                {s.simulated && <span className="sample-badge">Simulated photo</span>}
              </span>
              <span className="sample-card-body">
                <span className="sample-card-title">{s.label}</span>
                <span className="sample-card-cta">{running === s.sample_id ? 'Checking…' : 'Run the check'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {dev && ready.length > 0 && (
        <p><button type="button" className="btn" onClick={() => void runAll()} disabled={running !== null}>Run all samples → results.json</button></p>
      )}
      {evalStatus && <p className="note" role="status">{evalStatus}</p>}
      {error && <p className="status status-error" role="alert">{error}</p>}
      {outcome && (
        <div className="sample-results" ref={resultsRef}>
          <h2 className="sample-results-title">{outcome.label}</h2>
          {outcome.fallback && <p className="note" role="status">{outcome.fallback}</p>}
          <EvidenceView imageUrl={outcome.photoUrl} result={outcome.result} selectedMark={selectedMark} onSelect={setSelectedMark} />
          <FindingsPanel result={outcome.result} selectedMark={selectedMark} onSelect={selectFinding} onDraftIssue={setDraftFor} />
          {outcome.staged && outcome.staged.length > 0 && (
            <details className="sample-truth">
              <summary>Defects we planted</summary>
              <p className="note">Some may be out of view in this photo.</p>
              <ul>{outcome.staged.map((t) => <li key={t}>{t}</li>)}</ul>
            </details>
          )}
          {notice && <p className="note" role="status">{notice}</p>}
          <p>
            <button type="button" className="btn btn-primary" onClick={() => navigate(viewerPathFor(outcome.projectId))}>See the pins on the 3D model</button>
          </p>
        </div>
      )}
      {draftFor && (
        <IssueDialog open projectId={outcome?.projectId ?? 'site'} runId={outcome?.runId ?? null} mark={draftFor.mark} finding={draftFor}
          element={new Map((loaded?.project.elements ?? []).map((e) => [e.guid, e])).get(draftFor.guid) ?? null} onClose={() => setDraftFor(null)}
          onSaved={() => { setDraftFor(null); setNotice('Issue saved.') }} />
      )}
      {loaded === null && outcome === null && <p className="note"><Link to="/model">Open the model viewer</Link></p>}
    </main>
  )
}

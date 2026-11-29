import type { ReactNode } from 'react'
import type { CheckResult, Finding } from '../api/types'
import { whyItMatters } from '../check/risk'
import { ConfidenceBadge } from './ConfidenceBadge'
import { groupFindings, imageQualityMessage, NOT_A_SURVEY, savedLabel, severityLabel, statusText, summaryCounts } from './findingFormat'

export type FindingsPanelProps = {
  result: CheckResult
  selectedMark: number | null
  onSelect: (f: Finding) => void
  /** Shown on deviations once issue drafting is available (issue #11). */
  onDraftIssue?: (f: Finding) => void
  onClose?: () => void
  /** "Checked as shown: ..." when layers were hidden or the model was cut during the check (runCheck). */
  viewNote?: string | null
  /** Elements with an issue saved in this browser: their findings say so. */
  savedGuids?: ReadonlySet<string>
  /** Shown at the end of the panel (the saved issues). */
  footer?: ReactNode
}

function Row({ f, selected, onSelect, onDraftIssue, saved = false }: {
  f: Finding; selected: boolean; onSelect: (f: Finding) => void; onDraftIssue?: (f: Finding) => void; saved?: boolean
}) {
  return (
    <li className={`finding${selected ? ' finding-selected' : ''}`}>
      <button type="button" className="finding-main" onClick={() => onSelect(f)} aria-pressed={selected}>
        <span className="mark-dot">{f.mark}</span>
        <span className="finding-text">
          {/* The severity sits beside the name, so the finding's text keeps the card's width on a narrow panel. */}
          <span className="finding-head">
            <strong>{f.name || f.ifc_class}</strong>
            {f.severity && <span className={`badge badge-${f.severity}`}>{severityLabel(f.severity)}</span>}
          </span>
          <span>{statusText(f)}</span>
          {/* Can't judge has no confidence to show: below 0.5 the server hides the guess (spec 8). */}
          {f.status !== 'cannot_judge' && <ConfidenceBadge value={f.confidence} />}
          {f.explanation && <span className="finding-why"><span className="finding-src">Gemini:</span> {f.explanation}</span>}
          {whyItMatters(f) && <span className="finding-risk"><span className="finding-src">Why it matters:</span> {whyItMatters(f)}</span>}
          {saved && <span className="finding-saved">✓ Issue saved</span>}
        </span>
      </button>
      {onDraftIssue && f.severity && (
        <button type="button" className="btn btn-small" onClick={() => onDraftIssue(f)}>Draft issue</button>
      )}
    </li>
  )
}

/** Results of an as-built check (spec 4.1, 4.4, 8). Model text is rendered as plain text only. */
export function FindingsPanel({ result, selectedMark, onSelect, onDraftIssue, onClose, viewNote, savedGuids, footer }: FindingsPanelProps) {
  const { deviations, unsure, ok } = groupFindings(result.findings)
  const quality = imageQualityMessage(result.image_quality)
  const greyed = quality !== null
  return (
    <section className="panel findings-panel" aria-label="As-built check results">
      <header className="panel-head">
        <div>
          <p className="eyebrow">{result.saved_at ? savedLabel(result.saved_at) : 'As-built check'}</p>
          <h2>{summaryCounts(result)}</h2>
        </div>
        {onClose && <button type="button" className="icon-btn" onClick={onClose} aria-label="Close results">×</button>}
      </header>
      <p className="note">{NOT_A_SURVEY}</p>
      {viewNote && <p className="note">{viewNote}</p>}
      {result.pose_quality === 'poor' && <p className="warn">The alignment was poor when this photo was taken: treat these results with care.</p>}
      {quality && <p className="warn" role="alert">{quality}</p>}
      {result.summary && <p className="summary">{result.summary}</p>}
      <div className={greyed ? 'findings greyed' : 'findings'}>
        {deviations.length > 0 && (
          <ul aria-label="Possible deviations">
            {/* No drafting from a photo that wasn't good enough: retake it first (audit A-52). */}
            {deviations.map((f) => <Row key={f.mark} f={f} selected={f.mark === selectedMark} onSelect={onSelect} onDraftIssue={greyed ? undefined : onDraftIssue}
              saved={savedGuids?.has(f.guid)} />)}
          </ul>
        )}
        {result.unexpected.length > 0 && (
          <>
            <h3>Not in the design</h3>
            <ul>{result.unexpected.map((u, i) => <li key={i} className="finding finding-plain">{u.description}</li>)}</ul>
          </>
        )}
        {unsure.length > 0 && (
          <details>
            <summary>{`Can't judge (${unsure.length})`}</summary>
            <ul>{unsure.map((f) => <Row key={f.mark} f={f} selected={f.mark === selectedMark} onSelect={onSelect} />)}</ul>
          </details>
        )}
        {ok.length > 0 && (
          <details>
            <summary>{`Matches the design (${ok.length})`}</summary>
            <ul>{ok.map((f) => <Row key={f.mark} f={f} selected={f.mark === selectedMark} onSelect={onSelect} />)}</ul>
          </details>
        )}
      </div>
      {footer}
    </section>
  )
}

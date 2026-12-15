import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import Icon from './ui/Icon.jsx';
import StatusBadge from './ui/StatusBadge.jsx';
import { prefersReducedMotion } from '../hooks/useMotion.js';
import { relative } from '../lib/format.js';

const severityTone = (severity) => (severity === 'WARNING' || severity === 'ERROR' ? 'tone-warn' : 'tone-info');

function CheckList({ items }) {
  return (
    <div className="stack" style={{ gap: 9 }}>
      {items.map((check, i) => (
        <div key={`${check.code}-${i}`} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <span className={`list-icon ${severityTone(check.severity)}`} style={{ width: 28, height: 28 }}>
            <Icon name={check.severity === 'WARNING' || check.severity === 'ERROR' ? 'alert' : 'check'} size={14} />
          </span>
          <div style={{ flex: 1 }}>
            <div className="small strong">{check.title}</div>
            <div className="small muted">{check.detail}</div>
          </div>
          <StatusBadge value={check.severity} />
        </div>
      ))}
    </div>
  );
}

function AiBadge({ ai }) {
  if (!ai) return null;
  return (
    <span className="badge tone-imaging" title={`${ai.model}: ${ai.task}`} style={{ marginLeft: 6 }}>
      AI · {ai.task}
    </span>
  );
}

// Chest X-rays get an AI classifier with a Grad-CAM map; chest CT gets AI lung
// segmentation plus published rules (emphysema index, Fleischner 2017); every study
// gets technical quality checks. None of it is a diagnosis.
export default function CdssResultCard({ result, canReview, canRerun, onReview, onRerun, busy }) {
  const ref = useRef(null);
  const isQualityReport = result?.details?.kind === 'image_quality';
  const isGuidelines = result?.details?.kind === 'chest_ct_guidelines';
  const isXrayAi = result?.details?.kind === 'xray_ai';
  const checks = result?.details?.checks ?? [];
  const scores = Object.entries(result?.details?.scores ?? {}).sort((a, b) => b[1] - a[1]);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from('.confidence span', { scaleX: 0, duration: 0.9, ease: 'power3.out', stagger: 0.07 });
    },
    { scope: ref, dependencies: [result?.id] },
  );

  return (
    <div className="card" ref={ref} data-animate>
      <div className="card-head">
        <div className="row" style={{ gap: 8 }}>
          <span className="list-icon tone-imaging" style={{ width: 30, height: 30 }}>
            <Icon name="brain" size={16} />
          </span>
          <h3>Clinical decision support</h3>
        </div>
        {result && <StatusBadge value={result.reviewStatus} />}
      </div>
      <div className="card-body">
        {!result ? (
          <div className="small muted">No CDSS result yet. Confirm that the Python service is running, then run the analysis.</div>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <div>
              <div className="small muted">
                {isXrayAi ? 'AI findings' : isQualityReport ? 'DICOM technical review' : isGuidelines ? 'Guideline-based findings' : 'Suggested finding'}
                <AiBadge ai={result.details?.ai} />
              </div>
              <div style={{ fontSize: 19, fontWeight: 800, color: 'var(--imaging)' }}>{result.prediction}</div>
              <div className="small muted mono">
                {result.modelName} · {relative(result.createdAt)}
              </div>
            </div>

            {isXrayAi ? (
              <>
                <div className="callout small">{result.details.summary}</div>
                {result.details.heatmap && (
                  <figure style={{ margin: 0 }}>
                    <img
                      src={result.details.heatmap}
                      alt={`${result.details.heatmapLabel}: warmer colours mark the regions that raised the model's score`}
                      style={{ width: '100%', borderRadius: 10, display: 'block', background: '#000' }}
                    />
                    <figcaption className="small muted" style={{ marginTop: 4 }}>
                      {result.details.heatmapLabel} (red = most influence)
                    </figcaption>
                  </figure>
                )}
                <CheckList items={result.details.findings ?? []} />
                <details>
                  <summary className="small strong" style={{ cursor: 'pointer' }}>All {scores.length} AI scores</summary>
                  <div className="stack" style={{ gap: 6, marginTop: 10 }}>
                    {scores.map(([label, p]) => (
                      <div key={label}>
                        <div className="spread small">
                          <span>{label}</span>
                          <b>{Math.round(p * 100)}%{p >= (result.details.ai?.operating_point ?? 0.5) ? ' · above threshold' : ''}</b>
                        </div>
                        <div className="confidence">
                          <span style={{ width: `${p * 100}%`, opacity: p >= 0.5 ? 1 : 0.4 }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
                <details>
                  <summary className="small strong" style={{ cursor: 'pointer' }}>Image quality checks ({checks.length})</summary>
                  <div style={{ marginTop: 10 }}>
                    <CheckList items={checks} />
                  </div>
                </details>
                <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                  {(result.details.limitations ?? []).map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </>
            ) : isGuidelines ? (
              <>
                <div className="callout small">{result.details.summary}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                  {Object.entries(result.details.scores ?? {}).map(([label, value]) => (
                    <div key={label} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px' }}>
                      <div className="small muted">{label}</div>
                      <div className="strong" style={{ fontSize: 17 }}>{value}</div>
                    </div>
                  ))}
                </div>
                <CheckList items={result.details.findings ?? []} />
                <details>
                  <summary className="small strong" style={{ cursor: 'pointer' }}>Image quality checks ({checks.length})</summary>
                  <div style={{ marginTop: 10 }}>
                    <CheckList items={checks} />
                  </div>
                </details>
                <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                  {(result.details.limitations ?? []).map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </>
            ) : isQualityReport ? (
              <>
                <div className="callout small">{result.details.summary}</div>
                <CheckList items={checks} />
                <div className="callout small">
                  <Icon name="alert" size={15} />
                  Technical metadata and pixel-data checks only. This service does not detect or rule out disease; a radiologist must interpret the images.
                </div>
              </>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {scores.map(([label, p]) => (
                  <div key={label}>
                    <div className="spread small">
                      <span>{label}</span>
                      <b>{Math.round(p * 100)}%</b>
                    </div>
                    <div className="confidence">
                      <span style={{ width: `${p * 100}%`, opacity: label === result.prediction ? 1 : 0.45 }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {result.reviewer && (
              <div className="small muted">
                Reviewed by <b>{result.reviewer.fullName}</b>
              </div>
            )}
            {canReview && result.reviewStatus === 'PENDING' && (
              <div className="row">
                <button className="btn btn-primary btn-sm" onClick={() => onReview('ACCEPTED')} disabled={busy}>
                  <Icon name="check" size={14} /> Acknowledge
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => onReview('REJECTED')} disabled={busy}>
                  <Icon name="x" size={14} /> Reject
                </button>
              </div>
            )}
          </div>
        )}
        {canRerun && (
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={onRerun} disabled={busy}>
            <Icon name="refresh" size={14} /> Run analysis again
          </button>
        )}
      </div>
    </div>
  );
}

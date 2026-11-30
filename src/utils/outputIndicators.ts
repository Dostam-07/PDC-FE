import { LFAOutput } from '../types/lfa';

const clean = (value: string) =>
  (value || '')
    .replace(/\s+/g, ' ')
    .replace(/^[-•*\d.\s]+/, '')
    .trim()
    .replace(/[.\s]+$/, '');

const lowerFirst = (value: string) => (value ? value.charAt(0).toLowerCase() + value.slice(1) : value);

const clip = (value: string, max = 90) =>
  value.length > max ? `${value.slice(0, max).replace(/[,;:\s]+$/, '')}…` : value;

// Deliverable statements usually end in a status verb ("... records maintained.")
// which reads badly inside an indicator, so it is trimmed off first.
const TRAILING_VERBS =
  /\s+(maintained|verified|established|distributed|issued|published|held|conducted|logged|updated|delivered|created|prepared|shared|rolled out|completed|in place|available|set up|rolled-out)\s*$/i;

const deliverableSubject = (statement: string) => {
  const withoutVerb = statement.replace(TRAILING_VERBS, '').trim();
  // Keep indicator sentences readable by using the leading deliverable phrase
  const firstClause = withoutVerb.split(/\s+and\s+|,\s*/i)[0] || withoutVerb;
  // Drop status/participle words that sit mid-clause ("teacher coaching sessions held")
  const cleaned = firstClause
    .replace(/\s+(held|distributed|established|maintained|verified|conducted|logged|updated|delivered|created|prepared|shared|completed|issued|published|rolled out|set up)\b.*$/i, '')
    .trim();
  return lowerFirst(clip(cleaned || firstClause, 85));
};

/**
 * Builds an objectively verifiable Output Indicator from an output (deliverable)
 * statement, so every output shown in the framework has a measurable indicator.
 */
export function deriveOutputIndicator(
  output: LFAOutput | string | null | undefined,
  stateLabel: string = 'target',
  unitLabel: string = 'schools'
): string {
  const raw = typeof output === 'string' ? output : output?.statement || '';
  const statement = clean(raw);
  const state = stateLabel && stateLabel !== 'your state' ? stateLabel : 'target';

  if (!statement) {
    return `Number of deliverables produced and verified in ${state} ${unitLabel} by endline`;
  }

  const subject = deliverableSubject(statement);
  const lower = statement.toLowerCase();

  if (/(register|log|record|minutes|report|tracker|checklist|dashboard|audit)/.test(lower)) {
    const noun = /(register|log|record|minutes|report|tracker|checklist|dashboard|audit|schedule|plan)/i.test(subject)
      ? subject
      : /(sessions?|visits?|meetings?|reviews?|observations?|orientations?|trainings?|circles?)$/i.test(subject)
      ? `${subject.replace(/(sessions|trainings|circles|observations)$/i, (m) => m.replace(/s$/i, ''))} records`
      : subject;
    return `Number of ${state} ${unitLabel} with complete, verified ${noun} every review cycle`;
  }

  if (/(card|material|manual|toolkit|kit|worksheet|module|chart|poster|guideline|booklet|handbook)/.test(lower)) {
    return `Number of ${state} ${unitLabel} with printed ${subject} in active classroom use by endline`;
  }

  if (/(training|orientation|coaching|session|workshop|meeting|study circle|review cadence)/.test(lower)) {
    return `Number of ${subject} conducted with ≥80% target participant attendance in ${state}`;
  }

  return `Number of ${state} ${unitLabel} with verified evidence of ${subject} by endline`;
}

/** Returns the stored output indicator, or a derived one when it has not been set yet. */
export function getOutputIndicator(
  output: LFAOutput | string | null | undefined,
  stateLabel?: string,
  unitLabel?: string
): string {
  const stored = typeof output === 'string' ? '' : (output?.indicator || '').trim();
  if (stored) return stored;
  return deriveOutputIndicator(output, stateLabel, unitLabel);
}

/** Backfills any output that has no indicator yet (used when loading / normalising a matrix). */
export function ensureOutputIndicators<T extends { outputs?: LFAOutput[] }>(
  matrix: T,
  stateLabel?: string,
  unitLabel?: string
): T {
  if (!matrix?.outputs || matrix.outputs.length === 0) return matrix;
  const filled = matrix.outputs.map(op =>
    op.indicator && op.indicator.trim() ? op : { ...op, indicator: deriveOutputIndicator(op, stateLabel, unitLabel) }
  );
  const changed = filled.some((op, i) => op !== matrix.outputs![i]);
  return changed ? { ...matrix, outputs: filled } : matrix;
}

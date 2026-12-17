import { LFAMatrix } from '../types/lfa';
import { PendingReviewItem, ReviewNudge } from '../types/chat';
import { buildContextualStakeholderCascade, analyzeStakeholderGaps } from './stakeholderCascade';

export const SECTION_LABELS: Record<string, string> = {
  'section-challenges': 'Challenge Statement',
  'section-impact': 'Impact & Impact Indicators',
  'section-stakeholders': 'Stakeholders',
  'section-outcomes': 'Outcomes & Outcome Indicators',
  'section-activities': 'Activities',
  'section-outputs': 'Outputs',
  'section-inputs': 'Inputs & Resources',
};

/**
 * Sections that should be re-aligned together when one section is aligned, in
 * causal order (impact -> outcomes -> activities -> outputs -> inputs).
 * Unlike DOWNSTREAM_CASCADE this is one-directional: changing inputs does not
 * rewrite activities/outputs, so a targeted edit never wipes user edits above it.
 */
const ALIGN_CHAIN: Record<string, string[]> = {
  'section-challenges': [
    'section-impact',
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-impact': [
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-stakeholders': [
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-outcomes': [
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-activities': [
    'section-outputs',
    'section-inputs',
  ],
  'section-outputs': [
    'section-inputs',
  ],
  'section-inputs': [],
};

/**
 * Expands the requested section ids with their downstream dependents, so one
 * 'Update with AI' click re-aligns the whole chain coherently.
 */
export function expandWithDownstreamSections(sectionIds: string[]): string[] {
  const out = new Set<string>();
  sectionIds.forEach((id) => {
    out.add(id);
    (ALIGN_CHAIN[id] || []).forEach((dep) => out.add(dep));
  });
  return Array.from(out);
}

export const DOWNSTREAM_CASCADE: Record<string, string[]> = {
  'section-challenges': [
    'section-impact',
    'section-stakeholders',
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-impact': [
    'section-stakeholders',
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-stakeholders': [
    'section-outcomes',
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-outcomes': [
    'section-activities',
    'section-outputs',
    'section-inputs',
  ],
  'section-activities': [
    'section-outputs',
    'section-inputs',
  ],
  'section-outputs': [
    'section-inputs',
  ],
  'section-inputs': [
    'section-activities',
    'section-outputs',
  ],
};

function sectionHasContent(
  sectionId: string,
  matrix?: LFAMatrix | null,
  context?: Record<string, any>
): boolean {
  switch (sectionId) {
    case 'section-challenges':
      return !!(matrix?.challengeStatement?.trim() || context?.challenge?.trim());
    case 'section-impact':
      return !!(matrix?.impact?.statement?.trim() || context?.expectedChange?.trim());
    case 'section-stakeholders':
      return !!(
        (matrix?.personas && matrix.personas.length > 0) ||
        (context?.stakeholders && context.stakeholders.length > 0)
      );
    case 'section-outcomes':
      return !!(matrix?.outcomes && matrix.outcomes.length > 0);
    case 'section-activities':
      return !!(matrix?.activities && matrix.activities.length > 0);
    case 'section-outputs':
      return !!(matrix?.outputs && matrix.outputs.length > 0);
    case 'section-inputs':
      return !!(matrix?.resources && matrix.resources.length > 0);
    default:
      return false;
  }
}

export function detectEditedSectionId(
  prevMatrix: LFAMatrix | null | undefined,
  nextMatrix: LFAMatrix
): string | null {
  if (!prevMatrix) return null;

  if ((nextMatrix.challengeStatement || '').trim() !== (prevMatrix.challengeStatement || '').trim()) {
    return 'section-challenges';
  }
  if (
    (nextMatrix.impact?.statement || '').trim() !== (prevMatrix.impact?.statement || '').trim() ||
    (nextMatrix.impact?.indicators || '').trim() !== (prevMatrix.impact?.indicators || '').trim()
  ) {
    return 'section-impact';
  }
  if (JSON.stringify(nextMatrix.personas || []) !== JSON.stringify(prevMatrix.personas || [])) {
    return 'section-stakeholders';
  }
  if (JSON.stringify(nextMatrix.outcomes || []) !== JSON.stringify(prevMatrix.outcomes || [])) {
    return 'section-outcomes';
  }
  if (JSON.stringify(nextMatrix.activities || []) !== JSON.stringify(prevMatrix.activities || [])) {
    return 'section-activities';
  }
  if (JSON.stringify(nextMatrix.outputs || []) !== JSON.stringify(prevMatrix.outputs || [])) {
    return 'section-outputs';
  }
  if (JSON.stringify(nextMatrix.resources || []) !== JSON.stringify(prevMatrix.resources || [])) {
    return 'section-inputs';
  }
  return null;
}

function isStakeholderReviewNecessary(
  nextMatrix: LFAMatrix,
  context?: Record<string, any>
): boolean {
  const selectedRoles = (
    nextMatrix.personas?.map((p) => p.role) ||
    context?.stakeholders ||
    []
  ).filter(Boolean);

  if (selectedRoles.length === 0) return true;

  const stateName = context?.detectedState;
  const challengeText = nextMatrix.challengeStatement || context?.challenge || '';
  const impactText = nextMatrix.impact?.statement || context?.expectedChange || '';
  const cascade = buildContextualStakeholderCascade(stateName, challengeText, impactText);
  const gaps = analyzeStakeholderGaps(selectedRoles, cascade);

  // Only nudge for stakeholders when there is a real functional gap
  // (e.g., missing implementer, school leader, academic mentor, admin owner, or community/parent link)
  return gaps.length > 0;
}

export function buildDownstreamReviewNudge(
  sourceSectionId: string,
  nextMatrix: LFAMatrix,
  context?: Record<string, any>
): {
  reviewNudge: ReviewNudge | null;
  pendingUpdates: Record<string, PendingReviewItem>;
} {
  const candidates = DOWNSTREAM_CASCADE[sourceSectionId] || [];
  const populated = candidates.filter((id) => {
    if (!sectionHasContent(id, nextMatrix, context)) return false;
    if (id === 'section-stakeholders') {
      return isStakeholderReviewNecessary(nextMatrix, context);
    }
    return true;
  });

  if (populated.length === 0) {
    return { reviewNudge: null, pendingUpdates: {} };
  }

  const sourceLabel = SECTION_LABELS[sourceSectionId] || 'this section';
  const affectedSections = populated.map((id) => ({
    id,
    label: SECTION_LABELS[id] || id,
  }));

  const namesList =
    affectedSections.length === 1
      ? affectedSections[0].label
      : `${affectedSections
          .slice(0, -1)
          .map((s) => s.label)
          .join(', ')}, and ${affectedSections[affectedSections.length - 1].label}`;

  const message = `Thanks — that's updated. These are the things we need to think about next:`;

  const now = Date.now();
  const pendingUpdates: Record<string, PendingReviewItem> = {};
  affectedSections.forEach((sec) => {
    pendingUpdates[sec.id] = {
      sourceSectionId,
      sourceSectionLabel: sourceLabel,
      reason: `${sourceLabel} was updated — review for alignment.`,
      timestamp: now,
    };
  });

  return {
    reviewNudge: {
      sourceSectionId,
      sourceSectionLabel: sourceLabel,
      affectedSections,
      message,
    },
    pendingUpdates,
  };
}

export function formatAmendmentReviewNote(reviewNudge: ReviewNudge | null | undefined): string {
  if (!reviewNudge || reviewNudge.affectedSections.length === 0) return '';
  const list = reviewNudge.affectedSections.map((s) => `• **${s.label}**`).join('\n');
  return `\n\nThanks — that's updated. These are the things we need to think about next:\n${list}`;
}

const SECTION_ORDER = [
  'section-challenges',
  'section-impact',
  'section-stakeholders',
  'section-outcomes',
  'section-activities',
  'section-outputs',
  'section-inputs',
];

/**
 * Lists every section still awaiting review, so the chat message mirrors the
 * amber highlights on the right panel. Stays until the user clears it
 * (Fix all with AI / Dismiss / Reviewed).
 */
export function formatPendingReviewNote(pending: Record<string, PendingReviewItem> | undefined): string {
  const keys = Object.keys(pending || {});
  if (keys.length === 0) return '';
  const ordered = [...keys].sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a);
    const ib = SECTION_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const list = ordered.map((id) => `• **${SECTION_LABELS[id] || id}**`).join('\n');
  return `\n\nThanks — that's updated. These are the things we need to think about next:\n${list}`;
}

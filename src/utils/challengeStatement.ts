import { SourceCitation } from '../types/chat';
import { getDefaultSources } from './sourceCitations';

export interface ChallengeDraftResult {
  challengeStatement: string;
  evidenceRows: Array<{
    evidence: string;
    source: string;
    classification: string;
  }>;
  toVerify: string[];
  exploreAreas: string[];
  sources: SourceCitation[];
}

export interface OptionalProbe {
  question: string;
  quickReplies: string[];
}

/**
 * Determines whether an optional probe would add meaningful value (Section 3.2, 3.3, 3.6)
 * and respects the Core Product Rule allowance (Section 2.1).
 */
export function selectOptionalChallengeProbe(
  problemText: string,
  stateName: string,
  probesAskedSoFar: number,
  maxOptionalProbes: number,
  priorAnswers: string[] = []
): OptionalProbe | null {
  if (probesAskedSoFar >= maxOptionalProbes) return null;

  const combined = [problemText, ...priorAnswers].join(' ').toLowerCase();

  // If user already provided a detailed analysis (contributing factors + observations/data), skip probing
  const hasFactors =
    combined.includes('because') ||
    combined.includes('due to') ||
    combined.includes('lack of') ||
    combined.includes('limited ') ||
    combined.includes('inadequate') ||
    combined.includes('struggle') ||
    combined.includes('factor') ||
    combined.includes('observation');

  const hasChildLink =
    /\b(child|children|student|students|learner|learners|pupil|grade\s*\d|class\s*\d|reading|numeracy|math|literacy|learning|attendance|dropout)\b/i.test(
      combined
    );

  // 1. Broad / ambiguous concern -> clarify nature of the problem
  if (
    probesAskedSoFar === 0 &&
    /\b(holistic development|quality education|improve education|school improvement|learning outcomes)\b/i.test(
      problemText
    ) &&
    priorAnswers.length === 0
  ) {
    return {
      question: `Which specific aspect of this challenge in **${stateName}** are you most focused on addressing? *(For example: foundational reading/math, classroom engagement, student attendance, or life skills — or you can skip and draft now.)*`,
      quickReplies: [
        'Foundational literacy & numeracy',
        'Classroom engagement & pedagogy',
        'Attendance & retention',
        'Skip and draft now',
      ],
    };
  }

  // 2. Articulated at teacher/parent/school/system level without explicit child-level connection (§3.3)
  if (!hasChildLink && probesAskedSoFar === 0) {
    return {
      question: `Have you observed how this affects children's learning or classroom experiences in **${stateName}**? *(You can share your observations, or skip to draft the challenge statement.)*`,
      quickReplies: [
        'Yes, it affects classroom learning',
        'We have not assessed child-level impact yet',
        'Skip and draft now',
      ],
    };
  }

  // 3. Contributing factors not yet explored
  if (!hasFactors && probesAskedSoFar < maxOptionalProbes) {
    return {
      question: `What factors or school/classroom conditions do you think are contributing most to this challenge in **${stateName}**? *(For example: teaching practices, availability of learning materials, or mentoring support — or skip to draft now.)*`,
      quickReplies: [
        'Limited academic mentoring & teacher support',
        'Lack of contextual learning materials',
        'Irregular attendance & home factors',
        'Skip and draft now',
      ],
    };
  }

  return null;
}

/**
 * Generates a structured, evidence-informed Challenge Statement draft following
 * Section 4 (Evidence classification & To verify) and Section 6 (Synthesis & proportionality).
 */
export function synthesizeChallengeDraft(params: {
  initialProblem: string;
  stateName: string;
  probeAnswers?: string[];
  explorationNotes?: string[];
}): ChallengeDraftResult {
  const { initialProblem, stateName, probeAnswers = [], explorationNotes = [] } = params;
  const cleanProblem = initialProblem.trim().replace(/\s+/g, ' ');
  const allNotes = [...probeAnswers, ...explorationNotes]
    .map((n) => n.trim())
    .filter((n) => n && !/^skip\b/i.test(n) && !/^draft now$/i.test(n));

  const combinedLower = [cleanProblem, ...allNotes].join(' ').toLowerCase();

  // Identify setting & population cues without inventing unstated specifics
  const isAnganwadi = /\b(anganwadi|ecce|pre-?school|balvatika)\b/i.test(combinedLower);
  const isSecondary = /\b(secondary|grade\s*(8|9|10|11|12)|high school|adolescent)\b/i.test(combinedLower);
  const settingPhrase = isAnganwadi
    ? `Anganwadi centres in ${stateName}`
    : isSecondary
    ? `secondary schools in ${stateName}`
    : /\bgovernment school/i.test(combinedLower)
    ? `government schools in ${stateName}`
    : `schools in ${stateName}`;

  // Detect theme for contextual evidence matching (Section 4.2 & 4.3)
  const isFLN = /\b(fln|literacy|reading|numeracy|math|arithmetic|phonics|grade\s*[1-5])\b/i.test(combinedLower);
  const isRetention = /\b(dropout|retention|attendance|migration|absent)\b/i.test(combinedLower);
  const isLeadership = /\b(headmaster|head teacher|principal|leadership|mentoring|crp|arp|observation)\b/i.test(
    combinedLower
  );

  // Build proportionate Challenge Statement (concise when info is limited, richer when notes are provided)
  const sentences: string[] = [];

  // Core statement preserving user's focus and geography
  if (cleanProblem.toLowerCase().includes(stateName.toLowerCase())) {
    sentences.push(cleanProblem.endsWith('.') ? cleanProblem : `${cleanProblem}.`);
  } else {
    const trimmed = cleanProblem.replace(/\.$/, '');
    sentences.push(`${trimmed} across ${settingPhrase}.`);
  }

  // Incorporate user-provided observations / contributing factors without claiming unverified causality
  if (allNotes.length > 0) {
    const formattedNotes = allNotes
      .map((n) => n.replace(/\.$/, ''))
      .join('; ');
    sentences.push(
      `Programme observations indicate the following contributing conditions: ${formattedNotes}.`
    );
  }

  // Add broader contextual evidence (clearly labelled as state-level context, never invented local data)
  const evidenceRows: ChallengeDraftResult['evidenceRows'] = [
    {
      evidence: cleanProblem,
      source: 'Programme designer input',
      classification: 'Programme-specific observation',
    },
  ];

  allNotes.forEach((note) => {
    evidenceRows.push({
      evidence: note,
      source: 'Programme designer observation',
      classification: 'Programme-specific observation',
    });
  });

  const toVerify: string[] = [];

  if (isFLN) {
    sentences.push(
      `Broader state-level assessment evidence (ASER / PARAKH) highlights persistent foundational learning gaps in ${stateName}, though school-level baseline data within the programme's specific geography requires verification.`
    );
    evidenceRows.push({
      evidence: `State-level foundational reading and arithmetic competency gaps in ${stateName}`,
      source: 'ASER 2024 / PARAKH Rashtriya Sarvekshan (State-level context)',
      classification: 'Broader contextual evidence — state level',
    });
    toVerify.push(`Baseline foundational learning levels among students in the identified ${settingPhrase}.`);
  } else if (isRetention) {
    sentences.push(
      `State administrative data (UDISE+) provides broader context on transition and retention patterns in ${stateName}, while local attendance and dropout drivers in the target schools require further verification.`
    );
    evidenceRows.push({
      evidence: `State-level enrolment, retention and transition indicators in ${stateName}`,
      source: 'UDISE+ (State-level administrative context)',
      classification: 'Broader contextual evidence — state level',
    });
    toVerify.push(`Current attendance and dropout patterns in the identified ${settingPhrase}.`);
  } else if (isLeadership) {
    evidenceRows.push({
      evidence: `Institutional mentoring and school leadership support structures in ${stateName}`,
      source: 'Samagra Shiksha / State institutional context',
      classification: 'Broader contextual evidence — state level',
    });
    toVerify.push(`Current frequency and quality of classroom observations and mentoring in the target ${settingPhrase}.`);
  } else if (isAnganwadi) {
    evidenceRows.push({
      evidence: `ECCE service coverage and play-based learning expectations under Aadharshila`,
      source: 'MWCD Annual Report / Aadharshila Framework',
      classification: 'Broader contextual evidence — normative & state context',
    });
    toVerify.push(`Extent of play-based learning practices and developmental outcomes in the identified Anganwadi centres.`);
  } else {
    toVerify.push(`Extent and baseline evidence of the challenge across the identified ${settingPhrase}.`);
  }

  if (allNotes.length === 0) {
    toVerify.push(`Key contributing factors and how the challenge manifests for intended beneficiaries.`);
  }

  const exploreAreas = [
    'Contributing factors & classroom/school conditions',
    'How different stakeholders experience this challenge',
    'Existing strengths or schools where this is less evident',
  ];

  const themeLabel = isFLN
    ? 'Foundational Literacy & Numeracy'
    : isRetention
    ? 'Retention & Attendance'
    : isLeadership
    ? 'Instructional Leadership'
    : 'Education Programme Design';

  return {
    challengeStatement: sentences.join(' '),
    evidenceRows,
    toVerify,
    exploreAreas,
    sources: getDefaultSources(stateName, themeLabel),
  };
}

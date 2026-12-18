import { detectStateInText } from './contextProbing';

export const OFF_TOPIC_COMPANION_REPLY =
  "I'm your Program Design Companion, and I'm best equipped to help with program design-related topics. Could we bring the conversation back to program designing?";

/**
 * Commands and quick replies the app itself sends, or the user taps.
 * These must never be caught by the off-topic guard.
 */
const CONTROL_OR_REPLY =
  /^(accept(\s*&\s*continue)?|continue|proceed|next|done|edit|edit impact( statements?| indicators?)?|skip( and draft now)?|draft now|draft updated statement|start a new session|start over|reviewed|keep|keep these|looks good|no|yes|ok|okay|thanks|thank you|cancel|stop|go back|select all|skip)(?![\w])/i;

/**
 * Any programme-design / education / social-sector vocabulary means the message
 * is on-topic and must go through the normal flow.
 */
const PROGRAM_DESIGN_TERMS = new RegExp(
  '\\b(' +
    [
      // Programme design & LFA vocabulary
      'program', 'programs', 'programme', 'programmes', 'project', 'projects', 'intervention', 'interventions',
      'initiative', 'design', 'designing', 'framework', 'frameworks', 'logframe', 'lfa', 'matrix', 'matrices',
      'challenge', 'impact', 'outcome', 'outcomes', 'output', 'outputs', 'activity', 'activities',
      'input', 'inputs', 'resource', 'resources', 'stakeholder', 'stakeholders', 'actor', 'actors', 'persona', 'personas',
      'indicator', 'indicators', 'goal', 'goals', 'objective', 'objectives', 'target', 'targets', 'milestone', 'milestones',
      'beneficiary', 'beneficiaries', 'workstream', 'workstreams', 'grounding', 'grounded',
      'monitoring', 'evaluation', 'survey', 'surveys', 'baseline', 'endline', 'report', 'reports', 'reporting',
      'budget', 'budgets', 'funding', 'donor', 'donors', 'implementation', 'scale', 'coverage', 'quality', 'delivery',
      'assumption', 'assumptions', 'risk', 'risks', 'verification', 'verify', 'align', 'review', 'audit',
      'regenerate', 'refine', 'refinement', 'update', 'edit', 'draft', 'suggest', 'suggestion', 'suggestions',
      'add', 'remove', 'delete', 'replace', 'change', 'keep', 'session',
      // Education & social sector vocabulary
      'school', 'schools', 'schooling', 'student', 'students', 'learner', 'learners', 'child', 'children',
      'teacher', 'teachers', 'classroom', 'classrooms', 'education', 'educational', 'literacy', 'numeracy',
      'learn', 'learns', 'learning', 'teach', 'teaching', 'curriculum', 'curricula', 'pedagogy', 'pedagogical',
      'enrol', 'enrols', 'enrolment', 'enrollment', 'enrolled', 'attend', 'attendance', 'dropout', 'dropouts',
      'retention', 'read', 'reads', 'reading', 'fluency', 'fluent', 'comprehension', 'comprehend',
      'math', 'maths', 'mathematics', 'mathematical', 'grade', 'grades', 'assessment', 'assessments',
      'exam', 'exams', 'tlm', 'anganwadi', 'lesson', 'lessons', 'textbook', 'textbooks', 'library',
      'coaching', 'mentor', 'mentoring', 'mentors', 'supervision',
      'health', 'nutrition', 'sanitation', 'hygiene', 'water', 'wash', 'welfare', 'wellbeing', 'well-being',
      'women', 'woman', 'girl', 'girls', 'boys', 'youth', 'adolescent', 'adolescents', 'family', 'families',
      'parent', 'parents', 'community', 'communities', 'village', 'villages', 'district', 'districts',
      'block', 'blocks', 'cluster', 'clusters', 'government', 'scheme', 'schemes', 'ngo', 'policy', 'policies',
      'training', 'capacity', 'awareness', 'livelihood', 'livelihoods', 'income', 'poverty', 'agriculture',
      'farmer', 'farmers', 'employment', 'skill', 'skills', 'migration', 'disability', 'safety', 'protection',
      'rights', 'service', 'services', 'access', 'equity', 'inclusion', 'gender', 'rural', 'urban',
      'smc', 'crp', 'crps', 'arp', 'arps', 'scert', 'brc', 'brcs', 'crc', 'crcs',
      'fln', 'nipun', 'aser', 'rte', 'ecce', 'sdg', 'sdgs', 'kpi', 'kpis',
      // Measurement
      'percentage', 'percent', 'benchmark', 'benchmarks', 'rate', 'rates', 'ratio',
    ].join('|') +
    ')\\b',
  'i'
);

/** Pure greetings / small talk */
const SMALL_TALK =
  /^(hi+|hey+|hello+|yo+|hola|namaste|good\s+(morning|afternoon|evening|night|day)|how\s+(are\s+you|is\s+it\s+going|do\s+you\s+do)|how'?s\s+it\s+going|what'?s\s+up|whats\s+up|sup|thanks+|thank\s+you|bye|goodbye|see\s+you|lol|lmao|haha+|hehe+|who\s+are\s+you|what\s+are\s+you|what\s+is\s+your\s+name|what\s+can\s+you\s+do|are\s+you\s+(there|awake|real|a\s+bot|human))\b/i;

/** Clearly unrelated topics (checked only when there is no domain vocabulary). */
const UNRELATED_TOPIC =
  /\b(weather|forecast|temperature|joke|jokes|meme|memes|movie|movies|film|films|cinema|song|songs|music|lyrics|sing|dance|cricket|football|soccer|hockey|tennis|ipl|chess|ludo|recipe|recipes|pizza|burger|restaurant|hotel|flights?|holiday|tourist|tourism|shopping|amazon|flipkart|bitcoin|crypto|forex|gambling|casino|lottery|horoscope|astrology|zodiac|dating|girlfriend|boyfriend|wedding|gossip|celebrity|bollywood|hollywood|instagram|whatsapp|facebook|twitter|tiktok|snapchat|youtube|netflix|poetry|poem|poems|birthday|fashion|haircut|weight\s+loss|capital\s+of|chief\s+minister|prime\s+minister|president|population\s+of|elections?|politics|political|religion|movie\s+star)\b/i;

/** Keyboard mash (e.g. "asdkjhqwe") — long consonant runs. */
const GIBBERISH = /[bcdfghjklmnpqrstvwxyz]{4,}/i;

/** Words that show the message is still about this conversation/app. */
const CONVERSATIONAL_REFERENCE =
  /\b(this|that|these|those|you|your|yours|we|our|us|me|my|please|explain|mean|means|more|again|here|there|section|panel|right|left)\b/i;

/**
 * True when a chat message clearly drifts away from programme design, so the
 * companion can gently steer the user back instead of treating the message as
 * an instruction, a state name, or an impact statement.
 *
 * Conservative by design: anything with programme-design / education /
 * social-sector vocabulary, a geographic state, a numeric answer, or an app
 * control word is treated as on-topic.
 */
export function isOffTopicMessage(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();

  // App-generated prompts and control replies always flow normally.
  if (CONTROL_OR_REPLY.test(lower)) return false;
  if (/^(please\s+)?(review|align|suggest|regenerate|perform|edit|update|add|remove|delete|change|replace)\b/i.test(lower)) {
    return false;
  }

  // Domain vocabulary always wins: the message is about programme design.
  if (PROGRAM_DESIGN_TERMS.test(lower)) return false;

  // Bare numeric answers (e.g. "45", "60%").
  if (/^[\d\s.,%/+-]+$/.test(clean)) return false;

  // Character-level gibberish / keyboard mash.
  if (GIBBERISH.test(clean)) return true;

  // Clearly unrelated topics.
  if (UNRELATED_TOPIC.test(lower)) return true;

  // Greetings and small talk.
  if (SMALL_TALK.test(lower)) return true;

  // A named state / national scope (Rajasthan, India / Nationwide…).
  if (detectStateInText(clean)) return false;

  // Any other question to the assistant that is not about this conversation.
  const words = clean.split(/\s+/).length;
  const looksLikeQuestion =
    /\?\s*$/.test(clean) ||
    /^(what|who|where|when|why|how|which|is|are|do|does|did|can|could|will|would|should|tell me|write|sing|play|give me)\b/i.test(lower);
  if (looksLikeQuestion && words >= 2 && !CONVERSATIONAL_REFERENCE.test(lower)) return true;

  return false;
}

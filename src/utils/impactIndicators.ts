/**
 * Impact & Impact Indicators synthesis and probing helpers, aligned with the
 * PDC Impact & Impact Indicators specification (Sections 1.4, 2.4–2.7, 3.2–3.7).
 */

export interface ImpactProbeResult {
  questions: string[];
  quickReplies: string[];
}

export interface SynthesizedImpactItem {
  statement: string;
  indicators: string[];
  domain: 'Enrolment' | 'Retention' | 'Learning' | 'Aspirations' | 'Well-being' | 'Systemic';
}

export interface SynthesizedImpactDraft {
  items: SynthesizedImpactItem[];
  combinedStatements: string;
  combinedIndicators: string;
  note?: string;
}

/**
 * Generates at most 1 round of 1–3 optional probing questions (§2.5, §3.2)
 * when the user's intended impact is unsure, too narrow, broad, or institutional-only.
 * Returns null if the user's input is already clear enough to draft directly.
 */
export function selectImpactProbes(
  userText: string,
  challengeText: string,
  stateName: string
): ImpactProbeResult | null {
  const clean = userText.trim();
  const lower = clean.toLowerCase();
  const challengeLower = (challengeText || '').toLowerCase();
  const wordCount = clean ? clean.split(/\s+/).length : 0;

  // Explicit skip -> draft immediately without probing
  if (!clean || /^(skip|draft now|skip and draft now)/i.test(lower)) {
    return null;
  }

  // 0. Off-topic / unrelated input (or a question back to us) -> ask for the
  //    intended impact instead of drafting from unrelated text.
  const EDUCATION_TERMS =
    /\b(student|students|child|children|learner|learners|youth|adolescent|adolescents|read|reads|reading|literacy|numeracy|math|maths|mathematics|arithmetic|number|learn|learns|learning|school|schools|schooling|teacher|teachers|classroom|classrooms|grade|grades|education|educational|attendance|retention|migration|dropout|enrol|enrolment|enrollment|comprehension|fluency|phonics|writing|competenc|competencies|competency|curricul|curriculum|exam|exams|assessment|assessments|skill|skills|pedagog|mentor|mentoring|coaching|wellbeing|well-being|transition|instruction|teaching|lesson|lessons|textbook|textbooks|tlm|anganwadi|literate|illiterate)\b/i;
  const looksLikeQuestion =
    /\?\s*$/.test(clean) ||
    /^(what|why|how|when|which|who|whose|can you|could you|would you|should i|is it|are there|do you|tell me)\b/i.test(lower);

  if (looksLikeQuestion || !EDUCATION_TERMS.test(lower)) {
    return {
      questions: [
        `That seems to sit outside the intended impact for **${stateName}**. In a sentence or two, what should be different for students, teachers or schools once this programme succeeds?`,
      ],
      quickReplies: [
        'Students build grade-appropriate foundational literacy & numeracy',
        'Students attend regularly and stay in school',
        'Skip and draft now',
      ],
    };
  }

  // Long well-articulated statements (>= 10 words, already student/competency grounded) do not need probing
  const isWellArticulated =
    wordCount >= 10 &&
    /\b(student|students|child|children|learner|learners|youth|institutions)\b/i.test(lower) &&
    !/\b(not sure|unsure|help me|better learning|learn better|quality education)\b/i.test(lower);
  if (isWellArticulated) {
    return null;
  }

  // 1. User is unsure
  if (/\b(not sure|unsure|don't know|dont know|help me|suggest|no idea)\b/i.test(lower)) {
    const suggestions: string[] = [];
    if (/read|literacy|math|numeracy|fln|learning/i.test(challengeLower)) {
      suggestions.push('Students demonstrate improved foundational literacy and numeracy competencies');
    }
    if (/attendance|dropout|retention|migration/i.test(challengeLower)) {
      suggestions.push('Students experience sustained educational continuity and transition across grades');
    }
    if (/career|aspiration|secondary/i.test(challengeLower)) {
      suggestions.push('Adolescents develop career awareness and make informed educational pathway decisions');
    }
    if (suggestions.length === 0) {
      suggestions.push('Students demonstrate improved grade-appropriate learning and engagement');
    }
    return {
      questions: [
        `Based on your challenge in **${stateName}**, here are directions you might consider:\n${suggestions.map((s) => `- *${s}*`).join('\n')}\n\nWhich long-term change resonates most, or what else would you like children to experience over 1–3 years?`,
      ],
      quickReplies: [...suggestions.slice(0, 2), 'Skip and draft now'],
    };
  }

  // 2. Very narrow / immediate task or activity-level input (§2.5.A, §3.3)
  if (
    userText.split(/\s+/).length <= 12 &&
    /\b(spell|training|workshop|meeting|distribute|kits|books|observation)\b/i.test(lower) &&
    !/\b(long-term|competenc|fluency|comprehension|retention|well-being|aspiration|ready)\b/i.test(lower)
  ) {
    return {
      questions: [
        'Over a longer period (1–3 years), what larger capability or experience should this contribute towards for children or students?',
      ],
      quickReplies: [
        'Improved foundational literacy and written expression',
        'Improved conceptual understanding and application',
        'Skip and draft now',
      ],
    };
  }

  // 3. Broad aspiration ("learn better", "21st century skills", "holistic")
  if (
    userText.split(/\s+/).length <= 10 &&
    /\b(learn better|better learning|holistic|21st[- ]century|quality education|improve education)\b/i.test(lower)
  ) {
    return {
      questions: [
        'Which specific aspects of this change are most important for your programme (for example: foundational literacy/numeracy, critical thinking, socio-emotional well-being, or retention)?',
      ],
      quickReplies: [
        'Foundational literacy & numeracy',
        'Critical thinking, collaboration & communication',
        'Safety, belonging & student well-being',
        'Skip and draft now',
      ],
    };
  }

  // 4. Institutional / systemic level without explicit student-level connection (§2.5.E)
  if (
    /\b(district|block|school|anganwadi|system|officials|diet|scert|teacher)\b/i.test(lower) &&
    !/\b(child|children|student|students|learner|learners|youth)\b/i.test(lower)
  ) {
    return {
      questions: [
        'If these institutions or stakeholders build those capabilities, what would you ultimately want to become different for children and students?',
        'Or would you prefer to keep the intended impact at the institutional/systemic level?',
      ],
      quickReplies: [
        'Improved student learning and classroom experiences',
        'Keep impact at the institutional/systemic level',
        'Skip and draft now',
      ],
    };
  }

  // 5. Short or generic/vague statement (e.g. "improve reading", "better outcomes", "student growth")
  if (wordCount <= 8) {
    if (/\b(read|literacy|fln|fluency|comprehension|phonics|language|writing)\b/i.test(lower)) {
      return {
        questions: [
          `To sharpen your intended **Impact Statement** in **${stateName}**: what specific literacy shift should students demonstrate over 1–3 years (e.g., decoding & oral fluency, comprehension, or transitioning out of non-reader status), and for which grade levels?`,
        ],
        quickReplies: [
          'Students develop grade-appropriate reading fluency & comprehension (Grades 2–3)',
          'Non-readers transition to reading simple connected texts independently',
          'Students build lasting reading confidence & classroom engagement',
          'Skip and draft now',
        ],
      };
    }

    if (/\b(math|numeracy|arithmetic|number|stem|science)\b/i.test(lower)) {
      return {
        questions: [
          `To sharpen your intended **Impact Statement** in **${stateName}**: what core numeracy competency should students apply confidently (e.g., foundational operations, number sense, or real-world problem solving), and across which grades?`,
        ],
        quickReplies: [
          'Students master foundational numeracy & number sense benchmarks',
          'Students apply mathematical reasoning to everyday problems',
          'Skip and draft now',
        ],
      };
    }

    if (/\b(attendance|dropout|retention|migration|enrol|schooling)\b/i.test(lower)) {
      return {
        questions: [
          `To make this retention/continuity impact concrete in **${stateName}**: which student group is most at risk and what longer-term educational transition or continuity milestone should improve?`,
        ],
        quickReplies: [
          'Migrant and at-risk students maintain regular attendance across terms',
          'Students transition smoothly from primary to upper-primary grades',
          'Skip and draft now',
        ],
      };
    }

    return {
      questions: [
        `Could you elaborate slightly on what long-term change (1–3 years) you want students in **${stateName}** to experience — for example, which specific competencies, behaviours, or student outcomes matter most?`,
      ],
      quickReplies: [
        'Foundational literacy & numeracy competencies',
        'Regular attendance & educational continuity',
        'Classroom engagement, agency & well-being',
        'Skip and draft now',
      ],
    };
  }

  return null;
}

/**
 * Generates 1–3 refined Impact Statements and 1–2 non-hallucinated Impact Indicators
 * per statement (§3.4–3.7: varied measurement units, no invented % targets or timelines).
 */
export function synthesizeImpactAndIndicators(
  userText: string,
  challengeText: string,
  stateName: string = 'the target state',
  probeAnswers: string[] = []
): SynthesizedImpactDraft {
  const cleanNotes = [userText, ...probeAnswers]
    .map((s) => s.trim())
    .filter((s) => s && !/^skip\b/i.test(s) && !/^draft now$/i.test(s));

  const combined = `${challengeText} ${cleanNotes.join(' ')}`.toLowerCase();
  const stateLabel = stateName && stateName !== 'your state' ? stateName : 'the programme geography';

  const items: SynthesizedImpactItem[] = [];

  const wantsInstitutional = /keep impact at the institutional|systemic level/i.test(combined);
  const hasLiteracy = /\b(read|literacy|fln|fluency|comprehension|phonics|decoding|language|written|spelling)\b/i.test(combined);
  const hasNumeracy = /\b(math|numeracy|arithmetic|number|measurement|stem|science|problem-solving)\b/i.test(combined);
  const hasRetention = /\b(retention|dropout|attendance|migration|absent|transition|continuity|completion)\b/i.test(combined);
  const hasEnrolment = /\b(enrol|out-of-school|access to education|re-enrol|first-time)\b/i.test(combined);
  const hasAspirations = /\b(career|aspiration|pathway|future|agency|decision-making|vocational)\b/i.test(combined);
  const hasWellBeing = /\b(well-being|wellbeing|safety|belonging|bullying|socio-emotional|dignity|inclusion)\b/i.test(combined);
  const has21stCentury = /\b(21st[- ]century|creativity|critical thinking|collaboration|communication|curiosity)\b/i.test(combined);
  const hasECCE = /\b(anganwadi|ecce|pre-?school|school readiness|early childhood|play-based)\b/i.test(combined);

  if (wantsInstitutional) {
    items.push({
      domain: 'Systemic',
      statement: `Educational institutions in ${stateLabel} independently identify implementation gaps and sustain evidence-informed academic support practices.`,
      indicators: [
        'Progression of participating institutions across defined institutional improvement maturity levels.',
        'Proportion of targeted improvement practices sustained through public system processes over a defined period.',
      ],
    });
  } else {
    if (hasECCE) {
      items.push({
        domain: 'Learning',
        statement: `Children in ${stateLabel} develop age-appropriate early language, pre-numeracy, cognitive, and socio-emotional foundations for school readiness.`,
        indicators: [
          'Proportion of children meeting defined school-readiness benchmarks across developmental domains.',
          'Change in average early language and pre-numeracy development scores between baseline and endline.',
        ],
      });
    }

    if (hasLiteracy || hasNumeracy) {
      if (hasLiteracy && hasNumeracy) {
        items.push({
          domain: 'Learning',
          statement: `Students in ${stateLabel} demonstrate improved foundational literacy and numeracy competencies and apply them with confidence.`,
          indicators: [
            'Change in average grade-appropriate literacy and numeracy competency scores between baseline and endline, assessed separately.',
            'Percentage-point reduction in students performing below defined foundational learning benchmarks.',
          ],
        });
      } else if (hasLiteracy) {
        items.push({
          domain: 'Learning',
          statement: `Students in ${stateLabel} develop grade-appropriate reading fluency, comprehension, and written expression competencies.`,
          indicators: [
            'Average number of words read correctly per minute on comparable grade-appropriate passages.',
            'Percentage-point increase in students meeting defined reading comprehension benchmarks.',
          ],
        });
      } else {
        items.push({
          domain: 'Learning',
          statement: `Students in ${stateLabel} demonstrate improved mathematical understanding, procedural fluency, and contextual problem-solving.`,
          indicators: [
            'Change in average mathematical competency scores across conceptual understanding and application.',
            'Distribution of students across defined mathematical reasoning proficiency levels.',
          ],
        });
      }
    }

    if (has21stCentury && items.length < 3) {
      items.push({
        domain: 'Learning',
        statement: `Students in ${stateLabel} develop transferable 21st-century competencies including critical thinking, creativity, communication, and collaboration.`,
        indicators: [
          'Change in average competency scores across creativity, critical thinking, communication, and collaboration, assessed and reported separately.',
        ],
      });
    }

    if (hasEnrolment && items.length < 3) {
      items.push({
        domain: 'Enrolment',
        statement: `Previously excluded or out-of-school children in ${stateLabel} gain sustained access to age-appropriate formal education.`,
        indicators: [
          'Number and proportion of identified out-of-school children re-enrolled in age-appropriate grades.',
        ],
      });
    }

    if (hasRetention && items.length < 3) {
      items.push({
        domain: 'Retention',
        statement: `Students in ${stateLabel} remain connected to schooling, attend regularly, and successfully transition across educational stages.`,
        indicators: [
          'Average student attendance rate during the academic year.',
          'Percentage-point reduction in the proportion of chronically absent or dropping-out students.',
        ],
      });
    }

    if (hasAspirations && items.length < 3) {
      items.push({
        domain: 'Aspirations',
        statement: `Students in ${stateLabel} demonstrate improved career awareness, self-understanding, and ability to make informed educational and career decisions.`,
        indicators: [
          'Change in average competency scores across career awareness, self-understanding, and informed decision-making.',
          'Proportion of students developing feasible educational or career pathway plans.',
        ],
      });
    }

    if (hasWellBeing && items.length < 3) {
      items.push({
        domain: 'Well-being',
        statement: `Students in ${stateLabel} experience educational spaces as safe, inclusive, supportive environments that foster belonging and socio-emotional well-being.`,
        indicators: [
          'Change in average student-reported well-being scores across safety, belonging, and supportive relationships.',
        ],
      });
    }
  }

  // Fallback: preserve user's own articulation with non-hallucinated indicators
  if (items.length === 0) {
    const rawLines = cleanNotes.length > 0
      ? cleanNotes[0]
          .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
          .map((s) => s.trim().replace(/^[-*•\d.]+\s*/, ''))
          .filter(Boolean)
          .slice(0, 3)
      : [`Students in ${stateLabel} demonstrate sustained improvements in learning and educational experiences.`];

    rawLines.forEach((stmt) => {
      items.push({
        domain: 'Learning',
        statement: stmt.endsWith('.') ? stmt : `${stmt}.`,
        indicators: [
          'Change in average target competency scores between baseline and endline.',
          'Distribution of students across defined proficiency levels on comparable assessments.',
        ],
      });
    });
  }

  const finalItems = items.slice(0, 3);
  return {
    items: finalItems,
    combinedStatements: finalItems.map((i) => i.statement).join('\n\n'),
    combinedIndicators: finalItems.flatMap((i) => i.indicators).join('\n'),
  };
}

/**
 * Generates tailored, non-hallucinated Impact Indicator options (1–2 per statement
 * plus relevant alternatives) for the interactive ImpactIndicatorsCard.
 */
export function generateImpactIndicatorOptions(
  impactStatements: string[],
  stateName: string = 'the target state',
  challengeStatement: string = ''
): string[] {
  const synth = synthesizeImpactAndIndicators(
    impactStatements.join(' '),
    challengeStatement,
    stateName
  );
  const options = synth.items.flatMap((i) => i.indicators);

  const fallbackPool = [
    'Change in average grade-appropriate competency scores between baseline and endline.',
    'Proportion of students meeting defined, relevant proficiency benchmarks.',
    'Percentage-point reduction in disparities across identified student groups.',
    'Distribution of students across beginner, emerging, developing, and proficient competency levels.',
  ];

  for (const item of fallbackPool) {
    if (options.length >= 4) break;
    if (!options.includes(item)) options.push(item);
  }

  return options.slice(0, 6);
}

/**
 * Generates 4–5 tailored, non-hallucinated Intended Impact Statement options
 * grounded in the Challenge Statement and geography so users can pick one or more
 * or add their own custom statements.
 */
export function generateSuggestedImpactStatements(
  challengeStatement: string = '',
  stateName: string = 'the target state'
): string[] {
  const synth = synthesizeImpactAndIndicators('', challengeStatement, stateName);
  const stateLabel = stateName && stateName !== 'your state' ? stateName : 'the programme geography';
  const lower = (challengeStatement || '').toLowerCase();

  const suggestions: string[] = synth.items.map((item) => item.statement);

  if (/\b(read|literacy|fln|fluency|comprehension|phonics|decoding|language)\b/i.test(lower)) {
    suggestions.push(
      `Previously struggling early-grade learners in ${stateLabel} transition out of non-reader status and read grade-appropriate texts with comprehension.`,
      `Primary students in ${stateLabel} build sustained confidence and active engagement in daily reading and classroom literacy tasks.`
    );
  }

  if (/\b(math|numeracy|arithmetic|number|stem)\b/i.test(lower)) {
    suggestions.push(
      `Students in ${stateLabel} apply core foundational numeracy concepts with accuracy in everyday classroom problem-solving.`
    );
  }

  if (/\b(retention|dropout|attendance|migration|absent|transition)\b/i.test(lower)) {
    suggestions.push(
      `At-risk students in ${stateLabel} maintain regular attendance and successfully transition to the next educational stage without learning loss.`
    );
  }

  const fallbacks = [
    `Students in ${stateLabel} achieve measurable, equitable gains in foundational learning competencies and classroom participation.`,
    `Vulnerable and first-generation learners in ${stateLabel} experience inclusive, supportive classrooms that bridge foundational learning gaps.`,
    `Public schools in ${stateLabel} sustain structured teaching-learning practices that translate into consistent student learning growth.`,
  ];

  for (const stmt of fallbacks) {
    if (suggestions.length >= 4) break;
    suggestions.push(stmt);
  }

  // Deduplicate cleanly while preserving insertion order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const s of suggestions) {
    const clean = s.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      unique.push(clean);
    }
  }
  return unique.slice(0, 5);
}

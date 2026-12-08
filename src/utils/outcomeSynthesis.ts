/**
 * Context-aware Outcome, Outcome Indicator, Activity, and Output synthesis
 * aligned with the PDC Outcome and Outcome Indicators specification (§1.1–1.4, §2.1).
 */

export interface SynthesizedStakeholderWorkstream {
  outcomeStatement: string;
  outcomeIndicator: string;
  meansOfVerification: string;
  activityDescription: string;
  activityMetric: string;
  outputStatement: string;
}

function detectThemePhrase(challengeText: string, impactText: string): {
  domain: 'fln' | 'stem' | 'retention' | 'career' | 'ecce' | 'general';
  practiceFocus: string;
} {
  const combined = `${challengeText} ${impactText}`.toLowerCase();
  if (/\b(anganwadi|ecce|pre-?school|balvatika|play-based|school readiness|0–3|3–6)\b/.test(combined)) {
    return { domain: 'ecce', practiceFocus: 'age-appropriate, play-based early learning' };
  }
  if (/\b(career|aspiration|pathway|vocational|secondary)\b/.test(combined)) {
    return { domain: 'career', practiceFocus: 'career readiness and pathway exploration' };
  }
  if (/\b(retention|dropout|attendance|migration|absent|transition|continuity)\b/.test(combined)) {
    return { domain: 'retention', practiceFocus: 'student attendance, continuity, and timely follow-up' };
  }
  if (/\b(stem|science|experiment|inquiry|math|numeracy)\b/.test(combined) && !/\b(reading|literacy|fln|phonics)\b/.test(combined)) {
    return { domain: 'stem', practiceFocus: 'conceptual understanding and inquiry-based instruction' };
  }
  if (/\b(fln|literacy|reading|numeracy|phonics|comprehension|arithmetic|foundational)\b/.test(combined)) {
    return { domain: 'fln', practiceFocus: 'differentiated foundational instruction' };
  }
  return { domain: 'general', practiceFocus: 'responsive, student-centred instructional practices' };
}

/**
 * Returns true if the stakeholder represents primary beneficiaries (Students/Children)
 * rather than change-agent stakeholders who demonstrate behavioural outcomes (§1.1, §1.2).
 */
export function isBeneficiaryStakeholder(role: string): boolean {
  return /^(students?|children|learners?|pupils?|children aged .*)$/i.test(role.trim());
}

/**
 * Checks whether a candidate stakeholder/actor label matches any of the
 * currently selected stakeholders in the framework.
 */
export function doesStakeholderMatch(selectedRoles: string[], candidateRole: string): boolean {
  if (!selectedRoles || selectedRoles.length === 0) return false;
  const candLower = candidateRole.toLowerCase();

  const ROLE_GROUPS: RegExp[] = [
    /\b(teacher|educator|instructor)\b/i,
    /\b(school leader|head teacher|headmaster|principal|hm|ht)\b/i,
    /\b(crp|cluster resource|crcc)\b/i,
    /\b(arp|academic resource)\b/i,
    /\b(brp|block resource|brcc)\b/i,
    /\b(beo|block education)\b/i,
    /\b(meo|mandal educational)\b/i,
    /\b(deo|district education)\b/i,
    /\b(diet)\b/i,
    /\b(scert)\b/i,
    /\b(parent|caregiver|smc|pta|community)\b/i,
    /\b(student|child|learner)\b/i,
    /\b(anganwadi|aww|awh|supervisor|cdpo)\b/i,
  ];

  return selectedRoles.some((sel) => {
    const selLower = sel.toLowerCase().trim();
    if (!selLower) return false;
    if (selLower === candLower || candLower.includes(selLower) || selLower.includes(candLower)) {
      return true;
    }
    return ROLE_GROUPS.some((rx) => rx.test(selLower) && rx.test(candLower));
  });
}

/**
 * Synthesizes an observable behavioural Outcome Statement, non-hallucinated Outcome Indicator,
 * enabling Activity, and Output for a given stakeholder, grounded in Challenge & Impact.
 */
export function synthesizeStakeholderWorkstream(
  role: string,
  challengeText: string = '',
  impactText: string = '',
  customDescription?: string
): SynthesizedStakeholderWorkstream {
  const r = role.toLowerCase();
  const { domain, practiceFocus } = detectThemePhrase(challengeText, impactText);

  // 1. Teachers / Educators
  if (/\b(teacher|educator|instructor|faculty)\b/.test(r) && !/\b(head|diet|scert|centre|center)\b/.test(r)) {
    const outcomeStatement =
      domain === 'retention'
        ? 'Teachers monitor student attendance patterns, initiate timely follow-up with families when irregular attendance emerges, and create supportive classroom environments.'
        : domain === 'career'
        ? 'Teachers integrate career exploration, self-reflection, and informed decision-making into regular pedagogical practices and provide contextual guidance to students.'
        : domain === 'stem'
        ? 'Teachers facilitate inquiry-based learning experiences that enable students to investigate problems, apply conceptual knowledge, and explore alternative solutions.'
        : 'Teachers use assessment findings and classroom observations to adapt instruction based on children’s learning levels and identified learning gaps.';

    const outcomeIndicator =
      domain === 'retention'
        ? '% of teachers initiating timely follow-up with students and families when irregular attendance patterns are identified.'
        : domain === 'career'
        ? '% of teachers observed facilitating structured career exploration and student reflection activities in classrooms.'
        : '% of teachers observed adapting classroom instruction and learning tasks based on students’ identified learning needs.';

    return {
      outcomeStatement,
      outcomeIndicator,
      meansOfVerification: 'Classroom observation records, lesson artefacts, and teacher self-reflection logs.',
      activityDescription: `Design and facilitate practice-based professional development and peer-learning circles on ${practiceFocus}.`,
      activityMetric: 'Proportion of target teachers participating in practice-based workshops and peer-learning sessions.',
      outputStatement: `Practice-based training sessions conducted and contextualised ${practiceFocus} guides shared with teachers.`,
    };
  }

  // 2. Anganwadi Workers (AWWs)
  if (/\b(anganwadi worker|aww|anganwadi helper|awh)\b/.test(r)) {
    return {
      outcomeStatement:
        'Anganwadi workers facilitate age-appropriate, play-based learning experiences responsive to children’s developmental needs and engage caregivers on early learning at home.',
      outcomeIndicator:
        '% of Anganwadi workers observed facilitating structured, play-based learning activities aligned to children’s developmental milestones.',
      meansOfVerification: 'Centre observation checklists, developmental tracking registers, and supervisor visit notes.',
      activityDescription: 'Conduct hands-on capacity building and provide play-based learning kits and caregiver engagement guides for Anganwadi workers.',
      activityMetric: 'Proportion of Anganwadi workers completing play-based ECCE orientation.',
      outputStatement: 'Play-based ECCE activity kits and caregiver engagement guides distributed across Anganwadi centres.',
    };
  }

  // 3. School Leaders / Head Teachers / Principals
  if (/\b(head teacher|headmaster|principal|school leader|vice principal|hm|ht)\b/.test(r) && !/\b(centre|center|cluster|complex)\b/.test(r)) {
    return {
      outcomeStatement:
        `School Leaders use classroom observations to identify teachers’ pedagogical support needs around ${practiceFocus}, provide actionable feedback, and follow up on agreed improvements.`,
      outcomeIndicator:
        '% of school leaders conducting regular classroom observations and providing specific, actionable pedagogical feedback to teachers.',
      meansOfVerification: 'School observation logs, academic review meeting minutes, and teacher feedback records.',
      activityDescription: `Facilitate school leadership capacity-building sessions on classroom observation, constructive feedback, and school-level academic planning for ${practiceFocus}.`,
      activityMetric: 'Proportion of school leaders completing academic leadership workshops.',
      outputStatement: 'School-level classroom observation tools and academic review trackers adopted by school leaders.',
    };
  }

  // 4. Academic Mentors (CRPs / BRPs / ARPs / Shikshak Sankul / CHTs / Supervisors)
  if (/\b(crp|brp|arp|sankul|cht|cluster|mentor|supervisor|mukhya sevika|complex)\b/.test(r)) {
    return {
      outcomeStatement:
        `${role} use school/centre visits and classroom observations to identify educators’ pedagogical support needs, provide need-based guidance, and follow up on agreed improvements.`,
      outcomeIndicator:
        `% of ${role} conducting need-based mentoring visits with documented, actionable follow-up support.`,
      meansOfVerification: 'Mentoring visit logs, observation rubrics, and cluster/sector review records.',
      activityDescription: `Equip ${role} with structured observation and mentoring tools and facilitate joint classroom demonstrations and peer-learning spaces.`,
      activityMetric: `Proportion of ${role} completing mentoring and facilitation orientation.`,
      outputStatement: `Structured mentoring guides and cluster/sector peer-learning session records maintained by ${role}.`,
    };
  }

  // 5. Block / Mandal / Project Officials (BEOs / MEOs / BPEOs / PEEOs / CDPOs)
  if (/\b(beo|meo|bpeo|peeo|aeo|cdpo|block|mandal|sub-divisional|zonal)\b/.test(r)) {
    return {
      outcomeStatement:
        `${role} use school/centre-level evidence during review meetings to identify implementation gaps, coordinate targeted academic and administrative support, and follow up on corrective actions.`,
      outcomeIndicator:
        `Proportion of block/project review meetings led by ${role} that use school-level evidence to initiate and track corrective actions.`,
      meansOfVerification: 'Block/project review meeting minutes, action-tracking registers, and administrative follow-up records.',
      activityDescription: `Facilitate workshops and provide data-driven review templates for ${role} to conduct evidence-based implementation reviews.`,
      activityMetric: `Monthly/quarterly evidence-based review meetings convened by ${role}.`,
      outputStatement: `Data-driven review dashboards and corrective-action tracking logs operationalised by ${role}.`,
    };
  }

  // 6. District Officials (DEOs / BSAs / DDEs / DPCs / DPOs)
  if (/\b(deo|bsa|dde|dpc|dpo|district|collector|magistrate)\b/.test(r) && !/\b(diet|drg)\b/.test(r)) {
    return {
      outcomeStatement:
        `${role} use evidence from schools and blocks to prioritise academic and administrative support, resolve systemic barriers, and review the effectiveness of corrective actions.`,
      outcomeIndicator:
        `Proportion of district-level planning and review decisions by ${role} informed by school/block evidence with documented follow-up.`,
      meansOfVerification: 'District review proceedings, resource allocation orders, and action-resolution logs.',
      activityDescription: `Establish district review cadences and evidence synthesis briefs to support ${role} in prioritising targeted institutional support.`,
      activityMetric: `Quarterly district-level review meetings chaired by ${role}.`,
      outputStatement: `District evidence briefs and institutional support action plans issued by ${role}.`,
    };
  }

  // 7. DIET / SCERT / DRG / SRG Faculty
  if (/\b(diet|scert|drg|srg|resource group|academic specialist)\b/.test(r)) {
    return {
      outcomeStatement:
        `${role} use field-level evidence of educators’ instructional needs to design, contextualise, and refine practice-based professional development and teaching-learning resources.`,
      outcomeIndicator:
        `% of professional development modules and academic resources developed by ${role} that incorporate field-level feedback and contextual needs.`,
      meansOfVerification: 'Training curriculum documents, resource revision logs, and participant feedback summaries.',
      activityDescription: `Support ${role} in analysing field observations and co-designing contextualised training modules and classroom resources for ${practiceFocus}.`,
      activityMetric: `Number of contextualised training modules and academic resources refined by ${role}.`,
      outputStatement: `Contextualised training curricula and teaching-learning resource packages published by ${role}.`,
    };
  }

  // 8. Parents & Caregivers
  if (/\b(parent|caregiver|guardian|family|mother)\b/.test(r)) {
    return {
      outcomeStatement:
        'Parents and caregivers engage with educators to understand their children’s learning progress and provide relevant encouragement and learning support at home.',
      outcomeIndicator:
        '% of parents and caregivers engaging in structured interactions with educators and supporting children’s learning or attendance at home.',
      meansOfVerification: 'PTM/home-visit participation logs and parent feedback surveys.',
      activityDescription: 'Strengthen existing Parent-Teacher Meetings and community interactions with simple, actionable home-support guidance.',
      activityMetric: 'Proportion of schools/centres conducting learning-focused parent interactions.',
      outputStatement: 'Simple home-support guides shared and parent-educator interaction logs maintained.',
    };
  }

  // 9. Community / SMC / PTA / Gram Panchayat
  if (/\b(smc|sdmc|pta|panchayat|shg|community|volunteer|alumni)\b/.test(r)) {
    return {
      outcomeStatement:
        `${role} use school/centre-level information to identify improvement priorities, participate in development planning, and follow up on agreed community actions.`,
      outcomeIndicator:
        `Proportion of ${role} actively participating in school/centre improvement planning and tracking agreed actions.`,
      meansOfVerification: 'Committee meeting minutes, school development plans, and community action logs.',
      activityDescription: `Orient ${role} on interpreting school/centre-level progress indicators and facilitating participatory improvement planning.`,
      activityMetric: `Proportion of ${role} participating in structured planning and review meetings.`,
      outputStatement: `Participatory school/centre improvement action plans documented by ${role}.`,
    };
  }

  // 10. Generic / Custom Stakeholder fallback
  const customContext = customDescription ? ` (${customDescription})` : '';
  return {
    outcomeStatement:
      `${role} apply role-specific practices${customContext} to support ${practiceFocus} and follow up on identified needs within their sphere of influence.`,
    outcomeIndicator:
      `% of ${role} consistently demonstrating the expected support and follow-up practices in programme reviews.`,
    meansOfVerification: 'Programme review records, observation logs, and stakeholder feedback.',
    activityDescription: `Orient and equip ${role} with clear role guides and review mechanisms to enable ${practiceFocus}.`,
    activityMetric: `Proportion of ${role} oriented and actively engaged in scheduled review routines.`,
    outputStatement: `Role-specific guidance materials and participation logs maintained for ${role}.`,
  };
}

/**
 * Generates default context-appropriate Inputs & Resources based on
 * the Challenge Statement, Impact Statement, and selected Stakeholders.
 */
export function synthesizeInputsAndResources(
  challengeText: string = '',
  impactText: string = '',
  stakeholders: string[] = []
): string[] {
  const { domain } = detectThemePhrase(challengeText, impactText);
  const rolesLower = stakeholders.join(' ').toLowerCase();

  const resources: string[] = [];

  if (domain === 'ecce') {
    resources.push(
      'Age-appropriate play-based ECCE learning & activity kits',
      'Facilitator guides aligned with Aadharshila / Navchetana frameworks',
      'Centre observation & developmental tracking checklists',
      'Caregiver home-support orientation cards'
    );
  } else if (domain === 'career') {
    resources.push(
      'Contextualised career & educational pathway exploration guides',
      'Student self-reflection workbooks and portfolio templates',
      'Teacher & mentor facilitation handbooks for career guidance',
      'District/institutional career exposure directory'
    );
  } else if (domain === 'retention') {
    resources.push(
      'Student attendance & early-warning tracking registers',
      'Family outreach & home-visit guidance guides',
      'Bridge learning and catch-up instructional materials',
      'School & block review meeting templates'
    );
  } else if (domain === 'stem') {
    resources.push(
      'Hands-on STEM activity kits and inquiry-based lesson guides',
      'Teacher professional development modules on conceptual STEM pedagogy',
      'Classroom observation rubrics and formative assessment banks'
    );
  } else if (domain === 'fln') {
    resources.push(
      'Structured foundational literacy & numeracy teacher guides',
      'Leveled student reading & numeracy practice kits',
      'Diagnostic learning-level assessment tools',
      'Classroom observation & mentoring rubrics'
    );
  } else {
    resources.push(
      'Contextualised teacher & facilitator training modules',
      'Classroom observation and academic mentoring rubrics',
      'Student learning & progress tracking tools'
    );
  }

  if (/\b(beo|meo|deo|bsa|dpo|cdpo|block|district)\b/.test(rolesLower)) {
    resources.push('Data-driven block/district review & action-tracking templates');
  }
  if (/\b(parent|smc|sdmc|pta|community|panchayat)\b/.test(rolesLower)) {
    resources.push('Community/SMC orientation briefs and PTM discussion guides');
  }

  return Array.from(new Set(resources));
}

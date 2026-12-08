/**
 * Geography- and setting-specific Stakeholder Cascade & Gap Analysis
 * aligned with Stakeholder Guidelines (§2.1–2.4, §3.1–3.5, §4.3–4.6).
 */

export interface CascadeLevel {
  id: string;
  label: string;
  stakeholders: string[];
}

export interface StakeholderGapRecommendation {
  stakeholder: string;
  functionGap: string;
  reason: string;
}

export interface ContextualStakeholderConfig {
  stateLabel: string;
  departmentLabel: string;
  themeLabel: string;
  levels: CascadeLevel[];
}

export function buildContextualStakeholderCascade(
  stateName?: string,
  challengeText: string = '',
  impactText: string = ''
): ContextualStakeholderConfig {
  const combined = `${challengeText} ${impactText}`.toLowerCase();
  const stateLabel = stateName && stateName !== 'your state' ? stateName : 'India (General)';
  const stateLower = stateLabel.toLowerCase();

  const isECCE = /\b(anganwadi|ecce|pre-?school|balvatika|0–3|3–6|early childhood|play-based)\b/i.test(combined);
  const departmentLabel = isECCE ? 'Women & Child Development (ECCE)' : 'School Education';

  const themeLabel = /\b(literacy|reading|fln|phonics)\b/i.test(combined)
    ? 'Foundational Literacy'
    : /\b(math|numeracy|arithmetic|stem)\b/i.test(combined)
    ? 'Numeracy & STEM'
    : /\b(retention|dropout|attendance|migration)\b/i.test(combined)
    ? 'Retention & Attendance'
    : isECCE
    ? 'ECCE & School Readiness'
    : /\b(career|aspiration|secondary)\b/i.test(combined)
    ? 'Career Readiness'
    : 'Programme Design';

  if (isECCE) {
    return {
      stateLabel,
      departmentLabel,
      themeLabel,
      levels: [
        {
          id: 'child',
          label: 'Child',
          stakeholders: ['Children aged 0–3 years', 'Children aged 3–6 years'],
        },
        {
          id: 'centre',
          label: 'Anganwadi / Preschool Centre',
          stakeholders: [
            'Anganwadi Worker (AWW)',
            'Anganwadi Helper (AWH)',
            'ECCE Educator / Balvatika Teacher',
          ],
        },
        {
          id: 'sector',
          label: 'Sector',
          stakeholders: ['Anganwadi Supervisor / Mukhya Sevika'],
        },
        {
          id: 'project',
          label: 'ICDS Project / Block',
          stakeholders: [
            'Child Development Project Officer (CDPO)',
            'Assistant CDPO (ACDPO)',
            'Block Education Officer (BEO)',
          ],
        },
        {
          id: 'district',
          label: 'District',
          stakeholders: [
            'District Programme Officer (DPO) / DSWO',
            'DIET Faculty / Mentors',
            'District Collector / Magistrate',
          ],
        },
        {
          id: 'state',
          label: 'State',
          stakeholders: [
            'State ICDS / WCD Officials',
            'Director / Commissioner of WCD',
            'SCERT Faculty',
          ],
        },
        {
          id: 'community',
          label: 'Community & Allied',
          stakeholders: [
            'Parents and Caregivers',
            'Mothers’ Committees / Matru Samitis',
            'Anganwadi Monitoring / Support Committees',
            'Self-Help Groups (SHGs)',
            'ASHA & ANM (Health)',
            'Gram Panchayat / Urban Local Body',
          ],
        },
      ],
    };
  }

  // School Education — adapt intermediate tiers by State/UT (§3.1)
  let clusterLevel: CascadeLevel = {
    id: 'cluster',
    label: 'Cluster',
    stakeholders: [
      'Cluster Resource Person (CRP) / CRCC',
      'School Complex Head',
    ],
  };

  let blockStakeholders = [
    'Block Resource Person (BRP) / BRCC',
    'Block Education Officer (BEO)',
  ];

  let districtStakeholders = [
    'District Education Officer (DEO)',
    'DIET Principal & Faculty',
    'District Project Coordinator (DPC) – Samagra Shiksha',
    'District Resource Group (DRG)',
  ];

  if (stateLower.includes('uttar pradesh')) {
    clusterLevel = {
      id: 'cluster',
      label: 'Sankul (School Complex)',
      stakeholders: ['Shikshak Sankul', 'Nyaya Panchayat Resource Centre (NPRC)'],
    };
    blockStakeholders = [
      'Academic Resource Person (ARP)',
      'Block Education Officer (BEO)',
    ];
    districtStakeholders = [
      'Basic Shiksha Adhikari (BSA)',
      'District Inspector of Schools (DIOS)',
      'DIET Principal & Faculty',
      'State Resource Group (SRG) Members',
    ];
  } else if (stateLower.includes('telangana') || stateLower.includes('andhra')) {
    clusterLevel = {
      id: 'cluster',
      label: 'School Complex / Cluster',
      stakeholders: ['School Complex Headmaster', 'Cluster Resource Person (CRP)'],
    };
    blockStakeholders = ['Mandal Educational Officer (MEO)'];
  } else if (stateLower.includes('punjab')) {
    clusterLevel = {
      id: 'cluster',
      label: 'Centre',
      stakeholders: ['Centre Head Teacher (CHT)'],
    };
    blockStakeholders = [
      'Block Primary Education Officer (BPEO)',
      'Block Resource Person (BRP)',
    ];
  } else if (stateLower.includes('rajasthan')) {
    clusterLevel = {
      id: 'cluster',
      label: 'Panchayat-level Education Unit',
      stakeholders: ['Panchayat Elementary Education Officer (PEEO)', 'Urban Cluster Officer (UCEEO)'],
    };
  } else if (stateLower.includes('kerala')) {
    clusterLevel = {
      id: 'cluster',
      label: 'Educational Sub-district',
      stakeholders: ['Assistant Educational Officer (AEO)', 'Block Resource Centre (BRC)'],
    };
    districtStakeholders = [
      'District Educational Officer (DEO)',
      'Deputy Director of Education (DDE)',
      'DIET Faculty',
    ];
  } else if (stateLower.includes('delhi')) {
    clusterLevel = {
      id: 'cluster',
      label: 'Zone',
      stakeholders: ['Zonal Education Officer', 'Mentor Teacher'],
    };
    districtStakeholders = [
      'Deputy Director of Education (DDE)',
      'DIET Faculty',
    ];
  } else if (stateLower.includes('meghalaya')) {
    blockStakeholders = [
      'Sub-Divisional School Education Officer (SDSEO)',
      'Block Resource Person (BRP)',
    ];
    districtStakeholders = [
      'District School Education Officer (DSEO)',
      'DIET Faculty',
    ];
  }

  return {
    stateLabel,
    departmentLabel,
    themeLabel,
    levels: [
      {
        id: 'student',
        label: 'Student',
        stakeholders: ['Students', 'Student Councils / Bal Sansad'],
      },
      {
        id: 'teacher',
        label: 'Teacher',
        stakeholders: [
          'Primary School Teachers',
          'Upper Primary / Subject Teachers',
          'Secondary / Senior Secondary Teachers',
          'Special Educators',
        ],
      },
      {
        id: 'school',
        label: 'School',
        stakeholders: [
          'Head Teachers / School Leaders / Principals',
          'Assistant Head Teacher / Vice Principal',
          'School Counsellor / Career Counsellor',
        ],
      },
      clusterLevel,
      {
        id: 'block',
        label: 'Block / Sub-district',
        stakeholders: blockStakeholders,
      },
      {
        id: 'district',
        label: 'District',
        stakeholders: districtStakeholders,
      },
      {
        id: 'state',
        label: 'State',
        stakeholders: [
          'SCERT Faculty / Academic Specialists',
          'Samagra Shiksha State Project Directorate (SPD)',
          'Directorate of School Education',
        ],
      },
      {
        id: 'community',
        label: 'Community',
        stakeholders: [
          'Parents and Caregivers',
          'School Management Committee (SMC) / SDMC',
          'Parent-Teacher Association (PTA)',
          'Gram Panchayat / Urban Local Body',
          'Self-Help Groups (SHGs) / Community Volunteers',
        ],
      },
    ],
  };
}

/**
 * Evaluates functional coverage across the selected stakeholders (§4.4–4.5)
 * and returns gap-based recommendations without modifying user selections.
 */
export function analyzeStakeholderGaps(
  selected: string[],
  config: ContextualStakeholderConfig
): StakeholderGapRecommendation[] {
  const lowerSelected = selected.map((s) => s.toLowerCase());
  const recommendations: StakeholderGapRecommendation[] = [];

  const hasImplementer = lowerSelected.some((s) =>
    /teacher|anganwadi worker|aww|educator|volunteer|parent/.test(s)
  );
  const hasSchoolLeader = lowerSelected.some((s) =>
    /head teacher|school leader|principal|hm|ht|headmaster/.test(s)
  );
  const hasAcademicMentor = lowerSelected.some((s) =>
    /crp|arp|brp|sankul|cht|supervisor|diet|scert|mentor/.test(s)
  );
  const hasAdminOwner = lowerSelected.some((s) =>
    /beo|meo|deo|bsa|dpo|cdpo|bpeo|peeo|aeo|directorate|spd/.test(s)
  );
  const hasCommunity = lowerSelected.some((s) =>
    /parent|smc|sdmc|pta|panchayat|shg|community|mother/.test(s)
  );

  const findInLevel = (levelId: string, fallback: string) =>
    config.levels.find((l) => l.id === levelId)?.stakeholders[0] || fallback;

  if (!hasImplementer) {
    const rec = findInLevel('teacher', findInLevel('centre', 'Teachers'));
    recommendations.push({
      stakeholder: rec,
      functionGap: 'Direct implementation',
      reason: 'Translates the intended change into daily classroom or centre practices.',
    });
  }

  if (!hasSchoolLeader && config.departmentLabel === 'School Education') {
    recommendations.push({
      stakeholder: 'Head Teachers / School Leaders / Principals',
      functionGap: 'Institutional leadership',
      reason: 'Creates school-level timetable space, resources, and ongoing teacher review.',
    });
  }

  if (!hasAcademicMentor) {
    const rec =
      config.levels.find((l) => l.id === 'cluster' || l.id === 'sector')?.stakeholders[0] ||
      'Cluster Resource Person (CRP) / CRCC';
    recommendations.push({
      stakeholder: rec,
      functionGap: 'Academic & technical support',
      reason: 'Provides ongoing field-based mentoring, observation, and peer-learning facilitation.',
    });
  }

  if (!hasAdminOwner) {
    const rec = findInLevel('block', findInLevel('project', 'Block Education Officer (BEO)'));
    recommendations.push({
      stakeholder: rec,
      functionGap: 'Administrative authority & reviews',
      reason: 'Supports permissions, resource allocation, and periodic review mechanisms.',
    });
  }

  if (!hasCommunity) {
    recommendations.push({
      stakeholder: 'Parents and Caregivers',
      functionGap: 'Community & household support',
      reason: 'Reinforces attendance, learning support at home, and community ownership.',
    });
  }

  return recommendations.slice(0, 3);
}

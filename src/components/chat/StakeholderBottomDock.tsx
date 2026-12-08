import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Loader2, ChevronUp, ChevronDown, UserPlus, X, Search, Sparkles, SkipForward } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { isMatchingStakeholder } from './StakeholderSelectionCard';
import { buildContextualStakeholderCascade, analyzeStakeholderGaps, StakeholderGapRecommendation } from '../../utils/stakeholderCascade';

interface StakeholderBottomDockProps {
  suggestedStakeholders?: string[];
}

const DEFAULT_SUGGESTED = [
  'Teachers',
  'School Leaders (HTs/HMs)',
  'Cluster Resource Persons (CRPs)',
];

const LEVEL_HEADINGS: Record<string, string> = {
  school: 'At the school',
  cluster: 'At the cluster',
  block: 'At the block',
  district: 'At the district',
  state: 'At the state',
};

const FALLBACK_GROUPS: RealStakeholderGroup[] = [
  {
    level: 'school',
    stakeholders: [
      'Students',
      'Teachers',
      'School Leaders (HTs/HMs)',
      'Parents',
      'Special Educators',
    ],
  },
  {
    level: 'cluster',
    stakeholders: [
      'Cluster Head Teachers (CHTs)',
      'Cluster Resource Persons (CRPs)',
      'Academic Resource Persons (ARPs)',
    ],
  },
  {
    level: 'block',
    stakeholders: [
      'Block Resource Persons (BRPs)/Block Resource Centre Co-ordinators (BRCCs)',
      'Block Education Officers (BEOs)',
      'Block Programme Officers (BPOs)',
    ],
  },
  {
    level: 'district',
    stakeholders: [
      'District Institution of Education and Training (DIET)',
      'District Education Officers (DEOs)',
      'District Resource Groups (DRGs)',
    ],
  },
  {
    level: 'state',
    stakeholders: [
      'State Council of Educational Research & Training (SCERT)/ DSERT',
      'Samagra Shiksha State Project Directorate (SPD)',
      'Directorate of School Education',
    ],
  },
];

export const StakeholderBottomDock: React.FC<StakeholderBottomDockProps> = ({
  suggestedStakeholders,
}) => {
  const { activeConversation, confirmStakeholders, sending } = useChat();
  const activeState = activeConversation?.context?.detectedState;
  const challengeText = activeConversation?.context?.lfaMatrix?.challengeStatement || activeConversation?.context?.challenge || '';
  const impactText = activeConversation?.context?.lfaMatrix?.impact?.statement || activeConversation?.context?.expectedChange || '';

  const cascadeConfig = useMemo(
    () => buildContextualStakeholderCascade(activeState, challengeText, impactText),
    [activeState, challengeText, impactText]
  );

  const [selected, setSelected] = useState<string[]>(() => {
    const combined = `${challengeText} ${impactText}`.toLowerCase();
    if (!combined.trim()) return [];
    const matched: string[] = [];
    const allRoles = cascadeConfig.levels.flatMap(l => l.stakeholders);
    const ROLE_ALIASES: Array<[RegExp, RegExp]> = [
      [/\b(students?|children|learners?|adolescents?)\b/i, /^(students|children)/i],
      [/\b(teachers?|educators?)\b/i, /teacher|educator/i],
      [/\b(school leaders?|head teachers?|headmasters?|principals?|hm|ht)\b/i, /head teacher|school leader|principal/i],
      [/\b(parents?|caregivers?|families|mothers?)\b/i, /parent|caregiver/i],
      [/\b(anganwadi workers?|awws?)\b/i, /anganwadi worker/i],
      [/\b(anganwadi supervisors?|mukhya sevikas?)\b/i, /anganwadi supervisor/i],
      [/\b(crps?|cluster resource)\b/i, /cluster resource person|crp/i],
      [/\b(arps?|academic resource)\b/i, /academic resource person|arp/i],
      [/\b(brps?|block resource)\b/i, /block resource person|brp/i],
      [/\b(beos?|block education)\b/i, /block education officer|beo/i],
      [/\b(meos?|mandal educational)\b/i, /mandal educational officer|meo/i],
      [/\b(deos?|district education)\b/i, /district education officer|deo/i],
      [/\b(bsas?|basic shiksha)\b/i, /basic shiksha adhikari|bsa/i],
      [/\b(diets?)\b/i, /diet/i],
      [/\b(scerts?)\b/i, /scert/i],
      [/\b(smcs?|school management committee)\b/i, /school management committee|smc/i],
      [/\b(ptas?|parent[- ]teacher)\b/i, /parent-teacher association|pta/i],
      [/\b(gram panchayats?|panchayats?)\b/i, /gram panchayat/i],
      [/\b(shgs?|self[- ]help groups?)\b/i, /self-help group|shg/i],
      [/\b(cdpos?)\b/i, /cdpo/i],
    ];
    for (const [textRx, roleRx] of ROLE_ALIASES) {
      if (textRx.test(combined)) {
        const found = allRoles.find(r => roleRx.test(r));
        if (found && !matched.some(m => isMatchingStakeholder(m, found))) {
          matched.push(found);
        }
      }
    }
    return matched;
  });
  const [isExpanded, setIsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [openLevels, setOpenLevels] = useState<Record<string, boolean>>({
    teacher: true,
    school: true,
    centre: true,
  });
  const [gapRecs, setGapRecs] = useState<StakeholderGapRecommendation[] | null>(null);
  const [customRole, setCustomRole] = useState('');

  // Centered modal state for unfamiliar/custom stakeholders
  const [unknownModalRole, setUnknownModalRole] = useState<string | null>(null);
  const [roleDescription, setRoleDescription] = useState('');
  const [isStateSpecific, setIsStateSpecific] = useState<boolean>(false);
  const [customDetailsMap, setCustomDetailsMap] = useState<
    Record<string, { description: string; isStateSpecific: boolean }>
  >({});

  // Top 3-4 concise suggested chips for the compact view, drawn from contextual cascade
  const primarySuggestions = useMemo(() => {
    if (suggestedStakeholders && suggestedStakeholders.length > 0) {
      return suggestedStakeholders.slice(0, 4);
    }
    const defaults = cascadeConfig.levels
      .filter(l => ['teacher', 'school', 'cluster', 'centre', 'sector'].includes(l.id))
      .flatMap(l => l.stakeholders.slice(0, 1));
    return defaults.length > 0 ? defaults.slice(0, 4) : DEFAULT_SUGGESTED;
  }, [suggestedStakeholders, cascadeConfig]);

  // Show suggested chips + any additional stakeholders user picked from expanded view
  const visibleCompactChips = useMemo(() => {
    const extras = selected.filter(
      sel => !primarySuggestions.some(p => isMatchingStakeholder(p, sel))
    );
    return [...primarySuggestions, ...extras];
  }, [primarySuggestions, selected]);

  const toggleLevel = (levelId: string) => {
    setOpenLevels(prev => ({ ...prev, [levelId]: !prev[levelId] }));
  };

  const handleGetRecommendations = () => {
    setIsExpanded(true);
    setGapRecs(analyzeStakeholderGaps(selected, cascadeConfig));
  };

  const toggleStakeholder = (name: string) => {
    if (sending) return;
    setSelected(prev => {
      const exists = prev.some(s => isMatchingStakeholder(s, name));
      if (exists) {
        return prev.filter(s => !isMatchingStakeholder(s, name));
      }
      return [...prev, name];
    });
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customRole.trim();
    if (!trimmed) return;

    // Check if the entered role matches a familiar stakeholder in our contextual cascade
    const allKnown = cascadeConfig.levels.flatMap(l => l.stakeholders);
    const knownMatch = allKnown.find(st => isMatchingStakeholder(st, trimmed));

    if (knownMatch) {
      if (!selected.some(s => isMatchingStakeholder(s, knownMatch))) {
        setSelected(prev => [...prev, knownMatch]);
      }
      setCustomRole('');
      return;
    }

    // Unfamiliar custom role -> open centered pop-up asking what the stakeholder does & state-specific toggle
    setUnknownModalRole(trimmed);
    setRoleDescription(customDetailsMap[trimmed]?.description || '');
    setIsStateSpecific(customDetailsMap[trimmed]?.isStateSpecific ?? false);
  };

  const handleSaveUnknownStakeholder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unknownModalRole || !roleDescription.trim()) return;
    const roleName = unknownModalRole;
    setCustomDetailsMap(prev => ({
      ...prev,
      [roleName]: {
        description: roleDescription.trim(),
        isStateSpecific,
      },
    }));
    if (!selected.some(s => isMatchingStakeholder(s, roleName))) {
      setSelected(prev => [...prev, roleName]);
    }
    setCustomRole('');
    setUnknownModalRole(null);
    setRoleDescription('');
  };

  const handleBuildFramework = async () => {
    if (selected.length === 0 || sending) return;
    await confirmStakeholders(selected, customDetailsMap);
  };

  const handleSkipStakeholders = async () => {
    if (sending) return;
    const preliminary = selected.length > 0 ? selected : primarySuggestions.slice(0, 3);
    await confirmStakeholders(preliminary, customDetailsMap);
  };

  const isSelected = (name: string) =>
    selected.some(s => isMatchingStakeholder(s, name));

  return (
    <div className="p-3 bg-white border-t border-gray-100 animate-fade-in">
      <div className="rounded-2xl border border-gray-200/90 bg-[#faf9f6] p-3.5 shadow-xs flex flex-col gap-2.5 max-h-[46vh] overflow-hidden">
        {/* Context Pill + Search & AI Recommendations Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-indigo-900 bg-indigo-50/90 border border-indigo-200/80 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1.5">
            <span>Context:</span>
            <span className="font-semibold">{cascadeConfig.stateLabel}</span>
            <span className="text-indigo-300">•</span>
            <span>{cascadeConfig.departmentLabel}</span>
            <span className="text-indigo-300">•</span>
            <span>{cascadeConfig.themeLabel}</span>
          </div>

          <button
            type="button"
            onClick={handleGetRecommendations}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>Get AI Recommendations</span>
          </button>
        </div>

        {/* Expanded Contextual Cascade (Matches Stakeholder Guidelines §4.3–4.5) */}
        {isExpanded ? (
          <div className="flex-1 min-h-0 flex flex-col gap-2 animate-fade-in">
            {/* Search Box */}
            <div className="relative shrink-0">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search stakeholders (e.g., Teacher, ARP, BSA, SMC)..."
                className="w-full text-[12px] pl-8 pr-3 py-1.5 rounded-lg border border-gray-200 bg-white focus:outline-none focus:border-purple-400 text-gray-800 placeholder-gray-400"
              />
            </div>

            {/* Unified Scrollable Area: AI Recommendations + Hierarchical Cascade */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
              {/* AI Functional Gap Recommendations (Non-intrusive, user stays in control) */}
              {gapRecs && (
              <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/90 space-y-1.5 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-950 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Recommended to cover systemic functions
                  </span>
                  <button
                    type="button"
                    onClick={() => setGapRecs(null)}
                    className="text-amber-700 hover:text-amber-900 p-0.5 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                {gapRecs.length === 0 ? (
                  <p className="text-amber-900 text-[11px]">
                    Your current selection already covers implementation, leadership, academic mentoring, administrative oversight, and community support.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {gapRecs.map((rec, idx) => {
                      const alreadyAdded = isSelected(rec.stakeholder);
                      return (
                        <div key={idx} className="flex items-start justify-between gap-2 bg-white/80 rounded-lg p-2 border border-amber-100">
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 text-[11.5px]">
                              {rec.stakeholder} <span className="font-normal text-amber-800">({rec.functionGap})</span>
                            </div>
                            <div className="text-[10.5px] text-gray-600">{rec.reason}</div>
                          </div>
                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => !alreadyAdded && toggleStakeholder(rec.stakeholder)}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-semibold shrink-0 transition-colors cursor-pointer ${
                              alreadyAdded
                                ? 'bg-emerald-100 text-emerald-800 cursor-default'
                                : 'bg-purple-600 hover:bg-purple-700 text-white'
                            }`}
                          >
                            {alreadyAdded ? 'Added' : '+ Add'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Hierarchical Collapsible Cascade */}
            <div className="rounded-xl border border-gray-200/90 bg-white divide-y divide-gray-100">
              {cascadeConfig.levels.map(level => {
                const q = searchQuery.trim().toLowerCase();
                const filteredRoles = q
                  ? level.stakeholders.filter(s => s.toLowerCase().includes(q))
                  : level.stakeholders;
                if (q && filteredRoles.length === 0) return null;

                const levelSelectedCount = level.stakeholders.filter(s => isSelected(s)).length;
                const isOpen = q ? true : !!openLevels[level.id];

                return (
                  <div key={level.id} className="p-2.5">
                    <button
                      type="button"
                      onClick={() => toggleLevel(level.id)}
                      className="w-full flex items-center justify-between text-left cursor-pointer"
                    >
                      <span className="text-[12px] font-semibold text-gray-800">{level.label}</span>
                      <div className="flex items-center gap-2">
                        {levelSelectedCount > 0 && (
                          <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                            {levelSelectedCount} selected
                          </span>
                        )}
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {filteredRoles.map(role => {
                          const active = isSelected(role);
                          return (
                            <button
                              key={role}
                              type="button"
                              onClick={() => toggleStakeholder(role)}
                              className={`text-left px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-all cursor-pointer flex items-center gap-1.5 active:scale-[0.98] ${
                                active
                                  ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                  : 'bg-gray-50/80 text-gray-800 border-gray-200 hover:border-purple-400 hover:bg-purple-50/40'
                              }`}
                            >
                              {active && <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />}
                              <span>{role}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Other Stakeholder (not in list) */}
              <form
                onSubmit={handleAddCustom}
                className="p-2.5 bg-gray-50/60 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={customRole}
                  onChange={e => setCustomRole(e.target.value)}
                  placeholder="Other stakeholder (not in list), e.g., NGO, Resource Person..."
                  className="flex-1 text-[12px] px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white focus:outline-none focus:border-purple-400 text-gray-800 placeholder-gray-400"
                />
                <button
                  type="submit"
                  disabled={!customRole.trim()}
                  className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium bg-gray-100 hover:bg-purple-100 text-gray-700 hover:text-purple-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              </form>
            </div>
            </div>
          </div>
        ) : (
          /* Compact Suggested View (Default) */
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
            <div className="text-[11.5px] font-medium text-gray-500">
              Suggested for this impact
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleCompactChips.map(role => {
                const active = isSelected(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => toggleStakeholder(role)}
                    className={`px-3 py-1.5 rounded-xl text-[12px] font-medium border transition-all cursor-pointer flex items-center gap-1.5 active:scale-[0.98] ${
                      active
                        ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                        : 'bg-white text-gray-800 border-gray-300/80 hover:border-purple-400 hover:bg-purple-50/40'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />}
                    <span>{role}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Bottom Action Bar: "+ Add more" | "N selected" | "Skip" | "Build framework" */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
          <button
            type="button"
            onClick={() => setIsExpanded(prev => !prev)}
            className="text-[11.5px] font-medium text-gray-700 hover:text-purple-700 transition-colors cursor-pointer flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-gray-100/80 whitespace-nowrap shrink-0"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                <span>Show suggested</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add more</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 ml-auto shrink-0">
            <span className="text-[11.5px] text-gray-500 font-medium tabular-nums whitespace-nowrap">
              {selected.length} selected
            </span>

            <button
              type="button"
              onClick={handleSkipStakeholders}
              disabled={sending}
              className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 hover:text-gray-900 text-[11.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Proceed with preliminary stakeholders and revisit later"
            >
              <SkipForward className="w-3.5 h-3.5 shrink-0" />
              <span>Skip</span>
            </button>

            <button
              type="button"
              onClick={handleBuildFramework}
              disabled={selected.length === 0 || sending}
              className={`px-3.5 py-1.5 rounded-xl text-[11.5px] font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                selected.length > 0 && !sending
                  ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-xs cursor-pointer active:scale-95'
                  : 'bg-purple-300/75 text-white cursor-not-allowed'
              }`}
            >
              {sending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>Building...</span>
                </>
              ) : (
                <span>Build framework</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Subtle footer matching InputBar */}
      <div className="text-center text-[10px] text-gray-400 select-none font-sans truncate px-2 pt-1.5">
        Select the delivery cadres driving this programme • Click + add someone else for all levels
      </div>

      {/* Centered Modal Pop-up for Unfamiliar Custom Stakeholder */}
      {unknownModalRole &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-fade-in"
            onClick={() => setUnknownModalRole(null)}
          >
            <div
              className="bg-white border border-gray-200 rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 text-gray-900"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200/80 text-purple-600 flex items-center justify-center shrink-0">
                    <UserPlus className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 leading-tight">
                      Tell us about "{unknownModalRole}"
                    </h3>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Custom stakeholder role
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUnknownModalRole(null)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Prompt Copy */}
              <p className="text-[13px] text-gray-700 leading-relaxed bg-purple-50/50 border border-purple-100 rounded-xl p-3">
                You wanted to add <span className="font-semibold text-gray-900">{unknownModalRole}</span>, but we are not familiar with that role. Can you help me with a description of what this stakeholder does?
              </p>

              {/* Form */}
              <form onSubmit={handleSaveUnknownStakeholder} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-gray-700">
                    What does this stakeholder do?
                  </label>
                  <textarea
                    value={roleDescription}
                    onChange={e => setRoleDescription(e.target.value)}
                    rows={3}
                    autoFocus
                    placeholder="e.g., Conducts monthly classroom observations, mentors teachers on phonics routines, and tracks reading progress..."
                    className="w-full text-[13px] px-3 py-2 rounded-xl border border-gray-200 bg-gray-50/60 focus:bg-white focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-100 text-gray-900 placeholder-gray-400 resize-none"
                  />
                </div>

                {/* State-Specific Yes / No Toggle */}
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200/90 bg-gray-50/60">
                  <div>
                    <div className="text-[12.5px] font-medium text-gray-800">
                      State-specific?
                    </div>
                    <div className="text-[11px] text-gray-500">
                      {activeState
                        ? `Specific to ${activeState} or used across states`
                        : 'Is this role specific to this state?'}
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-2xs shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsStateSpecific(true)}
                      className={`px-3 py-1 rounded-md text-[12px] font-semibold transition-all cursor-pointer ${
                        isStateSpecific
                          ? 'bg-purple-600 text-white shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsStateSpecific(false)}
                      className={`px-3 py-1 rounded-md text-[12px] font-semibold transition-all cursor-pointer ${
                        !isStateSpecific
                          ? 'bg-purple-600 text-white shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      No
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setUnknownModalRole(null)}
                    className="px-3.5 py-2 rounded-xl text-[12.5px] font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!roleDescription.trim()}
                    className="px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-purple-600 hover:bg-purple-700 text-white shadow-xs disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-all active:scale-95"
                  >
                    Add Stakeholder
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

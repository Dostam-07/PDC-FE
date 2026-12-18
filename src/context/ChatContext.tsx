import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Conversation, ChatMessage, SourceCitation, LFAVersion, PendingReviewItem } from '../types/chat';
import { LFAMatrix, LFAOutcome, LFAActivity, LFAOutput } from '../types/lfa';
import { detectEditedSectionId, buildDownstreamReviewNudge, formatPendingReviewNote, expandWithDownstreamSections } from '../utils/sectionNudges';
import { selectOptionalChallengeProbe, synthesizeChallengeDraft } from '../utils/challengeStatement';
import { pdcApiService, RealConversation, RealDraft, ImpactReview } from '../services/pdcApiService';
import { handleConversationalRefinement, findStakeholderDef, KNOWN_STAKEHOLDERS } from '../utils/conversationRefinement';
import { detectStateInText, hasGeographicState, isChallengeIntent, isImpactIntent } from '../utils/contextProbing';
import { getDefaultSources } from '../utils/sourceCitations';
import { generateSmartChatName, cleanTruncatedTitle } from '../utils/chatNaming';
import { useAuth } from './AuthContext';
import { getLocalizedText } from '../utils/i18n';
import { generateImpactIndicatorOptions, generateSuggestedImpactStatements, selectImpactProbes, synthesizeImpactAndIndicators, SynthesizedImpactDraft } from '../utils/impactIndicators';
import { isBeneficiaryStakeholder, synthesizeStakeholderWorkstream, synthesizeInputsAndResources } from '../utils/outcomeSynthesis';
import { deriveOutputIndicator } from '../utils/outputIndicators';
import { isOffTopicMessage, OFF_TOPIC_COMPANION_REPLY } from '../utils/offTopicGuard';

const VERSION_WINDOW_MS = 60 * 1000;

const buildNextVersions = (
  existingVersions: LFAVersion[],
  updatedMatrix: LFAMatrix,
  source: LFAVersion['source'],
  title: string,
  forceNewVersion = false
): { nextVersions: LFAVersion[]; activeVersion: LFAVersion } => {
  const now = Date.now();
  const timestamp = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const lastVersion = existingVersions[existingVersions.length - 1];
  const canMergeIntoLast =
    !forceNewVersion &&
    source !== 'ai_synthesis' &&
    source !== 'restore' &&
    lastVersion &&
    lastVersion.versionNumber !== 'v1.0' &&
    lastVersion.source !== 'ai_synthesis' &&
    lastVersion.source !== 'restore' &&
    typeof lastVersion.createdAtMs === 'number' &&
    now - lastVersion.createdAtMs < VERSION_WINDOW_MS;

  if (canMergeIntoLast) {
    const mergedVersion: LFAVersion = {
      ...lastVersion,
      title,
      timestamp,
      source,
      matrix: JSON.parse(JSON.stringify(updatedMatrix)),
    };
    return {
      nextVersions: [...existingVersions.slice(0, -1), mergedVersion],
      activeVersion: mergedVersion,
    };
  }

  const nextVerNum = `v1.${existingVersions.length}`;
  const newVersion: LFAVersion = {
    id: `ver-${now}-${Math.random().toString(36).substring(2, 6)}`,
    versionNumber: nextVerNum,
    title,
    timestamp,
    createdAtMs: now,
    source,
    matrix: JSON.parse(JSON.stringify(updatedMatrix)),
  };
  return {
    nextVersions: [...existingVersions, newVersion],
    activeVersion: newVersion,
  };
};

interface ChatContextType {
  conversations: Conversation[];
  activeConversation: Conversation | null;
  loading: boolean;
  sending: boolean;
  generatingProgress?: { step: string; percent: number } | null;
  activeSources: SourceCitation[] | null;
  setActiveSources: (sources: SourceCitation[] | null) => void;
  feedbackModalMessageId: string | null;
  feedbackInitialType: 'up' | 'down';
  setFeedbackModalMessageId: (id: string | null, initialType?: 'up' | 'down') => void;
  selectConversation: (id: string) => Promise<void>;
  startNewChat: () => Promise<void>;
  creatingNewChat: boolean;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  deleteConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, newTitle: string) => void;
  sendMessage: (text: string) => Promise<void>;
  confirmImpact: (scopeAnswers?: Array<{ id: string; answer?: string | null }>) => Promise<void>;
  confirmImpactStatements: (selectedStatements: string[]) => Promise<void>;
  skipImpactStatement: () => Promise<void>;
  requestImpactStatementSelection: () => void;
  confirmImpactIndicators: (selectedIndicators: string[]) => Promise<void>;
  skipImpactIndicators: () => Promise<void>;
  requestImpactIndicators: (impactStatements?: string[], options?: { resetIndicators?: boolean; appendIndicators?: boolean }) => void;
  confirmStakeholders: (stakeholders: string[], customDetails?: Record<string, { description: string; isStateSpecific: boolean }>, skipUserMessage?: boolean) => Promise<void>;
  submitStakeholderSelection: (stakeholders: string[], customDetails?: Record<string, { description: string; isStateSpecific: boolean }>) => Promise<void>;
  uploadDocument: (file: File) => Promise<void>;
  submitFeedback: (messageId: string, type: 'up' | 'down', comments?: string) => Promise<void>;
  updateLFAMatrix: (updatedMatrix: LFAMatrix, changeNote?: string, notifyInChat?: boolean, isRestore?: boolean) => void;
  restoreVersion: (versionId: string) => void;
  versions: LFAVersion[];
  previewVersionId: string | null;
  setPreviewVersionId: (id: string | null) => void;
  previewVersion: LFAVersion | null;
  showDiffAnnotations: boolean;
  setShowDiffAnnotations: (show: boolean | ((prev: boolean) => boolean)) => void;
  highlightedRowId: string | null;
  setHighlightedRowId: (id: string | null) => void;
  selectedCitationNum: number | null;
  setSelectedCitationNum: (num: number | null) => void;
  pendingReviewSections: Record<string, PendingReviewItem>;
  clearPendingReview: (sectionId: string) => void;
  clearAllPendingReviews: () => void;
  focusedSectionRequest: { sectionId: string; nonce: number } | null;
  requestFocusSection: (sectionId: string) => void;
  resetAllExamples: () => void;
  notifyFrameworkReady: (stateName?: string) => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

const DELETED_CONVS_STORAGE_KEY = 'pdc.deleted_conversation_ids';

export const getDeletedConversationIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(DELETED_CONVS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return new Set(arr);
      }
    }
  } catch {}
  return new Set();
};

export const markConversationAsDeleted = (id: string) => {
  try {
    const deleted = getDeletedConversationIds();
    deleted.add(id);
    localStorage.setItem(DELETED_CONVS_STORAGE_KEY, JSON.stringify(Array.from(deleted)));
    localStorage.removeItem(`pdc.conv.msgs.${id}`);
    localStorage.removeItem(`pdc.conv.versions.${id}`);
    localStorage.removeItem(`pdc.conv.matrix.${id}`);
    localStorage.removeItem(`pdc.conv.bstate.${id}`);
    localStorage.removeItem(`pdc.state.${id}`);
    localStorage.removeItem(conversationSnapshotKey(id));
  } catch (err) {
    console.warn('Failed to mark conversation as deleted in storage:', err);
  }
};

// ============================================================================
// Full per-document snapshot persistence
// ----------------------------------------------------------------------------
// Messages live under `pdc.conv.msgs.<id>`; everything that drives the RIGHT
// hand framework panel (matrix, versions, workflow state, grounded context) is
// stored under `pdc.conv.snapshot.<id>`. Restoring the snapshot puts a document
// back exactly as the user left it, even if the backend lost its draft or the
// user navigated away mid-conversation.
// ============================================================================
export interface ConversationSnapshot {
  version: 2;
  savedAt: number;
  title?: string;
  challenge?: string;
  detectedState?: string;
  expectedChange?: string;
  backendState?: string;
  stakeholders?: string[];
  activeVersionId?: string;
  lfaMatrix?: LFAMatrix | null;
  versions?: LFAVersion[];
  /** Sections still flagged amber awaiting review — survives reload / switching docs. */
  pendingReviewSections?: Record<string, PendingReviewItem>;
}

function conversationSnapshotKey(id: string): string {
  return `pdc.conv.snapshot.${id}`;
}

export const saveConversationSnapshot = (conv: Conversation) => {
  if (!conv?.id) return;
  try {
    const ctx = conv.context || {};
    const snapshot: ConversationSnapshot = {
      version: 2,
      savedAt: Date.now(),
      title: conv.title,
      challenge: ctx.challenge,
      detectedState: ctx.detectedState,
      expectedChange: ctx.expectedChange,
      backendState: ctx.backendState,
      stakeholders: Array.isArray(ctx.stakeholders) ? ctx.stakeholders : undefined,
      activeVersionId: ctx.activeVersionId,
      lfaMatrix: ctx.lfaMatrix || null,
      versions: Array.isArray(ctx.versions) ? ctx.versions : undefined,
      pendingReviewSections:
        ctx.pendingReviewSections && Object.keys(ctx.pendingReviewSections).length > 0
          ? ctx.pendingReviewSections
          : undefined,
    };
    localStorage.setItem(conversationSnapshotKey(conv.id), JSON.stringify(snapshot));

    // Keep the granular legacy caches in sync (older builds / safety net)
    if (conv.messages?.length) {
      localStorage.setItem(`pdc.conv.msgs.${conv.id}`, JSON.stringify(conv.messages));
    }
    if (Array.isArray(ctx.versions) && ctx.versions.length > 0) {
      localStorage.setItem(`pdc.conv.versions.${conv.id}`, JSON.stringify(ctx.versions));
    }
    if (ctx.lfaMatrix) {
      localStorage.setItem(`pdc.conv.matrix.${conv.id}`, JSON.stringify(ctx.lfaMatrix));
    }
    if (ctx.backendState) {
      localStorage.setItem(`pdc.conv.bstate.${conv.id}`, String(ctx.backendState));
    }
    if (ctx.detectedState) {
      localStorage.setItem(`pdc.state.${conv.id}`, String(ctx.detectedState));
    }
  } catch (err) {
    console.warn('[ChatContext] Failed to persist conversation snapshot:', err);
  }
};

export const readConversationSnapshot = (id: string): ConversationSnapshot | null => {
  try {
    const raw = localStorage.getItem(conversationSnapshotKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as ConversationSnapshot;
  } catch {
    return null;
  }
};

// A document is "blank" when the user has not started a conversation in it yet
// (no messages, no framework, no recorded challenge / impact).
export const isBlankConversation = (conv: Conversation | null | undefined): boolean => {
  if (!conv) return true;
  const ctx = conv.context || {};
  const hasMessages = (conv.messages?.length || 0) > 0;
  const hasMatrix = Boolean(ctx.lfaMatrix && (ctx.lfaMatrix as LFAMatrix));
  const hasVersions = (Array.isArray(ctx.versions) ? ctx.versions.length : 0) > 0;
  const hasChallenge = Boolean(String(ctx.challenge || '').trim());
  const hasImpact = Boolean(String(ctx.expectedChange || '').trim());
  const isGenerating = ctx.backendState === 'generating';
  return !hasMessages && !hasMatrix && !hasVersions && !hasChallenge && !hasImpact && !isGenerating;
};

// Merge a persisted matrix over a (possibly thinner) matrix coming from the backend
const preferRicherMatrix = (cached?: LFAMatrix | null, incoming?: LFAMatrix | null): LFAMatrix | undefined => {
  if (!cached) return incoming || undefined;
  if (!incoming) return cached;
  const score = (m?: LFAMatrix | null) =>
    (m?.title ? 1 : 0) +
    (m?.challengeStatement ? 1 : 0) +
    (m?.impact?.statement ? 1 : 0) +
    (m?.personas?.length ? 1 : 0) +
    (m?.outcomes?.length ? 1 : 0) +
    (m?.activities?.length ? 1 : 0) +
    (m?.outputs?.length ? 1 : 0) +
    (m?.resources?.length ? 1 : 0) +
    (m?.assumptions?.length ? 1 : 0) +
    (m?.risks?.length ? 1 : 0);
  if (score(cached) >= score(incoming)) {
    // Layer any backend-only detail underneath the persisted matrix
    return { ...incoming, ...cached };
  }
  return incoming;
};

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const currentLang = user?.language || 'English';
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [generatingProgress, setGeneratingProgress] = useState<{ step: string; percent: number } | null>(null);
  const [activeSources, setActiveSources] = useState<SourceCitation[] | null>(null);
  const [feedbackModalMessageId, setFeedbackModalMessageIdState] = useState<string | null>(null);
  const [feedbackInitialType, setFeedbackInitialType] = useState<'up' | 'down'>('up');
  const setFeedbackModalMessageId = (id: string | null, initialType: 'up' | 'down' = 'up') => {
    setFeedbackInitialType(initialType);
    setFeedbackModalMessageIdState(id);
  };
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);
  const [showDiffAnnotations, setShowDiffAnnotations] = useState<boolean>(true);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const [selectedCitationNum, setSelectedCitationNum] = useState<number | null>(null);
  const [focusedSectionRequest, setFocusedSectionRequest] = useState<{ sectionId: string; nonce: number } | null>(null);

  const requestFocusSection = (sectionId: string) => {
    setFocusedSectionRequest({ sectionId, nonce: Date.now() });
  };

  const clearPendingReview = (sectionId: string) => {
    setActiveConversation(prev => {
      if (!prev) return null;
      const existing = (prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>;
      if (!existing[sectionId]) return prev;
      const next = { ...existing };
      delete next[sectionId];
      return {
        ...prev,
        context: {
          ...prev.context,
          pendingReviewSections: next,
        },
      };
    });
  };

  const clearAllPendingReviews = () => {
    setActiveConversation(prev => {
      if (!prev) return null;
      return {
        ...prev,
        context: {
          ...prev.context,
          pendingReviewSections: {},
        },
      };
    });
  };

  // Cache messages, versions, matrix, workflow state (and a full snapshot) in localStorage
  // so switching documents never loses what the user left behind
  const activeConversationIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeConversation) return;
    activeConversationIdRef.current = activeConversation.id;
    saveConversationSnapshot(activeConversation);
  }, [activeConversation]);

  // When user switches language, dynamically translate companion questions and system messages in active conversation!
  useEffect(() => {
    setActiveConversation(prev => {
      if (!prev || !prev.messages.length) return prev;
      let hasChange = false;
      const updatedMessages = prev.messages.map(m => {
        if (m.sender === 'ai' && m.i18nKey) {
          const newText = getLocalizedText(m.i18nKey, currentLang, m.i18nVariables);
          if (newText !== m.text) {
            hasChange = true;
            return { ...m, text: newText };
          }
        }
        return m;
      });

      if (!hasChange) return prev;
      return {
        ...prev,
        messages: updatedMessages,
      };
    });
  }, [currentLang]);

  const activeRunPollingRef = useRef<NodeJS.Timeout | null>(null);
  const newChatPendingRef = useRef<boolean>(false);

  // Transient, user-facing notice (toasts) - e.g. "you are already on a new document"
  const [notice, setNotice] = useState<string | null>(null);
  const [creatingNewChat, setCreatingNewChat] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Poll for background run completion
  // Helper to append the 100% ready message prompting the user to check the right preview panel
  const notifyFrameworkReady = (stateName: string, matrix?: LFAMatrix, targetConvId?: string) => {
    setSending(false);
    setGeneratingProgress(null);
    setActiveConversation(prev => {
      if (!prev) return null;
      // Never leak a completion notice into a different document
      if (targetConvId && prev.id !== targetConvId) return prev;
      // Don't add duplicate ready messages if already present
      const alreadyNotified = prev.messages.some(m => m.id.startsWith('msg-ready-'));
      if (alreadyNotified) return prev;

      const readyMsg: ChatMessage = {
        id: `msg-ready-${Date.now()}`,
        sender: 'ai',
        text: getLocalizedText('lfa.ready', currentLang, { STATE: stateName }),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        lfaMatrix: matrix || prev.context?.lfaMatrix,
        sources: getDefaultSources(
          stateName === 'your state' ? 'State' : stateName,
          (matrix || prev.context?.lfaMatrix)?.frameworkType || 'Foundational Literacy'
        ),
        i18nKey: 'lfa.ready',
        i18nVariables: { STATE: stateName },
      };

      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'complete',
        },
        messages: prev.messages
          .map(m => m.specificOutput?.type === 'generating' ? { ...m, specificOutput: undefined } : m)
          .concat(readyMsg),
      };
    });
  };

  const pollRunStatus = (runId: string, convId: string, challengeText?: string) => {
    if (activeRunPollingRef.current) {
      clearInterval(activeRunPollingRef.current);
    }

    setGeneratingProgress({ step: 'Synthesizing causal framework...', percent: 15 });

    let attempts = 0;
    activeRunPollingRef.current = setInterval(async () => {
      attempts++;
      // If the user has moved to another document, stop listening here. The run keeps
      // going on the backend and is picked up again when this document is reopened.
      if (activeConversationIdRef.current !== convId) {
        if (activeRunPollingRef.current) {
          clearInterval(activeRunPollingRef.current);
          activeRunPollingRef.current = null;
        }
        return;
      }
      try {
        const detail = await pdcApiService.getRunDetail(runId);
        const calls = detail.calls || [];
        const lastCall = calls[calls.length - 1];

        if (lastCall?.step) {
          const stepName =
            lastCall.step === 'outcome'
              ? 'Drafting stakeholder outcomes...'
              : lastCall.step === 'outcome_indicator'
              ? 'Formulating verifiable indicators...'
              : lastCall.step === 'activity'
              ? 'Designing aligned workstream activities...'
              : lastCall.step === 'output'
              ? 'Structuring tangible outputs...'
              : lastCall.step === 'row_logic'
              ? 'Validating causal row logic...'
              : lastCall.step === 'assumptions'
              ? 'Synthesizing system assumptions...'
              : 'Synthesizing framework...';
          const calcPercent = Math.min(95, 20 + Math.round((calls.length / 50) * 75));
          setGeneratingProgress({ step: stepName, percent: calcPercent });
        } else {
          // Provide smooth progression feedback even if call steps are buffering
          const simulated = Math.min(95, 25 + attempts * 5);
          setGeneratingProgress({
            step: attempts > 6 ? 'Finalizing causal indicators and workstreams...' : 'Synthesizing causal framework with education reasoning...',
            percent: simulated
          });
        }

        const run = await pdcApiService.getRun(runId);
        if (run.status === 'ok' && run.draft_id) {
          if (activeRunPollingRef.current) {
            clearInterval(activeRunPollingRef.current);
            activeRunPollingRef.current = null;
          }
          setGeneratingProgress({ step: 'Framework generation complete!', percent: 100 });
          setTimeout(() => setGeneratingProgress(null), 1500);

          // Clear 'generating' specificOutput so the progress bar card does not stay permanently frozen in chat
          setActiveConversation(prev => {
            if (!prev || prev.id !== convId) return prev;
            return {
              ...prev,
              messages: prev.messages.map(m =>
                m.specificOutput?.type === 'generating' ? { ...m, specificOutput: undefined } : m
              ),
            };
          });

          // Fetch full draft
          const draft = await pdcApiService.getDraft(run.draft_id);
          if (draft) {
            const matrix = pdcApiService.mapDraftToMatrix(draft, challengeText);
            // Reload full conversation from backend
            await loadFullConversation(convId, matrix);
          }

          const targetState = activeConversation?.context?.detectedState || 'your state';
          notifyFrameworkReady(targetState, undefined, convId);
        } else if (run.status === 'error') {
          if (activeRunPollingRef.current) {
            clearInterval(activeRunPollingRef.current);
            activeRunPollingRef.current = null;
          }
          setGeneratingProgress(null);
          // Dismiss the generating card on error
          setActiveConversation(prev => {
            if (!prev || prev.id !== convId) return prev;
            return {
              ...prev,
              messages: prev.messages.map(m =>
                m.specificOutput?.type === 'generating' ? { ...m, specificOutput: undefined } : m
              ),
            };
          });
          console.error('[ChatContext] Run failed:', run.error);
        }
      } catch (err) {
        console.error('[ChatContext] Polling error:', err);
      }

      // Max timeout after 45 seconds: framework is already built on the right, finish cleanly!
      if (attempts > 22) {
        if (activeRunPollingRef.current) {
          clearInterval(activeRunPollingRef.current);
          activeRunPollingRef.current = null;
        }
        setGeneratingProgress({ step: 'Framework generation complete!', percent: 100 });
        setTimeout(() => setGeneratingProgress(null), 1500);
        setActiveConversation(prev => {
          if (!prev || prev.id !== convId) return prev;
          return {
            ...prev,
            messages: prev.messages.map(m =>
              m.specificOutput?.type === 'generating' ? { ...m, specificOutput: undefined } : m
            ),
          };
        });
        const targetState = activeConversation?.context?.detectedState || 'your state';
        notifyFrameworkReady(targetState, undefined, convId);
      }
    }, 2000);
  };

  // Convert real conversation + draft to frontend Conversation
  const loadFullConversation = async (convId: string, existingMatrix?: LFAMatrix): Promise<Conversation | null> => {
    if (getDeletedConversationIds().has(convId)) return null;
    try {
      const realConv = await pdcApiService.getConversation(convId);
      if (!realConv) return null;

      // Extract geography or challenge from first user message if available
      const firstUserMsg = realConv.messages?.find(m => m.role === 'user');
      const challenge = firstUserMsg?.body?.text || '';

      // ----------------------------------------------------------------
      // Restore everything the user left behind for THIS document only.
      // The full snapshot (matrix + versions + workflow state) always wins,
      // so navigating away mid-conversation never wipes the right panel.
      // ----------------------------------------------------------------
      const snapshot = readConversationSnapshot(convId);
      let cachedVersions: LFAVersion[] = [];
      let cachedMatrix: LFAMatrix | undefined = undefined;
      let cachedBackendState: string | undefined = undefined;
      let cachedChallenge: string | undefined = undefined;
      let cachedExpectedChange: string | undefined = undefined;
      let cachedDetectedState: string | undefined = undefined;
      let cachedStakeholders: string[] | undefined = undefined;
      let cachedActiveVersionId: string | undefined = undefined;
      let cachedPendingReviewSections: Record<string, PendingReviewItem> | undefined = undefined;
      try {
        if (snapshot) {
          cachedVersions = Array.isArray(snapshot.versions) ? snapshot.versions : [];
          cachedMatrix = snapshot.lfaMatrix || undefined;
          cachedBackendState = snapshot.backendState;
          cachedChallenge = snapshot.challenge;
          cachedExpectedChange = snapshot.expectedChange;
          cachedDetectedState = snapshot.detectedState;
          cachedStakeholders = Array.isArray(snapshot.stakeholders) ? snapshot.stakeholders : undefined;
          cachedActiveVersionId = snapshot.activeVersionId;
          cachedPendingReviewSections = snapshot.pendingReviewSections;
        }
        // Fallback to the granular legacy caches when no snapshot exists yet
        if (!cachedVersions.length) {
          const verStr = localStorage.getItem(`pdc.conv.versions.${convId}`);
          if (verStr) {
            const parsedVer = JSON.parse(verStr);
            if (Array.isArray(parsedVer)) cachedVersions = parsedVer;
          }
        }
        if (!cachedMatrix) {
          const matStr = localStorage.getItem(`pdc.conv.matrix.${convId}`);
          if (matStr) cachedMatrix = JSON.parse(matStr);
        }
        if (!cachedBackendState) {
          cachedBackendState = localStorage.getItem(`pdc.conv.bstate.${convId}`) || undefined;
        }
      } catch {}

      let lfaMatrix = existingMatrix;
      const draftId = realConv.draft_id || realConv.messages?.slice().reverse().find(m => m.body?.draft_id)?.body?.draft_id;
      if (!lfaMatrix && draftId) {
        const draft = await pdcApiService.getDraft(draftId);
        if (draft) {
          lfaMatrix = pdcApiService.mapDraftToMatrix(draft, challenge);
        }
      }

      if (!existingMatrix && cachedMatrix) {
        lfaMatrix = cachedMatrix;
      } else if (cachedMatrix) {
        lfaMatrix = preferRicherMatrix(cachedMatrix, lfaMatrix);
      }

      // Maintain version history (prefer cached versions if richer than backend)
      let versions: LFAVersion[] = (realConv as any).context?.versions || [];
      if (cachedVersions.length >= versions.length && cachedVersions.length > 0) {
        versions = cachedVersions;
        if (!existingMatrix && cachedVersions[cachedVersions.length - 1]?.matrix) {
          lfaMatrix = preferRicherMatrix(lfaMatrix, cachedVersions[cachedVersions.length - 1].matrix);
        }
      }
      if (lfaMatrix && versions.length === 0) {
        versions = [
          {
            id: `ver-init-${realConv.id}`,
            versionNumber: 'v1.0',
            title: 'Initial AI Synthesis (ShikshaLokam PDC)',
            timestamp: new Date(realConv.created_at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            source: 'ai_synthesis',
            matrix: JSON.parse(JSON.stringify(lfaMatrix)),
          }
        ];
      }

      // Ensure all selected stakeholders from context are retained in lfaMatrix personas (never dropped).
      // NOTE: only this document's stakeholders are used - never leak the previously
      // opened document's list into this one.
      const selectedStakeholderList: string[] = (realConv as any).context?.stakeholders
        || cachedStakeholders
        || lfaMatrix?.personas?.map(p => p.role)
        || [];
      if (lfaMatrix && selectedStakeholderList.length > 0) {
        const existingRoles = new Set((lfaMatrix.personas || []).map(p => p.role.toLowerCase()));
        const missingPersonas = selectedStakeholderList
          .filter(role => !existingRoles.has(role.toLowerCase()))
          .map(role => ({
            role,
            responsibilities: `Facilitates core program pedagogy routines and monitoring fidelity for ${role}.`
          }));
        if (missingPersonas.length > 0) {
          lfaMatrix = {
            ...lfaMatrix,
            personas: [...(lfaMatrix.personas || []), ...missingPersonas]
          };
        }
      }

      const isSameConv = activeConversation?.id === convId;
      const effectiveBackendState = (isSameConv ? activeConversation?.context?.backendState : undefined) || cachedBackendState || realConv.state;
      const isBeforeImpactGiven =
        effectiveBackendState === 'awaiting_challenge' ||
        effectiveBackendState === 'awaiting_state' ||
        effectiveBackendState === 'awaiting_impact';

      const rawImpactCandidate =
        cachedExpectedChange ||
        (isSameConv ? activeConversation?.context?.expectedChange : undefined) ||
        (realConv as any).context?.impact_intent ||
        (realConv as any).context?.impact?.impacts?.[0]?.statement ||
        lfaMatrix?.impact?.statement;

      const looksLikeStakeholderList =
        typeof rawImpactCandidate === 'string' &&
        /(Teachers|School Leaders|Students|Academic Resource Persons|Cluster Resource Persons|DIET|SCERT)/i.test(rawImpactCandidate) &&
        rawImpactCandidate.includes(',');

      const safeExpectedChange =
        !isBeforeImpactGiven && !looksLikeStakeholderList ? rawImpactCandidate : undefined;

      // Extract progressive context from conversation messages so right side shows grounded data immediately!
      const convContext: Record<string, any> = {
        ...(realConv as any).context,
        backendState: effectiveBackendState,
        draftId: realConv.draft_id,
        challenge:
          cachedChallenge ||
          lfaMatrix?.challengeStatement ||
          (realConv as any).context?.challenge_statement ||
          challenge,
        goal: (realConv as any).context?.theme || (realConv as any).context?.challenge_statement,
        theme: (realConv as any).context?.theme,
        expectedChange: safeExpectedChange,
        stakeholders: lfaMatrix?.personas?.map(p => p.role) || (realConv as any).context?.stakeholders || [],
        lfaMatrix,
        versions,
        activeVersionId:
          cachedActiveVersionId && versions.some(v => v.id === cachedActiveVersionId)
            ? cachedActiveVersionId
            : versions[versions.length - 1]?.id,
        pendingReviewSections: cachedPendingReviewSections || {},
      };

      let cachedSavedState: string | null = null;
      try {
        cachedSavedState = localStorage.getItem(`pdc.state.${convId}`);
      } catch {}

      const detectedRegion = (realConv as any).context?.detectedState ||
        (realConv as any).context?.state ||
        cachedDetectedState ||
        cachedSavedState ||
        detectStateInText(challenge) ||
        (lfaMatrix?.challengeStatement ? detectStateInText(lfaMatrix.challengeStatement) : null);

      if (detectedRegion) {
        convContext.detectedState = detectedRegion;
      }

      const messages = pdcApiService.mapRealMessagesToChat(realConv.messages || [], lfaMatrix);

      // Preserve existing multi-turn chat messages so backend does not collapse or wipe out messages!
      let finalMessages = messages;
      try {
        const cachedStr = localStorage.getItem(`pdc.conv.msgs.${convId}`);
        if (cachedStr) {
          const cachedMsgs = JSON.parse(cachedStr);
          if (Array.isArray(cachedMsgs) && cachedMsgs.length >= messages.length) {
            finalMessages = cachedMsgs;
          }
        }
      } catch {}

      if (activeConversation?.id === convId && activeConversation.messages.length > finalMessages.length) {
        finalMessages = activeConversation.messages;
      }

      const isGenericTitle = (t?: string) => !t || /^(new\s+)?programme\s+design(\s+session)?$|^(new\s+)?program\s+design$|^education\s+programme\s+framework$|^new\s+document$|^foundational\s+learning(\s+initiatives?)?$/i.test(t.trim());
      const cleanedRealTitle = realConv.title ? cleanTruncatedTitle(realConv.title, challenge) : '';
      const cachedTitle = !isGenericTitle(snapshot?.title) ? snapshot?.title : undefined;
      const synthesizedTitle = !isGenericTitle(cleanedRealTitle)
        ? cleanedRealTitle
        : cachedTitle
        ? (cachedTitle as string)
        : challenge
        ? generateSmartChatName(challenge, detectedRegion)
        : 'New Document';

      const conv: Conversation = {
        id: realConv.id,
        title: synthesizedTitle,
        updatedAt: realConv.updated_at || new Date().toISOString(),
        context: convContext,
        messages: finalMessages,
      };

      // Check if conversation is currently generating
      if (realConv.state === 'generating') {
        const genMsg = realConv.messages?.find(m => m.body?.run_id);
        if (genMsg?.body?.run_id && !activeRunPollingRef.current) {
          activeConversationIdRef.current = conv.id;
          pollRunStatus(genMsg.body.run_id, realConv.id, challenge);
        }
      }

      setActiveConversation(conv);
      activeConversationIdRef.current = conv.id;
      // Persist the freshly restored document so later switches reuse the same state
      saveConversationSnapshot(conv);
      return conv;
    } catch (err) {
      console.error('[ChatContext] loadFullConversation error:', err);
      return null;
    }
  };

  // Refresh conversation list from backend (guarded: React StrictMode mounts effects twice,
  // which previously created duplicate blank documents and made the "New Conversation"
  // button look dead until a hard refresh)
  const refreshInFlightRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const refreshConversations = async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const rawList = await pdcApiService.listConversations();
      const deletedIds = getDeletedConversationIds();
      // Filter out any conversations that have been deleted by the user
      const list = rawList.filter(c => !deletedIds.has(c.id));

      if (list.length === 0) {
        // Create initial clean conversation on backend
        const created = await pdcApiService.createConversation();
        const conv = await loadFullConversation(created.id);
        if (conv) {
          setConversations([conv]);
        }
      } else {
        const mappedList: Conversation[] = list.map(c => {
          const isGenericTitle = (t?: string) => !t || /^(new\s+)?programme\s+design(\s+session)?$|^(new\s+)?program\s+design$|^education\s+programme\s+framework$|^new\s+document$|^foundational\s+learning(\s+initiatives?)?$/i.test(t.trim());
          const cleaned = c.title ? cleanTruncatedTitle(c.title) : '';
          const snap = readConversationSnapshot(c.id);
          const snapTitle = !isGenericTitle(snap?.title) ? snap?.title : undefined;
          const cleanTitle = !isGenericTitle(cleaned) ? cleaned : (snapTitle || 'New Document');
          return {
            id: c.id,
            title: cleanTitle,
            updatedAt: c.updated_at || new Date().toISOString(),
            context: {
              backendState: snap?.backendState || c.state,
              draftId: c.draft_id,
              detectedState: snap?.detectedState,
              lfaMatrix: snap?.lfaMatrix || undefined,
            },
            messages: [],
          };
        });
        setConversations(mappedList);

        // Load active conversation (ensure it's not a deleted conversation)
        const targetId = (activeConversation?.id && !deletedIds.has(activeConversation.id))
          ? activeConversation.id
          : mappedList[0]?.id;
        if (targetId) {
          await loadFullConversation(targetId);
        }
      }
    } catch (err) {
      console.error('[ChatContext] refreshConversations error:', err);
    } finally {
      refreshInFlightRef.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hasLoadedOnceRef.current) return;
    hasLoadedOnceRef.current = true;
    refreshConversations();
    return () => {
      if (activeRunPollingRef.current) {
        clearInterval(activeRunPollingRef.current);
      }
    };
  }, []);

  const selectConversation = async (id: string) => {
    if (getDeletedConversationIds().has(id)) return;
    if (id === activeConversationIdRef.current) return;
    // Stop any in-flight framework polling for the document we are leaving.
    // The run keeps going on the backend and is resumed when that document is reopened.
    if (activeRunPollingRef.current) {
      clearInterval(activeRunPollingRef.current);
      activeRunPollingRef.current = null;
      setGeneratingProgress(null);
    }
    setLoading(true);
    await loadFullConversation(id);
    setLoading(false);
  };

  /**
   * Creates a brand new document.
   *
   * - If the current document is still empty (no conversation started yet), it is
   *   reused instead of opening yet another blank document.
   * - Repeated clicks while the request is in flight are ignored.
   * - A backend hiccup is retried once, and surfaced to the user if it still fails,
   *   so the button never silently appears to "do nothing".
   */
  const startNewChat = async () => {
    if (newChatPendingRef.current) return;

    if (activeConversation && isBlankConversation(activeConversation)) {
      // Already on an untouched new document - reset transient state and keep it as is.
      setPreviewVersionId(null);
      setHighlightedRowId(null);
      setActiveSources(null);
      setGeneratingProgress(null);
      setNotice(null);
      setTimeout(() => setNotice('You are already on a new document. Start typing to begin.'), 30);
      return;
    }

    newChatPendingRef.current = true;
    setSending(true);
    setCreatingNewChat(true);
    try {
      let created: RealConversation | null = null;
      for (let attempt = 0; attempt < 2 && !created; attempt++) {
        try {
          created = await pdcApiService.createConversation();
        } catch {
          if (attempt === 0) {
            await new Promise(resolve => setTimeout(resolve, 400));
          }
        }
      }

      const convId = created?.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      // Ensure newly created ID is not marked as deleted
      const deletedIds = getDeletedConversationIds();
      if (deletedIds.has(convId)) {
        deletedIds.delete(convId);
        try {
          localStorage.setItem(DELETED_CONVS_STORAGE_KEY, JSON.stringify(Array.from(deletedIds)));
        } catch {}
      }

      const newConv: Conversation = {
        id: convId,
        title: 'New Document',
        updatedAt: created?.updated_at || new Date().toISOString(),
        context: { backendState: created?.state || 'awaiting_challenge' },
        messages: [],
      };

      // Reset transient view state tied to the previous document
      setPreviewVersionId(null);
      setHighlightedRowId(null);
      setActiveSources(null);
      setGeneratingProgress(null);

      setConversations(prev => [newConv, ...prev.filter(c => c.id !== convId)]);
      setActiveConversation(newConv);
      activeConversationIdRef.current = newConv.id;
      saveConversationSnapshot(newConv);
    } catch (err) {
      console.error('[ChatContext] startNewChat error:', err);
      setNotice('Could not create a new document. Please check your connection and try again.');
    } finally {
      newChatPendingRef.current = false;
      setCreatingNewChat(false);
      setSending(false);
    }
  };

  const deleteConversation = async (id: string) => {
    // 1. Mark as permanently deleted in persistent storage so it never re-appears on refresh
    markConversationAsDeleted(id);

    // 2. Fire backend deletion attempt in background (gracefully handled if unsupported)
    pdcApiService.deleteConversation(id).catch(() => {});

    // 3. Update React conversation list state
    const remaining = conversations.filter(c => c.id !== id);
    setConversations(remaining);

    // 4. Switch active conversation if the deleted one was currently active
    if (activeConversation?.id === id) {
      if (remaining.length > 0) {
        await selectConversation(remaining[0].id);
      } else {
        await startNewChat();
      }
    }
  };

  const renameConversation = async (id: string, newTitle: string) => {
    if (!newTitle.trim()) return;
    await pdcApiService.patchTitle(id, newTitle);
    setConversations(prev =>
      prev.map(c => (c.id === id ? { ...c, title: newTitle } : c))
    );
    if (activeConversation?.id === id) {
      setActiveConversation(prev => (prev ? { ...prev, title: newTitle } : null));
    }
  };

  const sendMessage = async (text: string) => {
    if (!activeConversation || !text.trim()) return;
    const convId = activeConversation.id;
    setSending(true);

    // Optimistically append user message
    const tempUserMsg: ChatMessage = {
      id: `msg-temp-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setActiveConversation(prev => (prev ? { ...prev, messages: [...prev.messages, tempUserMsg] } : null));

    const simulateThinkingDelay = () =>
      new Promise<void>(resolve => setTimeout(resolve, 3200 + Math.floor(Math.random() * 1400)));

    try {
      const backendState = activeConversation.context?.backendState;
      await simulateThinkingDelay();

      // Off-topic guard: when the user wanders away from programme design,
      // gently steer the conversation back instead of misreading the message
      // as an instruction / state name / impact statement. While the impact
      // question is open, the impact-specific probe handles off-topic text
      // itself (it asks for the intended impact instead of drafting).
      const isImpactProbeState =
        backendState === 'awaiting_impact' || backendState === 'probing_impact';
      if (!isImpactProbeState && isOffTopicMessage(text)) {
        const offTopicMsg: ChatMessage = {
          id: `msg-offtopic-${Date.now()}`,
          sender: 'ai',
          text: OFF_TOPIC_COMPANION_REPLY,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setActiveConversation(prev =>
          prev ? { ...prev, messages: [...prev.messages, offTopicMsg] } : null
        );
        return;
      }

      // 1. Detect state in input or existing context
      const detectedStateInInput = detectStateInText(text);
      let cachedSavedState: string | null = null;
      try {
        cachedSavedState = localStorage.getItem(`pdc.state.${convId}`);
      } catch {}

      const existingState = activeConversation.context?.detectedState ||
        cachedSavedState ||
        (activeConversation.context?.lfaMatrix?.challengeStatement ? detectStateInText(activeConversation.context.lfaMatrix.challengeStatement) : null);
      
      const knownState = existingState || detectedStateInInput;
      const pendingChallenge = activeConversation.context?.pendingChallenge;

      const formatChallengeDraftMessage = (draftResult: ReturnType<typeof synthesizeChallengeDraft>, stateName: string): ChatMessage => {
        const evidenceLines = draftResult.evidenceRows
          .map((r) => `- **${r.classification}:** ${r.evidence} *(${r.source})*`)
          .join('\n');
        const verifyBlock =
          draftResult.toVerify.length > 0
            ? `\n\n**To verify:**\n${draftResult.toVerify.map((v) => `- ${v}`).join('\n')}`
            : '';

        return {
          id: `msg-challenge-draft-${Date.now()}`,
          sender: 'ai',
          text:
            `Here is your drafted **Challenge Statement** for **${stateName}** (also synced to the right panel where you can edit it directly):\n\n` +
            `> ${draftResult.challengeStatement}\n\n` +
            `**Supporting evidence & context:**\n${evidenceLines}${verifyBlock}\n\n` +
            `You can edit this directly on the right, reply with refinements, select **Edit**, or click **Accept & continue** to define your intended Impact.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sources: draftResult.sources,
          quickReplies: ['Accept & continue', 'Edit'],
        };
      };

      const commitChallengeDraft = (
        initialProblem: string,
        stateName: string,
        probeAnswers: string[],
        explorationNotes: string[],
        cleanStateProbes = false
      ) => {
        const draftResult = synthesizeChallengeDraft({
          initialProblem,
          stateName,
          probeAnswers,
          explorationNotes,
        });
        const smartTitle = generateSmartChatName(draftResult.challengeStatement, stateName);
        const draftMsg = formatChallengeDraftMessage(draftResult, stateName);

        const currentMat = activeConversation.context?.lfaMatrix;
        const updatedMat: LFAMatrix | undefined = currentMat
          ? {
              ...currentMat,
              title: smartTitle,
              challengeStatement: draftResult.challengeStatement,
            }
          : undefined;

        if (updatedMat) {
          updateLFAMatrix(updatedMat, `Updated Challenge Statement for ${stateName}`);
        }

        pdcApiService.postMessage(convId, { text: draftResult.challengeStatement }).catch(err => {
          console.warn('[ChatContext] backend post error on challenge draft:', err);
        });
        setConversations(prev => prev.map(c => c.id === convId ? { ...c, title: smartTitle } : c));
        pdcApiService.patchTitle(convId, smartTitle).catch(() => {});

        setActiveConversation(prev => {
          if (!prev) return null;
          const cleanedMessages = cleanStateProbes
            ? prev.messages.map(m => {
                if (m.i18nKey === 'probe.state' || m.id.startsWith('msg-state-probe') || m.quickReplies?.some(r => r.includes('Pan-India') || r.includes('Punjab') || r.includes('Bihar'))) {
                  return { ...m, quickReplies: undefined };
                }
                return m;
              })
            : prev.messages;
          return {
            ...prev,
            title: smartTitle,
            context: {
              ...prev.context,
              challenge: draftResult.challengeStatement,
              challengeInitialProblem: initialProblem,
              challengeProbeAnswers: probeAnswers,
              challengeExplorationNotes: explorationNotes,
              pendingChallenge: undefined,
              needsStateGrounding: false,
              detectedState: stateName,
              backendState: 'reviewing_challenge',
              lfaMatrix: updatedMat || prev.context?.lfaMatrix,
            },
            messages: [...cleanedMessages, draftMsg],
          };
        });
      };

      // =========================================================================
      // STEP 2: USER TELLS THE STATE (In response to probe.state / awaiting_state)
      // =========================================================================
      if (backendState === 'awaiting_state' || pendingChallenge) {
        const isSkippedState = /^skip\b/i.test(text.trim());
        const selectedState = isSkippedState
          ? 'India'
          : (detectedStateInInput || detectStateInText(text) || text.trim().replace(/^(in|for|across)\s+/i, '').split(/[(,]/)[0].trim() || 'India');

        try {
          localStorage.setItem(`pdc.state.${convId}`, selectedState);
        } catch {}

        const initialProblem = (activeConversation.context?.challengeInitialProblem || pendingChallenge || activeConversation.context?.challenge || text.trim()).trim();
        const maxOptionalProbes = typeof activeConversation.context?.challengeMaxProbes === 'number'
          ? activeConversation.context.challengeMaxProbes
          : 1; // 1 mandatory clarification (state) was asked -> max 1 optional probe (§2.1)

        const optionalProbe = selectOptionalChallengeProbe(initialProblem, selectedState, 0, maxOptionalProbes, []);
        if (optionalProbe) {
          const probeMsg: ChatMessage = {
            id: `msg-challenge-probe-${Date.now()}`,
            sender: 'ai',
            text: optionalProbe.question,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            quickReplies: optionalProbe.quickReplies,
            multiSelectQuickReplies: true,
          };

          setActiveConversation(prev => {
            if (!prev) return null;
            const cleanedMessages = prev.messages.map(m => {
              if (m.i18nKey === 'probe.state' || m.id.startsWith('msg-state-probe') || m.quickReplies?.some(r => r.includes('Pan-India') || r.includes('Punjab') || r.includes('Bihar'))) {
                return { ...m, quickReplies: undefined };
              }
              return m;
            });
            return {
              ...prev,
              context: {
                ...prev.context,
                challenge: initialProblem,
                challengeInitialProblem: initialProblem,
                challengeProbeAnswers: [],
                challengeProbesAsked: 1,
                challengeMaxProbes: maxOptionalProbes,
                pendingChallenge: undefined,
                needsStateGrounding: false,
                detectedState: selectedState,
                backendState: 'probing_challenge',
              },
              messages: [...cleanedMessages, probeMsg],
            };
          });
          return;
        }

        commitChallengeDraft(initialProblem, selectedState, [], [], true);
        return;
      }

      // =========================================================================
      // STEP 2B: OPTIONAL CHALLENGE PROBING (Core Product Rule §2.1)
      // =========================================================================
      if (backendState === 'probing_challenge') {
        const stateName = knownState || 'your state';
        const initialProblem = activeConversation.context?.challengeInitialProblem || activeConversation.context?.challenge || '';
        const prevAnswers: string[] = activeConversation.context?.challengeProbeAnswers || [];
        const probesAsked: number = activeConversation.context?.challengeProbesAsked || 1;
        const maxProbes: number = activeConversation.context?.challengeMaxProbes ?? 2;
        const isSkip = /^(skip|draft now|skip and draft now)/i.test(text.trim());

        const nextAnswers = isSkip ? prevAnswers : [...prevAnswers, text.trim()];
        if (!isSkip && probesAsked < maxProbes) {
          const nextProbe = selectOptionalChallengeProbe(initialProblem, stateName, probesAsked, maxProbes, nextAnswers);
          if (nextProbe) {
            const probeMsg: ChatMessage = {
              id: `msg-challenge-probe-${Date.now()}`,
              sender: 'ai',
              text: nextProbe.question,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              quickReplies: nextProbe.quickReplies,
              multiSelectQuickReplies: true,
            };
            setActiveConversation(prev => {
              if (!prev) return null;
              return {
                ...prev,
                context: {
                  ...prev.context,
                  challengeProbeAnswers: nextAnswers,
                  challengeProbesAsked: probesAsked + 1,
                },
                messages: [...prev.messages, probeMsg],
              };
            });
            return;
          }
        }

        commitChallengeDraft(initialProblem, stateName, nextAnswers, []);
        return;
      }

      // =========================================================================
      // STEP 2C & 2D: REVIEWING / EXPLORING CHALLENGE STATEMENT (§2.3, §3.4, §6.5)
      // =========================================================================
      if (backendState === 'reviewing_challenge' || backendState === 'exploring_challenge') {
        const stateName = knownState || 'your state';
        const initialProblem = activeConversation.context?.challengeInitialProblem || activeConversation.context?.challenge || '';
        const probeAnswers: string[] = activeConversation.context?.challengeProbeAnswers || [];
        const explorationNotes: string[] = activeConversation.context?.challengeExplorationNotes || [];
        const lowerTrim = text.trim().toLowerCase();

        if (/^(accept|accept & continue|looks good|continue|proceed|done|next)/i.test(lowerTrim)) {
          const finalChallenge = activeConversation.context?.lfaMatrix?.challengeStatement || activeConversation.context?.challenge || initialProblem;
          // Free-flowing text, not a chip picker: the user writes their intended
          // impact in their own words. Follow-up questions are only asked if what
          // they wrote is vague, institutional-only or off-topic. A single 'Skip'
          // quick reply keeps the composer dock visible (same UI as the state /
          // challenge / impact probe questions) and lets the user skip drafting.
          const impactAskMsg: ChatMessage = {
            id: `msg-impact-ask-${Date.now()}`,
            sender: 'ai',
            text: getLocalizedText('ask.impact', currentLang, { STATE: stateName, CHALLENGE: finalChallenge }),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            i18nKey: 'ask.impact',
            i18nVariables: { STATE: stateName, CHALLENGE: finalChallenge },
            quickReplies: ['Skip'],
          };
          setActiveConversation(prev => {
            if (!prev) return null;
            return {
              ...prev,
              context: {
                ...prev.context,
                backendState: 'awaiting_impact',
              },
              messages: [...prev.messages, impactAskMsg],
            };
          });
          return;
        }

        if (/^(edit|explore further)$/i.test(lowerTrim)) {
          const exploreMsg: ChatMessage = {
            id: `msg-challenge-explore-${Date.now()}`,
            sender: 'ai',
            text: `How would you like to edit your **Challenge Statement** for **${stateName}**?\n- Contributing factors & classroom/school conditions\n- How different stakeholders experience this challenge\n- Existing strengths or schools where this is less evident\n\nType your updated challenge or specific edits below, or pick an area to adjust:`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            quickReplies: [
              'Contributing factors & classroom conditions',
              'Stakeholder perspectives (teachers, parents, leaders)',
              'Draft updated statement',
            ],
          };
          setActiveConversation(prev => {
            if (!prev) return null;
            return {
              ...prev,
              context: {
                ...prev.context,
                backendState: 'exploring_challenge',
              },
              messages: [...prev.messages, exploreMsg],
            };
          });
          return;
        }

        if (/^draft updated statement$/i.test(lowerTrim)) {
          commitChallengeDraft(initialProblem, stateName, probeAnswers, explorationNotes);
          return;
        }

        // User selected an exploration prompt or typed a refinement/observation
        if (
          backendState === 'exploring_challenge' &&
          (/^(contributing factors|stakeholder perspectives)/i.test(lowerTrim))
        ) {
          const followUp = lowerTrim.startsWith('contributing')
            ? `What specific classroom practices, resource gaps, or school conditions seem to be driving this challenge in **${stateName}**?`
            : `How do teachers, school leaders, or parents currently experience or describe this challenge in **${stateName}**?`;
          const followUpMsg: ChatMessage = {
            id: `msg-challenge-explore-q-${Date.now()}`,
            sender: 'ai',
            text: followUp,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            quickReplies: ['Draft updated statement'],
          };
          setActiveConversation(prev => (prev ? { ...prev, messages: [...prev.messages, followUpMsg] } : null));
          return;
        }

        const nextNotes = [...explorationNotes, text.trim()];
        commitChallengeDraft(initialProblem, stateName, probeAnswers, nextNotes);
        return;
      }

      // =========================================================================
      // STEP 1: INITIAL CHALLENGE DEFINITION (Run BEFORE impact check ONLY when
      // we haven't already recorded a challenge, asked for impact, or grounded state!)
      // =========================================================================
      const hasAskedForImpact = activeConversation.messages.some(
        (m) => m.i18nKey === 'ask.impact' || m.id.startsWith('msg-impact-ask-')
      );
      const isInitialChallengeStage = (
        !activeConversation.context?.challenge &&
        !hasAskedForImpact &&
        !knownState
      ) || (backendState === 'awaiting_challenge' && !hasAskedForImpact && !knownState);
      const isChallenge = isChallengeIntent(text, activeConversation.context);
      if (isInitialChallengeStage && isChallenge && !activeConversation.context?.lfaMatrix?.outcomes?.length) {
        // 1A. State was ALREADY mentioned in the initial challenge! (0 mandatory clarifications -> max 2 optional probes)
        if (detectedStateInInput) {
          const stateName = detectedStateInInput;
          try {
            localStorage.setItem(`pdc.state.${convId}`, stateName);
          } catch {}

          const optionalProbe = selectOptionalChallengeProbe(text.trim(), stateName, 0, 2, []);
          if (optionalProbe) {
            const probeMsg: ChatMessage = {
              id: `msg-challenge-probe-${Date.now()}`,
              sender: 'ai',
              text: optionalProbe.question,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              quickReplies: optionalProbe.quickReplies,
              multiSelectQuickReplies: true,
            };
            setActiveConversation(prev => {
              if (!prev) return null;
              return {
                ...prev,
                context: {
                  ...prev.context,
                  challenge: text.trim(),
                  challengeInitialProblem: text.trim(),
                  challengeProbeAnswers: [],
                  challengeProbesAsked: 1,
                  challengeMaxProbes: 2,
                  needsStateGrounding: false,
                  detectedState: stateName,
                  backendState: 'probing_challenge',
                },
                messages: [...prev.messages, probeMsg],
              };
            });
            return;
          }

          commitChallengeDraft(text.trim(), stateName, [], []);
          return;
        }

        // 1B. State was NOT mentioned -> Ask state (1 mandatory clarification -> max 1 optional probe afterwards)
        const stateProbeMsg: ChatMessage = {
          id: `msg-state-probe-${Date.now()}`,
          sender: 'ai',
          text: getLocalizedText('probe.state', currentLang, { CHALLENGE: text.trim() }),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          i18nKey: 'probe.state',
          i18nVariables: { CHALLENGE: text.trim() },
          quickReplies: [
            "Punjab",
            "Rajasthan",
            "Bihar",
            "India / Nationwide",
            "Skip"
          ]
        };

        const currentMat = activeConversation.context?.lfaMatrix;
        if (currentMat) {
          const updatedMat = { ...currentMat, challengeStatement: text.trim() };
          updateLFAMatrix(updatedMat, 'Challenge recorded (Needs State Grounding)');
        }

        setActiveConversation(prev => {
          if (!prev) return null;
          return {
            ...prev,
            context: {
              ...prev.context,
              challenge: text.trim(),
              challengeInitialProblem: text.trim(),
              challengeMaxProbes: 1,
              pendingChallenge: text.trim(),
              needsStateGrounding: true,
              backendState: 'awaiting_state',
            },
            messages: [...prev.messages, stateProbeMsg],
          };
        });
        return;
      }

      // Applies the text the user typed as their new Impact Statement and asks
      // for fresh indicators (the old ones no longer describe the new wording).
      const applyImpactStatementEdit = (rawText: string): boolean => {
        const statements = rawText
          .split(/\s*;\s*|\n+/g)
          .map((s: string) => s.trim().replace(/^[-*\u2022\d.]+\s*/, ''))
          .filter(Boolean)
          .map((s: string) => (/[.!?]$/.test(s) ? s : `${s}.`));

        if (statements.length === 0) return false;

        const currentMat = activeConversation.context?.lfaMatrix;
        const nextStatementText = statements.join('\n\n');

        if (currentMat) {
          updateLFAMatrix(
            {
              ...currentMat,
              impact: { ...currentMat.impact, statement: nextStatementText },
              goal: statements[0],
            },
            'Impact statement updated',
            false
          );
        }

        setActiveConversation(prev =>
          prev
            ? {
                ...prev,
                context: {
                  ...prev.context,
                  expectedChange: nextStatementText,
                },
              }
            : prev
        );

        requestImpactIndicators(statements, { resetIndicators: true });
        return true;
      };

      // =========================================================================
      // STEP 3B: REVIEWING IMPACT STATEMENT & INDICATORS (Accept & Continue / Edit)
      // =========================================================================
      if (backendState === 'reviewing_impact') {
        const lowerTrim = text.trim().toLowerCase();

        if (/^(accept|accept & continue|looks good|continue|proceed|done|next)/i.test(lowerTrim)) {
          openStakeholderSelection(convId);
          return;
        }

        if (/^edit$/i.test(lowerTrim)) {
          const editChoiceMsg: ChatMessage = {
            id: `msg-impact-edit-choice-${Date.now()}`,
            sender: 'ai',
            text: `What would you like to update — your **Impact Statements** or **Impact Indicators**? Choose an option below or type your updated impact statement directly:`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            quickReplies: [
              'Edit Impact Statements',
              'Edit Impact Indicators',
              'Accept & continue',
            ],
          };
          setActiveConversation(prev => (prev ? { ...prev, messages: [...prev.messages, editChoiceMsg] } : null));
          return;
        }

        if (/^edit impact statements?$/i.test(lowerTrim)) {
          requestImpactStatementSelection();
          return;
        }

        if (/^(edit|re-?select) impact indicators?$/i.test(lowerTrim)) {
          requestImpactIndicators(undefined, { resetIndicators: false });
          return;
        }

        // Anything else the user types here is their own wording for the
        // Impact Statement, so apply it directly instead of opening a card.
        if (applyImpactStatementEdit(text)) return;
      }

      // =========================================================================
      // STEP 4B: REVIEWING SELECTED STAKEHOLDERS (Accept & Continue / Edit)
      // =========================================================================
      if (backendState === 'reviewing_stakeholders') {
        const lowerTrim = text.trim().toLowerCase();
        const savedStakeholders: string[] =
          activeConversation.context?.stakeholders ||
          (activeConversation.context?.lfaMatrix?.personas || []).map((p: any) => p?.role).filter(Boolean);
        const savedCustomDetails = activeConversation.context?.stakeholderCustomDetails;

        if (/^(accept|accept & continue|looks good|continue|proceed|done|next|build framework)/i.test(lowerTrim)) {
          await confirmStakeholders(savedStakeholders, savedCustomDetails, true);
          return;
        }

        if (/^edit$/i.test(lowerTrim)) {
          openStakeholderSelection(convId, true);
          return;
        }

        const currentMat = activeConversation.context?.lfaMatrix;
        if (currentMat) {
          const refinement = handleConversationalRefinement(text, currentMat);
          const nextStakeholders = refinement.updatedMatrix.personas.map((p: any) => p.role).filter(Boolean);
          updateLFAMatrix(refinement.updatedMatrix, 'Updated Stakeholder Selection', false);
          const refinedReviewMsg: ChatMessage = {
            id: `msg-stakeholders-refined-${Date.now()}`,
            sender: 'ai',
            text: `${refinement.responseMessage}\n\nYou can make further edits, select **Edit** to open the selector, or click **Accept & continue** to synthesize your Logical Framework.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            quickReplies: ['Accept & continue', 'Edit'],
          };
          setActiveConversation(prev => {
            if (!prev) return null;
            return {
              ...prev,
              context: {
                ...prev.context,
                backendState: 'reviewing_stakeholders',
                stakeholders: nextStakeholders,
                lfaMatrix: refinement.updatedMatrix,
              },
              messages: [...prev.messages, refinedReviewMsg],
            };
          });
          return;
        }
      }

      // =========================================================================
      // STEP 3A: FREE-TEXT EDIT OF THE IMPACT STATEMENT
      // The user asked to edit the Impact Statement, so whatever they type (or
      // dictate) next is the new statement. No suggestion card, no probing.
      // =========================================================================
      if (backendState === 'editing_impact_statement') {
        applyImpactStatementEdit(text);
        return;
      }

      // =========================================================================
      // STEP 3: USER TELLS THE INTENDED IMPACT (1-round selective probe + simultaneous Impact & Indicators)
      // =========================================================================
      const isImpactInput = (
        backendState === 'awaiting_impact' || 
        backendState === 'probing_impact' ||
        backendState === 'reviewing_impact' || 
        hasAskedForImpact ||
        (Boolean(activeConversation.context?.challenge) && isImpactIntent(text))
      );

      if (isImpactInput && !activeConversation.context?.lfaMatrix?.outcomes?.length) {
        // Only ask for state if state was genuinely never provided AND we are not already in awaiting_impact
        if (!knownState && backendState !== 'awaiting_impact' && backendState !== 'probing_impact' && backendState !== 'reviewing_impact' && !hasAskedForImpact) {
          const challengeSoFar = activeConversation.context?.challenge || text.trim();
          const stateProbeMsg: ChatMessage = {
            id: `msg-state-probe-${Date.now()}`,
            sender: 'ai',
            text: getLocalizedText('probe.state', currentLang, { CHALLENGE: challengeSoFar }),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            i18nKey: 'probe.state',
            i18nVariables: { CHALLENGE: challengeSoFar },
            quickReplies: [
              "Punjab",
              "Rajasthan",
              "Bihar",
              "India / Nationwide",
              "Skip"
            ]
          };

          setActiveConversation(prev => {
            if (!prev) return null;
            return {
              ...prev,
              context: {
                ...prev.context,
                challenge: challengeSoFar,
                pendingChallenge: challengeSoFar,
                needsStateGrounding: true,
                backendState: 'awaiting_state',
              },
              messages: [...prev.messages, stateProbeMsg],
            };
          });
          return;
        }

        const activeState = knownState || 'your state';
        const challengeText = activeConversation.context?.challenge || `Programme Design in ${activeState}`;

        // 1-round selective probe (§2.5, §2.6, §3.2): only when entering from awaiting_impact
        if (backendState === 'awaiting_impact') {
          const probe = selectImpactProbes(text, challengeText, activeState);
          if (probe) {
            const probeMsg: ChatMessage = {
              id: `msg-impact-probe-${Date.now()}`,
              sender: 'ai',
              text:
                `${probe.questions.join('\n\n')}\n\n` +
                `*Answering these questions may help make your Impact and Impact Indicators more meaningful and contextualised. You can also skip and generate an initial draft.*`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              quickReplies: probe.quickReplies,
              multiSelectQuickReplies: true,
            };
            setActiveConversation(prev => {
              if (!prev) return null;
              return {
                ...prev,
                context: {
                  ...prev.context,
                  impactInitialInput: text.trim(),
                  backendState: 'probing_impact',
                },
                messages: [...prev.messages, probeMsg],
              };
            });
            return;
          }
        }

        const initialImpactInput =
          backendState === 'probing_impact'
            ? (activeConversation.context?.impactInitialInput || text.trim())
            : text.trim();
        const probeAnswers =
          backendState === 'probing_impact' && !/^(skip|draft now|skip and draft now)/i.test(text.trim())
            ? [text.trim()]
            : [];

        const isDirectSkip = /^(skip|draft now|skip and draft now)/i.test(initialImpactInput.trim());

        // The user's own wording is what they should see back. When they answer a
        // probe with a full statement, use that verbatim instead of synthesizing.
        // (The earlier vague/off-topic text they typed is only a fallback.)
        const looksLikeFullStatement = (value: string) => {
          const trimmed = value.trim();
          if (!trimmed) return false;
          const words = trimmed.split(/\s+/).length;
          return (
            words >= 8 &&
            /\b(child|children|student|students|learner|learners|youth|adolescent|teacher|teachers|school|schools)\b/i.test(trimmed)
          );
        };
        const statementSource =
          probeAnswers.length > 0 && !isDirectSkip && looksLikeFullStatement(probeAnswers[probeAnswers.length - 1])
            ? probeAnswers[probeAnswers.length - 1]
            : initialImpactInput;

        const explicitStatements =
          !isDirectSkip &&
          (statementSource.includes(';') || statementSource.includes('\n') || looksLikeFullStatement(statementSource))
            ? statementSource
                .split(/\s*;\s*|\n+/g)
                .map((s: string) => s.trim())
                .filter((s: string) => s && !/^(skip|draft now|skip and draft now)/i.test(s))
                .map((s: string) => (/[.!?]$/.test(s) ? s : `${s}.`))
            : [];

        const synth: SynthesizedImpactDraft = explicitStatements.length > 0
          ? {
              items: explicitStatements.map((stmt: string) => ({
                domain: 'Learning' as const,
                statement: stmt.endsWith('.') ? stmt : `${stmt}.`,
                indicators: generateImpactIndicatorOptions([stmt], activeState, challengeText).slice(0, 2),
              })),
              combinedStatements: explicitStatements
                .map((s: string) => (s.endsWith('.') ? s : `${s}.`))
                .join('\n\n'),
              combinedIndicators: '',
            }
          : synthesizeImpactAndIndicators(
              initialImpactInput,
              challengeText,
              activeState,
              probeAnswers
            );

        const impactStatements = synth.items.map(i => i.statement);
        const primaryImpact = impactStatements[0];

        const currentMat = activeConversation.context?.lfaMatrix;
        const smartTitle = activeConversation.title && activeConversation.title !== 'New Document'
          ? activeConversation.title
          : generateSmartChatName(challengeText, activeState);

        const updatedMat: LFAMatrix = currentMat
          ? {
              ...currentMat,
              title: smartTitle,
              challengeStatement: challengeText,
              impact: {
                statement: synth.combinedStatements,
                indicators: '',
              },
              goal: primaryImpact,
            }
          : {
              title: smartTitle,
              frameworkType: 'Foundational Literacy & Numeracy (FLN)',
              challengeStatement: challengeText,
              impact: {
                statement: synth.combinedStatements,
                indicators: '',
              },
              goal: primaryImpact,
              personas: [],
              outcomes: [],
              activities: [],
              outputs: [],
              resources: [],
              assumptions: [],
              risks: [],
            };

        updateLFAMatrix(updatedMat, 'Intended Impact & Impact Indicators drafted');

        pdcApiService.postMessage(convId, { text: primaryImpact }).catch(err => {
          console.warn('[ChatContext] backend post error on impact statement:', err);
        });

        setConversations(prev => prev.map(c => c.id === convId ? { ...c, title: smartTitle } : c));
        pdcApiService.patchTitle(convId, smartTitle).catch(() => {});

        // Generate grouped Impact Indicator options (1–2 synthesized + alternatives per statement)
        const impactGroups = synth.items.map((item) => {
          const alts = generateImpactIndicatorOptions([item.statement], activeState, challengeText);
          const merged = Array.from(new Set([...item.indicators, ...alts])).slice(0, 6);
          return {
            impactStatement: item.statement,
            options: merged,
          };
        });
        const indicatorOptions = impactGroups.flatMap((g) => g.options);

        const tableRows = synth.items
          .map((item) => `| ${item.statement} | ${item.indicators.join('; ')} |`)
          .join('\n');

        const indicatorsPromptMsg: ChatMessage = {
          id: `msg-impact-indicators-${Date.now()}`,
          sender: 'ai',
          text:
            `Here is your drafted **Impact** and suggested **Impact Indicators** for **${activeState}**:\n\n` +
            `| Impact | Suggested Impact Indicators |\n| --- | --- |\n${tableRows}\n\n` +
            `Please select the indicators you want to track below (or add your own custom indicators), or click **Skip** to proceed to Stakeholders and revisit indicators later.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sources: getDefaultSources(activeState, updatedMat.frameworkType || 'Foundational Literacy'),
          specificOutput: {
            type: 'impact_indicators_selection',
            impactHeader: 'Intended Impact',
            impactStatements,
            indicatorOptions,
            impactGroups,
          },
        };

        setActiveConversation(prev => {
          if (!prev) return null;
          const cleaned = prev.messages.map(m =>
            m.specificOutput?.type === 'impact_statement_selection'
              ? { ...m, specificOutput: undefined }
              : m
          );
          return {
            ...prev,
            title: smartTitle,
            context: {
              ...prev.context,
              challenge: challengeText,
              pendingChallenge: undefined,
              needsStateGrounding: false,
              detectedState: activeState,
              backendState: 'selecting_impact_indicators',
              expectedChange: synth.combinedStatements,
              lfaMatrix: updatedMat,
            },
            messages: [...cleaned, indicatorsPromptMsg],
          };
        });
        return;
      }

      // Handle Alignment / Update with AI / Stakeholder Recommendation requests
      const isAlignmentOrSuggestionRequest =
        /^(please\s+)?(review|align|suggest)\b/i.test(text.trim()) &&
        /(align|recent edits|updated|stakeholder)/i.test(text);

      if (isAlignmentOrSuggestionRequest) {
        const currentMat = activeConversation.context?.lfaMatrix;
        const activeState = knownState || 'your state';
        const challengeText = currentMat?.challengeStatement || activeConversation.context?.challenge || '';
        const currentPersonas = currentMat?.personas || [];
        const currentRoles = (
          currentPersonas.map((p: any) => p.role) ||
          activeConversation.context?.stakeholders ||
          []
        );
        const currentRolesLower = currentRoles.map((r: string) => r.toLowerCase());

        // Only look at the section(s) named as the target. The trailing clause
        // ("...to align with the updated <source>") mentions the section that
        // triggered the review, which must not be mistaken for a target —
        // otherwise updating Inputs would also rewrite Outcomes just because
        // the source label said "Outcomes & Outcome Indicators".
        const targetText = text.replace(
          /\s+(to align with|with the updated|with my recent edits|based on the updated)[\s\S]*$/i,
          ''
        );
        const mentionsStakeholders = /stakeholder/i.test(targetText);
        const isStakeholderSuggestion =
          mentionsStakeholders && /^(please\s+)?suggest\b/i.test(text.trim());
        const wantsImpact = !isStakeholderSuggestion && /\bimpact\b/i.test(targetText);
        const wantsOutcomes = !isStakeholderSuggestion && /\boutcome/i.test(targetText);
        const wantsActivities = !isStakeholderSuggestion && /\bactivit/i.test(targetText);
        const wantsOutputs = !isStakeholderSuggestion && /\boutput/i.test(targetText);
        const wantsInputs = !isStakeholderSuggestion && /\b(input|resource)/i.test(targetText);

        // One 'Update with AI' click on a section re-aligns its whole downstream
        // chain (impact -> outcomes -> activities -> outputs -> inputs), so the
        // framework stays coherent without clearing each amber section by hand.
        const requestedSectionIds: string[] = [];
        // section-impact is deliberately not pushed: the AI never rewrites the
        // impact statement/indicators, so asking about it must not cascade a
        // rewrite of downstream sections either — it only prompts the user.
        if (wantsOutcomes) requestedSectionIds.push('section-outcomes');
        if (wantsActivities) requestedSectionIds.push('section-activities');
        if (wantsOutputs) requestedSectionIds.push('section-outputs');
        if (wantsInputs) requestedSectionIds.push('section-inputs');
        const expandedSectionIds = expandWithDownstreamSections(requestedSectionIds);

        const alignOutcomes = expandedSectionIds.includes('section-outcomes');
        const alignActivities = expandedSectionIds.includes('section-activities');
        const alignOutputs = expandedSectionIds.includes('section-outputs');
        const alignInputs = expandedSectionIds.includes('section-inputs');

        let updatedMat: LFAMatrix | undefined = currentMat ? { ...currentMat } : undefined;
        const updatedSections: string[] = [];
        // Section ids the AI actually re-aligned in this turn. Only these come
        // off the amber pending list; everything else stays until the user
        // itself clears it (Align all with AI / Dismiss / Reviewed).
        const alignedSectionIds: string[] = [];

        if (updatedMat) {
          // The impact statement and indicators are user-owned: the AI only
          // prompts the user to review them (see userOwnedPrompts below) and
          // never rewrites them here.
          const nextImpactStmt = updatedMat.impact?.statement || activeConversation.context?.expectedChange || '';

          const nonBeneficiaryPersonas = (updatedMat.personas || []).filter(
            p => !isBeneficiaryStakeholder(p.role)
          );

          if (alignOutcomes && nonBeneficiaryPersonas.length > 0) {
            updatedMat = {
              ...updatedMat,
              outcomes: nonBeneficiaryPersonas.map((p, idx) => {
                const ws = synthesizeStakeholderWorkstream(p.role, challengeText, nextImpactStmt, p.responsibilities);
                return {
                  id: `outcome-aligned-${Date.now()}-${idx}`,
                  statement: ws.outcomeStatement,
                  indicator: ws.outcomeIndicator,
                  meansOfVerification: ws.meansOfVerification,
                };
              }),
            };
            updatedSections.push('Outcomes & Outcome Indicators');
            alignedSectionIds.push('section-outcomes');
          }

          if (alignActivities && nonBeneficiaryPersonas.length > 0) {
            updatedMat = {
              ...updatedMat,
              activities: nonBeneficiaryPersonas.map((p, idx) => {
                const ws = synthesizeStakeholderWorkstream(p.role, challengeText, nextImpactStmt, p.responsibilities);
                return {
                  id: `act-aligned-${Date.now()}-${idx}`,
                  description: ws.activityDescription,
                  metric: ws.activityMetric,
                };
              }),
            };
            updatedSections.push('Activities');
            alignedSectionIds.push('section-activities');
          }

          if (alignOutputs && nonBeneficiaryPersonas.length > 0) {
            updatedMat = {
              ...updatedMat,
              outputs: nonBeneficiaryPersonas.map((p, idx) => {
                const ws = synthesizeStakeholderWorkstream(p.role, challengeText, nextImpactStmt, p.responsibilities);
                return {
                  id: `out-aligned-${Date.now()}-${idx}`,
                  statement: ws.outputStatement,
                  indicator: deriveOutputIndicator(ws.outputStatement, activeState, 'schools'),
                  meansOfVerification: 'Delivery receipts, school/centre visit logs & programme dashboard records',
                };
              }),
            };
            updatedSections.push('Outputs');
            alignedSectionIds.push('section-outputs');
          }

          if (alignInputs) {
            updatedMat = {
              ...updatedMat,
              resources: synthesizeInputsAndResources(challengeText, nextImpactStmt, currentRoles),
            };
            updatedSections.push('Inputs & Resources');
            alignedSectionIds.push('section-inputs');
          }
        }

        const recommended = KNOWN_STAKEHOLDERS.filter(
          k => !currentRolesLower.some((r: string) => r.includes(k.shortKey) || k.canonicalName.toLowerCase().includes(r))
        ).slice(0, 3);

        const recLines = recommended.length > 0
          ? recommended
              .map(k => `- **${k.canonicalName}**: ${k.responsibilities} *(Adding them can strengthen outcomes like: "${k.outcomeStmt}")*`)
              .join('\n')
          : '- Your current stakeholder selection already covers the core school, cluster, and community roles.';

        const updatedSummary = updatedSections.length > 0
          ? `I've updated **${updatedSections.join(', ')}** on the right panel to align with your latest changes.`
          : '';

        // Sections the AI never edits — Challenge, Impact statement/indicators
        // and Stakeholders are the user's own inputs/selections. The AI only
        // prompts them to review/update (and they are free to ignore it).
        const userOwnedPrompts: string[] = [];

        if (wantsImpact) {
          userOwnedPrompts.push(
            `**Impact & Impact Indicators** — I won't change these for you: the impact statement and indicators are your call. Please review them against your latest changes and edit them yourself if they no longer fit (use **Edit** on the Impact section). You can ignore this if they still read right.`
          );
        }

        if (mentionsStakeholders) {
          userOwnedPrompts.push(
            `**Stakeholders** — I won't modify these automatically; you stay in control of who is included. Based on your updated framework, adding these could strengthen your outcomes:\n\n${recLines}\n\nYou can add any of them directly from the **Stakeholders** section on the right, or ignore this if your current set still fits.`
          );
        }

        const adviceSections = [updatedSummary, ...userOwnedPrompts].filter(Boolean).join('\n\n');

        const aiRecMsgBase = adviceSections || 'Your framework is up to date with your latest edits.';

        const existingVersions: LFAVersion[] = activeConversation.context?.versions || [];
        const versionBuilt = updatedMat && updatedSections.length > 0
          ? buildNextVersions(
              existingVersions,
              updatedMat,
              'chat_refinement',
              `AI aligned ${updatedSections.join(', ')}`
            )
          : null;

        setActiveConversation(prev => {
          if (!prev) return null;
          const prevPending = (prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>;
          const nextPending = { ...prevPending };
          alignedSectionIds.forEach(id => { delete nextPending[id]; });
          const aiRecMsg: ChatMessage = {
            id: `msg-align-advice-${Date.now()}`,
            sender: 'ai',
            text: aiRecMsgBase + formatPendingReviewNote(nextPending),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          };
          return {
            ...prev,
            context: {
              ...prev.context,
              lfaMatrix: updatedMat || prev.context?.lfaMatrix,
              expectedChange: updatedMat?.impact?.statement || prev.context?.expectedChange,
              versions: versionBuilt ? versionBuilt.nextVersions : prev.context?.versions,
              activeVersionId: versionBuilt ? versionBuilt.activeVersion.id : prev.context?.activeVersionId,
              pendingReviewSections: nextPending,
            },
            messages: [...prev.messages, aiRecMsg],
          };
        });
        return;
      }

      // Handle Confirming Stakeholders State -> if user sent comma-separated stakeholders
      if (backendState === 'confirming_stakeholders') {
        const potentialStakeholders = text.split(/,|•|\n/).map(s => s.trim()).filter(Boolean);
        if (potentialStakeholders.length > 0) {
          await confirmStakeholders(potentialStakeholders);
          return;
        }
      }

      // Handle Free-Flowing Refinements when Framework is Complete or has a Matrix
      if ((backendState === 'complete' || activeConversation.context?.lfaMatrix) && activeConversation.context?.lfaMatrix) {
        const refinement = handleConversationalRefinement(text, activeConversation.context.lfaMatrix);

        // Synchronize stakeholders list from updated matrix personas
        const updatedPersonas = refinement.updatedMatrix.personas || [];
        const updatedStakeholderNames = updatedPersonas.map(p => p.role);

        // Versioning: Merge into active post-v1.0 version within 5-minute window, or create a new version
        const existingVersions: LFAVersion[] = activeConversation.context?.versions || [];
        const versionTitle = refinement.changeSummary?.item
          ? `${refinement.changeSummary.action.toUpperCase()}: ${refinement.changeSummary.item}`
          : 'Conversational Refinement';
        const { nextVersions, activeVersion: newVersion } = buildNextVersions(
          existingVersions,
          refinement.updatedMatrix,
          'chat_refinement',
          versionTitle
        );

        const editedSectionId = detectEditedSectionId(
          activeConversation.context.lfaMatrix,
          refinement.updatedMatrix
        );
        const { reviewNudge, pendingUpdates } = editedSectionId
          ? buildDownstreamReviewNudge(editedSectionId, refinement.updatedMatrix, activeConversation.context)
          : { reviewNudge: null, pendingUpdates: {} as Record<string, PendingReviewItem> };

        // Merge previous pending sections with this edit so the chat message
        // shows everything still flagged amber on the panel.
        const prevPendingBefore: Record<string, PendingReviewItem> = {
          ...((activeConversation.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>),
          ...pendingUpdates,
        };
        if (editedSectionId) delete prevPendingBefore[editedSectionId];

        const aiMsg: ChatMessage = {
          id: `msg-refine-${Date.now()}`,
          sender: 'ai',
          text: `${refinement.responseMessage}${formatPendingReviewNote(prevPendingBefore)}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          lfaMatrix: refinement.updatedMatrix,
          reviewNudge: reviewNudge || undefined,
          sources: getDefaultSources(
            activeConversation.context?.detectedState || 'State',
            refinement.updatedMatrix.frameworkType || 'Foundational Literacy'
          ),
        };

        setActiveConversation(prev => {
          if (!prev) return null;
          const prevPending = (prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>;
          const nextPending: Record<string, PendingReviewItem> = {
            ...prevPending,
            ...pendingUpdates,
          };
          if (editedSectionId) {
            delete nextPending[editedSectionId];
          }
          return {
            ...prev,
            context: {
              ...prev.context,
              lfaMatrix: refinement.updatedMatrix,
              expectedChange: refinement.updatedMatrix.impact?.statement || prev.context?.expectedChange,
              stakeholders: updatedStakeholderNames,
              versions: nextVersions,
              activeVersionId: newVersion.id,
              pendingReviewSections: nextPending,
            },
            messages: [...prev.messages, aiMsg],
          };
        });

        // If the user added or changed an Impact Statement (not just an indicator),
        // prompt them to select Impact Indicators themselves (just for the newly added statement).
        if (refinement.changeSummary.section === 'impact' && !/impact indicator/i.test(text)) {
          if (refinement.changeSummary.action === 'add' && refinement.changeSummary.item) {
            setTimeout(() => {
              requestImpactIndicators([refinement.changeSummary.item], {
                resetIndicators: false,
                appendIndicators: true,
              });
            }, 60);
          } else if (refinement.changeSummary.action === 'modify') {
            const nextStatements = (refinement.updatedMatrix.impact?.statement || '')
              .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
              .map(s => s.trim())
              .filter(Boolean);
            if (nextStatements.length > 0) {
              setTimeout(() => {
                requestImpactIndicators(nextStatements, { resetIndicators: true });
              }, 60);
            }
          }
        }
        return;
      }

      // Normal message post to real backend
      try {
        const res = await pdcApiService.postMessage(convId, { text });

        // If run triggered
        if (res.run_id) {
          pollRunStatus(res.run_id, convId, text);
        }

        // Reload updated conversation state
        await loadFullConversation(convId, activeConversation.context?.lfaMatrix);
        // Update conversations list title if changed
        if (res.conversation?.title) {
          setConversations(prev =>
            prev.map(c => (c.id === convId ? { ...c, title: res.conversation.title } : c))
          );
        }
      } catch (postErr: any) {
        console.warn('[ChatContext] backend postMessage returned error, evaluating fallback/refinement:', postErr?.message);
        
        // If the backend reports 500, 409, conflict, or if we have a compiled matrix, handle gracefully!
        const currentMat = activeConversation.context?.lfaMatrix;
        if (currentMat) {
          const refinement = handleConversationalRefinement(text, currentMat);
          const editedSectionId = detectEditedSectionId(currentMat, refinement.updatedMatrix);
          const { reviewNudge, pendingUpdates } = editedSectionId
            ? buildDownstreamReviewNudge(editedSectionId, refinement.updatedMatrix, activeConversation.context)
            : { reviewNudge: null, pendingUpdates: {} as Record<string, PendingReviewItem> };

          setActiveConversation(prev => {
            if (!prev) return null;
            const prevPending = (prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>;
            const nextPending: Record<string, PendingReviewItem> = { ...prevPending, ...pendingUpdates };
            if (editedSectionId) delete nextPending[editedSectionId];
            const aiMsg: ChatMessage = {
              id: `msg-refine-${Date.now()}`,
              sender: 'ai',
              text: `${refinement.responseMessage}${formatPendingReviewNote(nextPending)}`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              lfaMatrix: refinement.updatedMatrix,
              reviewNudge: reviewNudge || undefined,
              sources: getDefaultSources(
                activeConversation.context?.detectedState || 'State',
                refinement.updatedMatrix.frameworkType || 'Foundational Literacy'
              ),
            };
            return {
              ...prev,
              context: {
                ...prev.context,
                lfaMatrix: refinement.updatedMatrix,
                pendingReviewSections: nextPending,
              },
              messages: [...prev.messages, aiMsg],
            };
          });
          return;
        }

        // If no matrix exists and backend threw 500, display a helpful recovery card instead of breaking the chat
        const errorRecoveryMsg: ChatMessage = {
          id: `msg-err-${Date.now()}`,
          sender: 'ai',
          text: `I encountered an unexpected server delay processing: *"${text}"*.\n\nPlease click below to re-submit your challenge or start a fresh design session:`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          quickReplies: [
            "We want to improve Grade 2-3 oral reading fluency across 300 government primary schools in Rajasthan over 12 months.",
            "Start a new session"
          ]
        };

        setActiveConversation(prev => {
          if (!prev) return null;
          return {
            ...prev,
            messages: [...prev.messages, errorRecoveryMsg],
          };
        });
      }
    } catch (err) {
      console.error('[ChatContext] sendMessage error:', err);
    } finally {
      setSending(false);
    }
  };

  const confirmImpact = async (scopeAnswers?: Array<{ id: string; answer?: string | null }>) => {
    if (!activeConversation) return;
    const convId = activeConversation.id;
    setSending(true);

    const activeState = activeConversation.context?.detectedState || detectStateInText(activeConversation.context?.challenge || '') || 'your state';
    const stakeholdersMsg: ChatMessage = {
      id: `msg-stakeholders-${Date.now()}`,
      sender: 'ai',
      text: getLocalizedText('confirm.stakeholders', currentLang, { STATE: activeState }),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      i18nKey: 'confirm.stakeholders',
      i18nVariables: { STATE: activeState },
      specificOutput: {
        type: 'confirming_stakeholders',
        suggestedStakeholders: [
          'Students',
          'Teachers',
          'School Leaders (HTs/HMs)',
          'Cluster Resource Persons (CRPs)',
          'Academic Resource Persons (ARPs)',
          'District Institute of Education and Training (DIET)',
          'State Council of Educational Research & Training (SCERT)',
          'Parents & SMC Members'
        ]
      }
    };

    setActiveConversation(prev => {
      if (!prev) return null;
      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'confirming_stakeholders',
        },
        messages: [...prev.messages, stakeholdersMsg],
      };
    });

    try {
      await pdcApiService.confirmImpact(convId, { scope_answers: scopeAnswers });
    } catch (err) {
      console.warn('[ChatContext] backend confirmImpact error (using companion state):', err);
    } finally {
      setSending(false);
    }
  };

  const proceedToStakeholders = (selectedIndicators: string[] | null, targetConvId?: string) => {
    if (!activeConversation) return;
    // If the user left this document mid-way, never write this document's state into
    // whichever document happens to be open now.
    if (targetConvId && activeConversationIdRef.current !== targetConvId) return;
    const activeState = activeConversation.context?.detectedState || detectStateInText(activeConversation.context?.challenge || '') || 'your state';
    const expectedChange = activeConversation.context?.expectedChange || activeConversation.context?.lfaMatrix?.impact?.statement || '';
    const impactLines = expectedChange.split('\n\n').map((s: string) => s.trim()).filter(Boolean);
    const formattedImpacts = impactLines.map((imp: string) => `> *"${imp}"*`).join('\n');

    const currentMat = activeConversation.context?.lfaMatrix;
    const isAppending = Boolean(activeConversation.context?.appendImpactIndicators);
    let updatedMat = currentMat;
    if (currentMat && selectedIndicators && selectedIndicators.length > 0) {
      const existingList = isAppending
        ? String(currentMat.impact?.indicators || '')
            .split('\n')
            .map(s => s.replace(/^[•\-*]\s*/, '').trim())
            .filter(Boolean)
        : [];
      const mergedIndicators = isAppending
        ? Array.from(new Set([...existingList, ...selectedIndicators]))
        : selectedIndicators;
      updatedMat = {
        ...currentMat,
        impact: {
          ...currentMat.impact,
          indicators: mergedIndicators.join('\n'),
        },
      };
      updateLFAMatrix(updatedMat, `Selected ${selectedIndicators.length} Impact Indicator${selectedIndicators.length > 1 ? 's' : ''}`, false);
    }

    // The "Selected Impact Indicators" user message is added when the card is dismissed
    // (immediately on Done), so it is not duplicated here.

    // If the LFA is already complete (e.g. user added a new Impact Statement later and picked indicators),
    // save the selected indicators and stay in 'complete' rather than re-prompting for stakeholders.
    if (currentMat && currentMat.outcomes && currentMat.outcomes.length > 0) {
      const doneMsg: ChatMessage = {
        id: `msg-impact-ind-done-${Date.now()}`,
        sender: 'ai',
        text: selectedIndicators && selectedIndicators.length > 0
          ? `Updated **${selectedIndicators.length} Impact Indicator${selectedIndicators.length > 1 ? 's' : ''}** on the right panel.`
          : `Kept your existing Impact Indicators — you can select or update them anytime from the Impact section on the right.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setActiveConversation(prev => {
        if (!prev) return null;
        const cleanedMessages = prev.messages.map(m =>
          m.specificOutput?.type === 'impact_indicators_selection'
            ? { ...m, specificOutput: undefined }
            : m
        );
        const prevPending = { ...((prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>) };
        delete prevPending['section-impact'];
        return {
          ...prev,
          context: {
            ...prev.context,
            backendState: 'complete',
            appendImpactIndicators: false,
            pendingReviewSections: prevPending,
            lfaMatrix: updatedMat || prev.context?.lfaMatrix,
          },
          messages: [...cleanedMessages, doneMsg],
        };
      });
      return;
    }

    const reviewImpactMsg: ChatMessage = {
      id: `msg-impact-review-${Date.now()}`,
      sender: 'ai',
      text:
        `Here is your confirmed **Impact Statement** and **Impact Indicators** for **${activeState}** (synced to Section 2 on the right):\n\n` +
        `${formattedImpacts}\n\n` +
        (selectedIndicators && selectedIndicators.length > 0
          ? `**Selected Indicators:**\n${selectedIndicators.map(ind => `• ${ind}`).join('\n')}\n\n`
          : `*No impact indicators selected yet — you can add them now or later.*\n\n`) +
        `You can edit these directly on the right, choose **Edit**, or click **Accept & continue** to select delivery stakeholders.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sources: getDefaultSources(activeState, currentMat?.frameworkType || 'Foundational Literacy'),
      quickReplies: ['Accept & continue', 'Edit'],
    };

    setActiveConversation(prev => {
      if (!prev) return null;
      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'impact_indicators_selection'
          ? { ...m, specificOutput: undefined }
          : m
      );
      const prevPending = { ...((prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>) };
      delete prevPending['section-impact'];
      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'reviewing_impact',
          pendingReviewSections: prevPending,
          lfaMatrix: updatedMat || prev.context?.lfaMatrix,
        },
        messages: [
          ...cleanedMessages,
          reviewImpactMsg,
        ],
      };
    });
  };

  const applyImpactStatementsSelection = (convRef: Conversation | null, selectedStatements: string[]) => {
    if (!convRef) return;
    const activeState = convRef.context?.detectedState || detectStateInText(convRef.context?.challenge || '') || 'your state';
    const targetConvId = convRef.id;
    const challengeText = convRef.context?.lfaMatrix?.challengeStatement || convRef.context?.challenge || `Programme Design in ${activeState}`;
    const combinedStatements = selectedStatements.map(s => s.trim()).filter(Boolean).join('\n\n');
    const primaryImpact = selectedStatements[0] || combinedStatements;
    const smartTitle = convRef.title && convRef.title !== 'New Document'
      ? convRef.title
      : generateSmartChatName(challengeText, activeState);

    const currentMat = convRef.context?.lfaMatrix;
    const existingStmtsNorm = String(currentMat?.impact?.statement || '')
      .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean)
      .join('\n');
    const nextStmtsNorm = selectedStatements.map((s: string) => s.trim().toLowerCase()).filter(Boolean).join('\n');
    const statementsChanged = existingStmtsNorm !== nextStmtsNorm;
    const preservedIndicators = statementsChanged ? '' : String(currentMat?.impact?.indicators || '');

    const updatedMat: LFAMatrix = currentMat
      ? {
          ...currentMat,
          title: smartTitle,
          challengeStatement: challengeText,
          impact: {
            statement: combinedStatements,
            indicators: preservedIndicators,
          },
          goal: primaryImpact,
        }
      : {
          title: smartTitle,
          frameworkType: 'Foundational Literacy & Numeracy (FLN)',
          challengeStatement: challengeText,
          impact: {
            statement: combinedStatements,
            indicators: '',
          },
          goal: primaryImpact,
          personas: [],
          outcomes: [],
          activities: [],
          outputs: [],
          resources: [],
          assumptions: [],
          risks: [],
        };

    updateLFAMatrix(updatedMat, 'Intended Impact Statement updated', false);
    pdcApiService.postMessage(targetConvId, { text: combinedStatements }).catch(err => {
      console.warn('[ChatContext] backend post error on impact statement:', err);
    });
    setConversations(prevConvs => prevConvs.map(c => c.id === targetConvId ? { ...c, title: smartTitle } : c));
    pdcApiService.patchTitle(targetConvId, smartTitle).catch(() => {});

    const impactGroups = selectedStatements.map((stmt) => ({
      impactStatement: stmt,
      options: generateImpactIndicatorOptions([stmt], activeState, challengeText),
    }));
    const indicatorOptions = impactGroups.flatMap((g) => g.options);
    const tableRows = impactGroups
      .map((g) => `| ${g.impactStatement} | ${g.options.slice(0, 2).join('; ')} |`)
      .join('\n');

    const indicatorsPromptMsg: ChatMessage = {
      id: `msg-impact-indicators-${Date.now()}`,
      sender: 'ai',
      text:
        `Here is your selected **Impact** and suggested **Impact Indicators** for **${activeState}**:\n\n` +
        `| Impact | Suggested Impact Indicators |\n| --- | --- |\n${tableRows}\n\n` +
        `Please select the indicators you want to track below (or add your own custom indicators), or click **Skip** to proceed to Stakeholders and revisit indicators later.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sources: getDefaultSources(activeState, updatedMat.frameworkType || 'Foundational Literacy'),
      specificOutput: {
        type: 'impact_indicators_selection',
        impactHeader: 'Intended Impact',
        impactStatements: selectedStatements,
        indicatorOptions,
        impactGroups,
        preSelectedIndicators: preservedIndicators
          .split('\n')
          .map((s: string) => s.replace(/^[•\-*]\s*/, '').trim())
          .filter(Boolean),
      },
    };

    setActiveConversation(curr => {
      if (!curr || curr.id !== targetConvId) return curr;
      const cleaned = curr.messages.filter(
        m => m.specificOutput?.type !== 'impact_statement_selection' && m.specificOutput?.type !== 'impact_indicators_selection'
      );
      return {
        ...curr,
        title: smartTitle,
        context: {
          ...curr.context,
          challenge: challengeText,
          pendingChallenge: undefined,
          needsStateGrounding: false,
          detectedState: activeState,
          backendState: 'selecting_impact_indicators',
          expectedChange: combinedStatements,
          lfaMatrix: updatedMat,
        },
        messages: [...cleaned, indicatorsPromptMsg],
      };
    });
  };

  const dismissImpactStatementCard = (
    convId: string,
    selectedStatements?: string[] | null
  ) => {
    const userMsg: ChatMessage | null = selectedStatements && selectedStatements.length > 0
      ? {
          id: `msg-user-impact-${Date.now()}`,
          sender: 'user',
          text: `Selected Intended Impact:\n${selectedStatements.map(s => `• ${s}`).join('\n')}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }
      : null;

    setActiveConversation(prev => {
      if (!prev || prev.id !== convId) return prev;
      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'impact_statement_selection'
          ? { ...m, specificOutput: undefined }
          : m
      );
      return {
        ...prev,
        messages: userMsg ? [...cleanedMessages, userMsg] : cleanedMessages,
      };
    });
  };

  const confirmImpactStatements = async (selectedStatements: string[]) => {
    if (!activeConversation || selectedStatements.length === 0) return;
    const convSnapshot = activeConversation;
    const targetConvId = convSnapshot.id;
    dismissImpactStatementCard(targetConvId, selectedStatements);
    setSending(true);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 650));
      applyImpactStatementsSelection(convSnapshot, selectedStatements);
    } finally {
      setSending(false);
    }
  };

  const skipImpactStatement = async () => {
    if (!activeConversation) return;
    const convSnapshot = activeConversation;
    const targetConvId = convSnapshot.id;
    const activeState = convSnapshot.context?.detectedState || detectStateInText(convSnapshot.context?.challenge || '') || 'your state';
    const challengeText = convSnapshot.context?.lfaMatrix?.challengeStatement || convSnapshot.context?.challenge || `Programme Design in ${activeState}`;
    const fallbackStatements = synthesizeImpactAndIndicators('', challengeText, activeState).items.map(i => i.statement);
    dismissImpactStatementCard(targetConvId, null);
    setSending(true);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 650));
      applyImpactStatementsSelection(convSnapshot, fallbackStatements);
    } finally {
      setSending(false);
    }
  };

  /**
   * Asks the user to type their updated Impact Statement directly in the chat
   * composer (free text) instead of picking one from a suggestion card.
   */
  const requestImpactStatementSelection = () => {
    if (!activeConversation) return;
    setActiveConversation(prev => {
      if (!prev) return prev;
      const mat = prev.context?.lfaMatrix;
      const activeState = prev.context?.detectedState || detectStateInText(prev.context?.challenge || '') || 'your state';
      const existingStatements = (mat?.impact?.statement || prev.context?.expectedChange || '')
        .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
        .map((s: string) => s.trim().replace(/^[-*\u2022\d.]+\s*/, ''))
        .filter(Boolean);

      const promptMsg: ChatMessage = {
        id: `msg-impact-edit-${Date.now()}`,
        sender: 'ai',
        text:
          `Type your updated intended **Impact Statement** for **${activeState}** below.\n\n` +
          (existingStatements.length > 0
            ? `Current statement:\n${existingStatements.map((s: string) => `> ${s}`).join('\n')}\n\n`
            : '') +
          `Describe the long-term change you want to see for children or the system. Put each extra statement on its own line if you want more than one.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      // Drop any suggestion card so the composer (free text) is shown instead.
      const cleanedMessages = prev.messages.filter(
        m => m.specificOutput?.type !== 'impact_statement_selection'
      );

      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'editing_impact_statement',
        },
        messages: [...cleanedMessages, promptMsg],
      };
    });
  };

  /**
   * Removes an interactive impact-indicator card straight away, so the chat reads
   * "Done"/"Skip" instantly while the framework generation continues in the background.
   */
  const dismissImpactIndicatorsCard = (
    convId: string,
    selectedIndicators?: string[] | null
  ) => {
    const userMsg: ChatMessage | null = selectedIndicators && selectedIndicators.length > 0
      ? {
          id: `msg-user-indicators-${Date.now()}`,
          sender: 'user',
          text: `Selected Impact Indicators:\n${selectedIndicators.map(ind => `• ${ind}`).join('\n')}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }
      : null;

    setActiveConversation(prev => {
      if (!prev || prev.id !== convId) return prev;
      const alreadyDismissed = !prev.messages.some(m => m.specificOutput?.type === 'impact_indicators_selection');
      if (alreadyDismissed) return prev;
      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'impact_indicators_selection'
          ? { ...m, specificOutput: undefined }
          : m
      );
      return {
        ...prev,
        messages: userMsg ? [...cleanedMessages, userMsg] : cleanedMessages,
      };
    });
  };

  const confirmImpactIndicators = async (selectedIndicators: string[]) => {
    if (!activeConversation) return;
    const targetConvId = activeConversation.id;
    // Dismiss the card immediately: the user is done choosing.
    dismissImpactIndicatorsCard(targetConvId, selectedIndicators);
    setSending(true);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 3200 + Math.floor(Math.random() * 1200)));
      proceedToStakeholders(selectedIndicators, targetConvId);
    } finally {
      setSending(false);
    }
  };

  const skipImpactIndicators = async () => {
    if (!activeConversation) return;
    const targetConvId = activeConversation.id;
    // Dismiss the card immediately: skipping is a decision too.
    dismissImpactIndicatorsCard(targetConvId, null);
    setSending(true);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 3000 + Math.floor(Math.random() * 1000)));
      proceedToStakeholders(null, targetConvId);
    } finally {
      setSending(false);
    }
  };

  /**
   * Asks the user to (re)select the Impact Indicators for the current impact statements.
   * Called whenever the impact statement is added, edited or regenerated in the
   * framework panel - the previously selected indicators no longer describe the new
   * statement, so fresh, statement-tailored options are offered.
   */
  const requestImpactIndicators = (
    impactStatements?: string[],
    options?: { resetIndicators?: boolean; appendIndicators?: boolean }
  ) => {
    if (!activeConversation) return;
    const incomingStatements = (impactStatements || [])
      .map(s => s.trim())
      .filter(Boolean);

    setActiveConversation(prev => {
      if (!prev) return prev;
      const mat = prev.context?.lfaMatrix;
      const rawStatement =
        (incomingStatements.length > 0 ? incomingStatements.join('\n\n') : '') ||
        mat?.impact?.statement ||
        prev.context?.expectedChange ||
        '';
      const statements: string[] = rawStatement
        .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
        .map((s: string) => s.trim().replace(/^[-*\u2022\d.]+\s*/, ''))
        .filter(Boolean);
      if (statements.length === 0) return prev;

      const activeState = prev.context?.detectedState || detectStateInText(prev.context?.challenge || '') || 'your state';
      const challengeText = prev.context?.challenge || `Programme Design in ${activeState}`;

      const impactGroups = statements.map((stmt: string) => ({
        impactStatement: stmt,
        options: generateImpactIndicatorOptions([stmt], activeState, challengeText),
      }));
      const indicatorOptions: string[] = impactGroups.flatMap((g: { options: string[] }) => g.options);

      const normalize = (v: string) =>
        v
          .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9%])/g)
          .map((s: string) => s.trim().replace(/^[-*\u2022\d.]+\s*/, ''))
          .filter(Boolean);

      // Drop indicators that no longer describe the (new) impact statements.
      // When the statement text changed, the previously selected indicators are
      // obsolete, so they are cleared and the user must pick again.
      const previousStatementKey = normalize(
        mat?.impact?.statement || prev.context?.expectedChange || ''
      )
        .join('\n')
        .toLowerCase();
      const nextStatementKey = statements.join('\n').toLowerCase();
      const statementsChanged = options?.resetIndicators || previousStatementKey !== nextStatementKey;

      const isAppending = Boolean(options?.appendIndicators);
      const previousIndicators = String(mat?.impact?.indicators || '')
        .split('\n')
        .map((s: string) => s.replace(/^[\u2022\-*]\s*/, '').trim())
        .filter(Boolean);
      const keptIndicators = isAppending ? [] : (statementsChanged ? [] : previousIndicators);

      const updatedMat = mat
        ? isAppending
          ? mat
          : {
              ...mat,
              impact: {
                ...mat.impact,
                statement: statements.join('\n\n'),
                indicators: keptIndicators.join('\n'),
              },
            }
        : mat;

      const promptMsg: ChatMessage = {
        id: `msg-impact-indicators-${Date.now()}`,
        sender: 'ai',
        text: isAppending
          ? `Please select the measurable **Impact Indicators** for your newly added impact statement below (or add your own custom indicators):`
          : statementsChanged
          ? `The intended impact for **${activeState}** has been updated, so the previously selected impact indicators no longer apply and have been cleared. Please pick the measurable **Impact Indicators** that fit ${statements.length > 1 ? 'each updated impact statement' : 'the updated impact statement'} below (or skip to continue to stakeholders):`
          : `Here are the **Impact Indicators** for your intended impact${statements.length > 1 ? 's' : ''} in **${activeState}**. Pick the measures you want to track, or skip to continue to stakeholders:`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sources: getDefaultSources(activeState, updatedMat?.frameworkType || 'Foundational Literacy'),
        specificOutput: {
          type: 'impact_indicators_selection',
          impactHeader: isAppending ? 'New Impact Statement' : (statementsChanged ? 'Updated Intended Impact' : 'Intended Impact'),
          impactStatements: statements,
          indicatorOptions,
          impactGroups,
          preSelectedIndicators: keptIndicators,
        },
      };

      // Replace any earlier indicator-selection card so they never stack up
      const cleanedMessages = prev.messages.filter(
        m => m.specificOutput?.type !== 'impact_indicators_selection'
      );

      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'selecting_impact_indicators',
          appendImpactIndicators: isAppending,
          expectedChange: isAppending ? prev.context?.expectedChange : statements.join('\n\n'),
          lfaMatrix: updatedMat || prev.context?.lfaMatrix,
        },
        messages: [...cleanedMessages, promptMsg],
      };
    });
  };

  const openStakeholderSelection = (targetConvId?: string, isEditing = false) => {
    setActiveConversation(prev => {
      if (!prev) return null;
      if (targetConvId && prev.id !== targetConvId) return prev;
      const mat = prev.context?.lfaMatrix;
      const activeState = prev.context?.detectedState || detectStateInText(prev.context?.challenge || '') || 'your state';
      const expectedChange = prev.context?.expectedChange || mat?.impact?.statement || '';
      const impactLines = String(expectedChange).split('\n\n').map((s: string) => s.trim()).filter(Boolean);
      const formattedImpacts = impactLines.map((imp: string) => `> *"${imp}"*`).join('\n');

      const promptText = isEditing
        ? `Update your delivery stakeholders & personas for **${activeState}** below (add, remove, or customize roles):`
        : getLocalizedText('ask.stakeholders', currentLang, { STATE: activeState, IMPACTS: formattedImpacts });

      const stakeholdersMsg: ChatMessage = {
        id: `msg-stakeholders-${Date.now()}`,
        sender: 'ai',
        text: promptText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sources: getDefaultSources(activeState, mat?.frameworkType || 'Foundational Literacy'),
        ...(isEditing ? {} : { i18nKey: 'ask.stakeholders', i18nVariables: { STATE: activeState, IMPACTS: formattedImpacts } }),
        specificOutput: {
          type: 'confirming_stakeholders',
          suggestedStakeholders: [
            'Students',
            'Teachers',
            'School Leaders (HTs/HMs)',
            'Cluster Resource Persons (CRPs)',
            'Academic Resource Persons (ARPs)',
            'District Institute of Education and Training (DIET)',
            'State Council of Educational Research & Training (SCERT)',
            'Parents & SMC Members'
          ]
        }
      };

      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'impact_indicators_selection' || m.specificOutput?.type === 'confirming_stakeholders'
          ? { ...m, specificOutput: undefined }
          : m
      );

      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'confirming_stakeholders',
        },
        messages: [...cleanedMessages, stakeholdersMsg],
      };
    });
  };

  const submitStakeholderSelection = async (
    stakeholders: string[],
    customDetails?: Record<string, { description: string; isStateSpecific: boolean }>
  ) => {
    if (!activeConversation) return;
    const activeState = activeConversation.context?.detectedState || detectStateInText(activeConversation.context?.challenge || '') || 'your state';
    const currentMat = activeConversation.context?.lfaMatrix;

    const updatedPersonas = stakeholders.map(role => {
      const existing = currentMat?.personas?.find((p: any) => p.role?.toLowerCase() === role.toLowerCase());
      const def = findStakeholderDef(role);
      const customMeta = customDetails?.[role];
      const customResp = customMeta?.description
        ? (customMeta.isStateSpecific && activeState && activeState !== 'your state'
            ? `${customMeta.description} (State-specific to ${activeState})`
            : customMeta.description)
        : undefined;
      return existing || {
        role,
        responsibilities: customResp || def?.responsibilities || `Facilitates core program pedagogy routines, observation fidelity, and monitoring for ${role}.`
      };
    });

    const updatedMat = currentMat
      ? { ...currentMat, personas: updatedPersonas }
      : undefined;

    if (updatedMat) {
      updateLFAMatrix(updatedMat, `Selected ${stakeholders.length} Delivery Stakeholders`, false);
    }

    const userStakeholdersMsg: ChatMessage = {
      id: `msg-user-stakeholders-${Date.now()}`,
      sender: 'user',
      text: `Selected Delivery Stakeholders & Personas:\n${stakeholders.map(s => {
        const meta = customDetails?.[s];
        return meta?.description ? `• ${s} — ${meta.description}` : `• ${s}`;
      }).join('\n')}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const reviewStakeholdersMsg: ChatMessage = {
      id: `msg-stakeholders-review-${Date.now()}`,
      sender: 'ai',
      text:
        `Here are your selected **Delivery Stakeholders & Personas** for **${activeState}** (synced to Section 3 on the right):\n\n` +
        `${stakeholders.map(s => `• **${s}**`).join('\n')}\n\n` +
        `You can edit these directly on the right, click **Edit**, or choose **Accept & continue** to synthesize your Outcomes, Activities, Outputs, and Logical Framework Matrix.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sources: getDefaultSources(activeState, currentMat?.frameworkType || 'Foundational Literacy'),
      quickReplies: ['Accept & continue', 'Edit'],
    };

    setActiveConversation(prev => {
      if (!prev) return null;
      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'confirming_stakeholders'
          ? { ...m, specificOutput: undefined }
          : m
      );
      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'reviewing_stakeholders',
          stakeholders,
          stakeholderCustomDetails: customDetails,
          lfaMatrix: updatedMat || prev.context?.lfaMatrix,
        },
        messages: [...cleanedMessages, userStakeholdersMsg, reviewStakeholdersMsg],
      };
    });
  };

  const confirmStakeholders = async (
    stakeholders: string[],
    customDetails?: Record<string, { description: string; isStateSpecific: boolean }>,
    skipUserMessage = false
  ) => {
    if (!activeConversation) return;
    const convId = activeConversation.id;
    setSending(true);

    const activeState = activeConversation.context?.detectedState || detectStateInText(activeConversation.context?.challenge || '') || 'your state';
    const challengeText = activeConversation.context?.challenge || `FLN Literacy Acceleration in ${activeState}`;

    // 1. User message stating the exact stakeholders/personas selected
    const userStakeholdersMsg: ChatMessage = {
      id: `msg-user-stakeholders-${Date.now()}`,
      sender: 'user',
      text: `Selected Delivery Stakeholders & Personas:\n${stakeholders.map(s => {
        const meta = customDetails?.[s];
        return meta?.description ? `• ${s} — ${meta.description}` : `• ${s}`;
      }).join('\n')}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    // 2. AI companion confirmation message explicitly repeating the chosen stakeholders
    const aiConfirmMsg: ChatMessage = {
      id: `msg-confirm-stakeholders-${Date.now()}`,
      sender: 'ai',
      text: `${getLocalizedText('stakeholders.selected', currentLang, { STATE: activeState })}\n\n${stakeholders.map(s => `• **${s}**`).join('\n')}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      i18nKey: 'stakeholders.selected',
      i18nVariables: { STATE: activeState },
    };

    const genMsg: ChatMessage = {
      id: `msg-generating-${Date.now()}`,
      sender: 'ai',
      text: `Synthesizing complete LFA Framework with ${stakeholders.length} stakeholder workstreams for **${activeState}**...`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      specificOutput: {
        type: 'generating',
        runId: `run-${Date.now()}`,
      }
    };

    // Guarantee that every selected stakeholder is included in lfaMatrix personas,
    // and synthesize aligned outcomes, activities, and outputs so Sections 5 & 6 are populated immediately
    // and seamlessly lead into Section 8 (Your LFA) as the crowning final deliverable!
    const currentMat = activeConversation.context?.lfaMatrix;
    let updatedMat = currentMat;
    if (currentMat) {
      const updatedPersonas = stakeholders.map(role => {
        const existing = currentMat.personas?.find((p: any) => p.role?.toLowerCase() === role.toLowerCase());
        const def = findStakeholderDef(role);
        const customMeta = customDetails?.[role];
        const customResp = customMeta?.description
          ? (customMeta.isStateSpecific && activeState && activeState !== 'your state'
              ? `${customMeta.description} (State-specific to ${activeState})`
              : customMeta.description)
          : undefined;
        return existing || {
          role,
          responsibilities: customResp || def?.responsibilities || `Facilitates core program pedagogy routines, observation fidelity, and monitoring for ${role}.`
        };
      });

      // Synthesize outcomes, activities, and outputs for each non-beneficiary stakeholder
      // grounded in the Challenge & Impact (per Outcome doc §1.1–1.4 & §2.1)
      const impactText = currentMat.impact?.statement || activeConversation.context?.expectedChange || '';
      const existingOutcomes = [...(currentMat.outcomes || [])];
      const existingActivities = [...(currentMat.activities || [])];
      const existingOutputs = [...(currentMat.outputs || [])];

      stakeholders.forEach((role, idx) => {
        if (isBeneficiaryStakeholder(role)) return;

        const def = findStakeholderDef(role);
        const customMeta = customDetails?.[role];
        const ws = synthesizeStakeholderWorkstream(role, challengeText, impactText, customMeta?.description);

        const hasOut = existingOutcomes.some(o => o.statement?.toLowerCase().includes(role.toLowerCase()) || (def && o.statement?.toLowerCase().includes(def.shortKey)));
        if (!hasOut) {
          existingOutcomes.push({
            id: `outcome-${idx + 1}-${role.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            statement: ws.outcomeStatement,
            indicator: ws.outcomeIndicator,
            meansOfVerification: ws.meansOfVerification,
          });
        }

        const hasAct = existingActivities.some(a => a.description?.toLowerCase().includes(role.toLowerCase()) || (def && a.description?.toLowerCase().includes(def.shortKey)));
        if (!hasAct) {
          existingActivities.push({
            id: `act-${idx + 1}-${role.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            description: ws.activityDescription,
            metric: ws.activityMetric,
          });
        }

        const hasOp = existingOutputs.some(o => o.statement?.toLowerCase().includes(role.toLowerCase()) || (def && o.statement?.toLowerCase().includes(def.shortKey)));
        if (!hasOp) {
          existingOutputs.push({
            id: `out-${idx + 1}-${role.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            statement: ws.outputStatement,
            indicator: deriveOutputIndicator(ws.outputStatement, activeState, 'schools'),
            meansOfVerification: 'Delivery receipts, school/centre visit logs & programme dashboard records'
          });
        }
      });

      const existingResources = (currentMat.resources && currentMat.resources.length > 0)
        ? currentMat.resources
        : synthesizeInputsAndResources(challengeText, impactText, stakeholders);

      updatedMat = {
        ...currentMat,
        personas: updatedPersonas,
        outcomes: existingOutcomes,
        activities: existingActivities,
        // Every deliverable keeps a measurable output indicator
        outputs: existingOutputs.map(op =>
          op.indicator && op.indicator.trim()
            ? op
            : { ...op, indicator: deriveOutputIndicator(op, activeState, 'schools') }
        ),
        resources: existingResources,
      };
      updateLFAMatrix(updatedMat, `Configured ${stakeholders.length} Stakeholder Workstreams & Aligned Outcomes`);
    }

    setActiveConversation(prev => {
      if (!prev) return null;
      // Remove any existing confirming_stakeholders interactive selection cards so they disappear upon confirmation
      const cleanedMessages = prev.messages.map(m =>
        m.specificOutput?.type === 'confirming_stakeholders'
          ? { ...m, specificOutput: undefined }
          : m
      );
      return {
        ...prev,
        context: {
          ...prev.context,
          backendState: 'generating',
          stakeholders,
          lfaMatrix: updatedMat || prev.context?.lfaMatrix,
        },
        messages: skipUserMessage
          ? [...cleanedMessages, aiConfirmMsg, genMsg]
          : [...cleanedMessages, userStakeholdersMsg, aiConfirmMsg, genMsg],
      };
    });

    setSending(false);

    // Sync stakeholder selection to backend in the background without blocking UI state
    const stakeholderObjs = stakeholders.map(name => ({ name }));
    pdcApiService.postMessage(convId, {
      text: stakeholders.join(', '),
      stakeholders: stakeholderObjs,
    })
      .then(res => {
        if (res.run_id) {
          pollRunStatus(res.run_id, convId, challengeText);
        }
      })
      .catch(err => {
        console.warn('[ChatContext] confirmStakeholders error:', err);
      });
  };

  const uploadDocument = async (file: File) => {
    if (!activeConversation) return;
    // Send file summary to chat
    await sendMessage(`[Document Uploaded]: ${file.name} (${Math.round(file.size / 1024)} KB). Please incorporate its evidence and objectives into our program framework.`);
  };

  const submitFeedback = async (messageId: string, type: 'up' | 'down', comments?: string) => {
    try {
      const existing = JSON.parse(localStorage.getItem('pdc.feedback') || '[]');
      const next = [
        ...existing,
        {
          messageId,
          conversationId: activeConversation?.id,
          type,
          comments: comments?.trim() || '',
          timestamp: new Date().toISOString(),
        },
      ];
      localStorage.setItem('pdc.feedback', JSON.stringify(next));
    } catch {}
  };

  const updateLFAMatrix = (
    updatedMatrix: LFAMatrix,
    changeNote?: string,
    notifyInChat: boolean = true,
    isRestore: boolean = false
  ) => {
    if (!activeConversation) return;
    // Respect explicit user edits and deletions without re-synthesizing removed outcomes, activities, or outputs.
    
    const existingVersions: LFAVersion[] = activeConversation.context?.versions || [];
    const hasFullLfa =
      (activeConversation.context?.lfaMatrix?.outcomes?.length || 0) > 0 &&
      (activeConversation.context?.lfaMatrix?.activities?.length || 0) > 0;
    const isPdcComplete =
      activeConversation.context?.backendState === 'complete' ||
      (hasFullLfa && activeConversation.context?.backendState !== 'generating');
    const isFirstVersion = existingVersions.length === 0 || !isPdcComplete;

    let nextVersions: LFAVersion[];
    let newVersion: LFAVersion;

    if (!isPdcComplete) {
      // Until the whole PDC is created, keep everything as v1.0 (update baseline in-place)
      newVersion = {
        id: existingVersions[0]?.id || `ver-init-${activeConversation.id}`,
        versionNumber: 'v1.0',
        title: 'Initial AI Synthesis (v1.0)',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        createdAtMs: existingVersions[0]?.createdAtMs || Date.now(),
        source: 'ai_synthesis',
        matrix: JSON.parse(JSON.stringify(updatedMatrix)),
      };
      nextVersions = [newVersion];
    } else {
      const isRestoreAction = isRestore || Boolean(changeNote && /^restored\b/i.test(changeNote));
      const built = buildNextVersions(
        existingVersions,
        updatedMatrix,
        isRestoreAction ? 'restore' : 'preview_edit',
        changeNote || (isRestoreAction ? 'Restored block' : 'Direct edit in preview panel'),
        isRestoreAction
      );
      nextVersions = built.nextVersions;
      newVersion = built.activeVersion;
    }

    // Compute detailed change summary so additions and deletions are clearly reflected in chat
    // For the initial first version, we do not say "Added...", only in subsequent versioning/edits!
    const prevMatrix = activeConversation.context?.lfaMatrix;
    let computedNote = changeNote;
    if (isFirstVersion) {
      computedNote = undefined;
    } else if (!computedNote && prevMatrix) {
      const prevPersonas = prevMatrix.personas || [];
      const newPersonas = updatedMatrix.personas || [];
      const prevOutcomes = prevMatrix.outcomes || [];
      const newOutcomes = updatedMatrix.outcomes || [];
      const prevActivities = prevMatrix.activities || [];
      const newActivities = updatedMatrix.activities || [];

      const prevOutputs = prevMatrix.outputs || [];
      const newOutputs = updatedMatrix.outputs || [];

      if (newPersonas.length > prevPersonas.length) {
        const added = newPersonas.filter((np: any) => !prevPersonas.some((pp: any) => pp.role.toLowerCase() === np.role.toLowerCase()));
        if (added.length > 0) {
          const roleNames = added.map((a: any) => `**${a.role}**`).join(', ');
          const firstAdded = added[0];
          const def = findStakeholderDef(firstAdded.role);
          computedNote = `I have added ${roleNames} to your delivery stakeholders with default outcomes, activity, and output:\n\n` +
            `• **🎯 Outcome (Shift in Practice):** *"${def?.outcomeStmt || `${firstAdded.role} execute structured delivery routines.`}"*\n` +
            `• **⚡ Key Routine (Activity):** *"${def?.activityDesc || `Capacity building and review routines for ${firstAdded.role}.`}"*\n` +
            `• **📦 Tangible Output:** *"${def?.outputStmt || `Monitoring registers and review logs for ${firstAdded.role}.`}"*`;
        } else {
          computedNote = 'Added a new stakeholder to the framework.';
        }
      } else if (newPersonas.length < prevPersonas.length) {
        const removed = prevPersonas.filter((pp: any) => !newPersonas.some((np: any) => np.role.toLowerCase() === pp.role.toLowerCase()));
        computedNote = removed.length > 0
          ? `Removed stakeholder: ${removed.map((r: any) => `**${r.role}**`).join(', ')}`
          : 'Removed a stakeholder from the framework.';
      } else if (newOutcomes.length > prevOutcomes.length) {
        const added = newOutcomes.filter((no: any) => !prevOutcomes.some((po: any) => po.statement.toLowerCase().trim() === no.statement.toLowerCase().trim()));
        computedNote = added.length > 0
          ? `Added outcome: ${added.map((a: any) => `"${a.statement}"`).join('; ')}`
          : 'Added a new outcome to the framework.';
      } else if (newOutcomes.length < prevOutcomes.length) {
        const removed = prevOutcomes.filter((po: any) => !newOutcomes.some((no: any) => no.statement.toLowerCase().trim() === po.statement.toLowerCase().trim()));
        const fallback = removed[0]?.statement || prevOutcomes.find((po: any, i: number) => newOutcomes[i]?.statement !== po.statement)?.statement;
        computedNote = fallback
          ? `Deleted outcome: "${fallback}"`
          : 'Deleted an outcome from the framework.';
      } else if (newActivities.length > prevActivities.length) {
        const added = newActivities.filter((na: any) => !prevActivities.some((pa: any) => pa.description.toLowerCase().trim() === na.description.toLowerCase().trim()));
        computedNote = added.length > 0
          ? `Added activity: ${added.map((a: any) => `"${a.description}"`).join('; ')}`
          : 'Added a new activity to the framework.';
      } else if (newActivities.length < prevActivities.length) {
        const removed = prevActivities.filter((pa: any) => !newActivities.some((na: any) => na.description.toLowerCase().trim() === pa.description.toLowerCase().trim()));
        const fallback = removed[0]?.description || prevActivities.find((pa: any, i: number) => newActivities[i]?.description !== pa.description)?.description;
        computedNote = fallback
          ? `Deleted activity: "${fallback}"`
          : 'Deleted an activity from the framework.';
      } else if (newOutputs.length > prevOutputs.length) {
        const added = newOutputs.filter((no: any) => !prevOutputs.some((po: any) => po.statement.toLowerCase().trim() === no.statement.toLowerCase().trim()));
        computedNote = added.length > 0
          ? `Added output: ${added.map((a: any) => `"${a.statement}"`).join('; ')}`
          : 'Added a new output to the framework.';
      } else if (newOutputs.length < prevOutputs.length) {
        const removed = prevOutputs.filter((po: any) => !newOutputs.some((no: any) => no.statement.toLowerCase().trim() === po.statement.toLowerCase().trim()));
        const fallback = removed[0]?.statement || prevOutputs.find((po: any, i: number) => newOutputs[i]?.statement !== po.statement)?.statement;
        computedNote = fallback
          ? `Deleted output: "${fallback}"`
          : 'Deleted an output from the framework.';
      } else if (updatedMatrix.challengeStatement !== prevMatrix.challengeStatement) {
        computedNote = `Updated Challenge Statement: "${updatedMatrix.challengeStatement}"`;
      } else if (updatedMatrix.impact?.statement !== prevMatrix.impact?.statement) {
        computedNote = `Updated Intended Impact: "${updatedMatrix.impact?.statement}"`;
      } else {
        // Detect inline edits or regenerations on Outcomes, Activities, Outputs, or Stakeholders
        const editedOutcomeIdx = newOutcomes.findIndex((no: any, i: number) =>
          prevOutcomes[i] && (
            no.statement !== prevOutcomes[i].statement ||
            no.indicator !== prevOutcomes[i].indicator ||
            no.meansOfVerification !== prevOutcomes[i].meansOfVerification
          )
        );
        const editedActIdx = newActivities.findIndex((na: any, i: number) =>
          prevActivities[i] && na.description !== prevActivities[i].description
        );
        const editedOutIdx = newOutputs.findIndex((no: any, i: number) =>
          prevOutputs[i] && no.statement !== prevOutputs[i].statement
        );

        if (editedOutcomeIdx !== -1) {
          const prevO = prevOutcomes[editedOutcomeIdx];
          const newO = newOutcomes[editedOutcomeIdx];
          if (newO.statement !== prevO.statement) {
            computedNote = `Updated Outcome ${editedOutcomeIdx + 1}: "${newO.statement}"`;
          } else if (newO.indicator !== prevO.indicator) {
            computedNote = `Updated Outcome ${editedOutcomeIdx + 1} Indicator: "${newO.indicator}"`;
          } else {
            computedNote = `Updated Outcome ${editedOutcomeIdx + 1} Means of Verification: "${newO.meansOfVerification}"`;
          }
        } else if (editedActIdx !== -1) {
          computedNote = `Updated Activity ${editedActIdx + 1}: "${newActivities[editedActIdx].description}"`;
        } else if (editedOutIdx !== -1) {
          computedNote = `Updated Output ${editedOutIdx + 1}: "${newOutputs[editedOutIdx].statement}"`;
        } else {
          computedNote = 'Updated framework parameters in the preview panel.';
        }
      }
    }

    const editedSectionId = !isRestore && !isFirstVersion ? detectEditedSectionId(prevMatrix, updatedMatrix) : null;
    const { reviewNudge, pendingUpdates } = editedSectionId
      ? buildDownstreamReviewNudge(editedSectionId, updatedMatrix, activeConversation.context)
      : { reviewNudge: null, pendingUpdates: {} as Record<string, PendingReviewItem> };

    // Preview the merged pending list so the chat message mirrors the panel.
    const prevPendingPreview: Record<string, PendingReviewItem> = {
      ...((activeConversation.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>),
      ...pendingUpdates,
    };
    if (editedSectionId) delete prevPendingPreview[editedSectionId];

    setActiveConversation(prev => {
      if (!prev) return null;
      const updatedStakeholderNames = updatedMatrix.personas?.map(p => p.role) || prev.context?.stakeholders;
      const prevPending = (prev.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>;
      const nextPending: Record<string, PendingReviewItem> = {
        ...prevPending,
        ...pendingUpdates,
      };
      if (editedSectionId) {
        delete nextPending[editedSectionId];
      }

      const baseNote = computedNote || (reviewNudge ? `Updated **${reviewNudge.sourceSectionLabel}**.` : undefined);
      const effectiveNote = baseNote ? `${baseNote}${formatPendingReviewNote(nextPending)}` : undefined;
      const shouldNotify = notifyInChat && (Boolean(effectiveNote) && (!isFirstVersion || Boolean(reviewNudge)));
      const newMessages = shouldNotify
        ? [
            ...prev.messages,
            {
              id: `msg-sync-${Date.now()}`,
              sender: 'ai' as const,
              text: effectiveNote || 'Updated the programme framework from the preview panel.',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              lfaMatrix: updatedMatrix,
              reviewNudge: reviewNudge || undefined,
            }
          ]
        : prev.messages;

      return {
        ...prev,
        context: {
          ...prev.context,
          challenge: updatedMatrix.challengeStatement || prev.context?.challenge,
          lfaMatrix: updatedMatrix,
          stakeholders: updatedStakeholderNames,
          versions: nextVersions,
          activeVersionId: newVersion.id,
          pendingReviewSections: nextPending,
        },
        messages: newMessages,
      };
    });
  };

  const restoreVersion = (versionId: string) => {
    if (!activeConversation) return;
    setPreviewVersionId(null);
    const versions: LFAVersion[] = activeConversation.context?.versions || [];
    const target = versions.find(v => v.id === versionId);
    if (!target) return;

    const restoredMatrix = JSON.parse(JSON.stringify(target.matrix));
    const nextVerNum = `v1.${versions.length}`;
    const newVersion: LFAVersion = {
      id: `ver-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      versionNumber: nextVerNum,
      title: `Restored ${target.versionNumber} (${target.title})`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAtMs: Date.now(),
      source: 'restore',
      matrix: restoredMatrix,
    };

    const restoreMsg: ChatMessage = {
      id: `msg-restore-${Date.now()}`,
      sender: 'ai',
      text: `↺ **Restored Version ${target.versionNumber}**: *"${target.title}"*.\n\nThe preview panel and logical framework matrix have been reverted to this snapshot.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lfaMatrix: restoredMatrix,
    };

    setActiveConversation(prev => {
      if (!prev) return null;
      return {
        ...prev,
        context: {
          ...prev.context,
          lfaMatrix: restoredMatrix,
          stakeholders: restoredMatrix.personas?.map((p: any) => p.role) || [],
          versions: [...versions, newVersion],
          activeVersionId: newVersion.id,
        },
        messages: [...prev.messages, restoreMsg],
      };
    });
  };

  const resetAllExamples = async () => {
    await startNewChat();
  };

  const activeVersions: LFAVersion[] = activeConversation?.context?.versions || [];
  const previewVersion = previewVersionId ? activeVersions.find(v => v.id === previewVersionId) || null : null;

  return (
    <ChatContext.Provider
      value={{
        conversations,
        activeConversation,
        loading,
        sending,
        generatingProgress,
        activeSources,
        setActiveSources,
        feedbackModalMessageId,
        feedbackInitialType,
        setFeedbackModalMessageId,
        selectConversation: async (id: string) => {
          setPreviewVersionId(null);
          await selectConversation(id);
        },
        startNewChat: async () => {
          setPreviewVersionId(null);
          await startNewChat();
        },
        creatingNewChat,
        notice,
        setNotice,
        deleteConversation,
        renameConversation,
        sendMessage,
        confirmImpact,
        confirmImpactStatements,
        skipImpactStatement,
        requestImpactStatementSelection,
        confirmImpactIndicators,
        skipImpactIndicators,
        requestImpactIndicators,
        confirmStakeholders,
        submitStakeholderSelection,
        uploadDocument,
        submitFeedback,
        updateLFAMatrix: (updatedMatrix: LFAMatrix, changeNote?: string, notifyInChat?: boolean, isRestore?: boolean) => {
          setPreviewVersionId(null);
          updateLFAMatrix(updatedMatrix, changeNote, notifyInChat, isRestore);
        },
        restoreVersion,
        versions: activeVersions,
        previewVersionId,
        setPreviewVersionId,
        previewVersion,
        showDiffAnnotations,
        setShowDiffAnnotations,
        highlightedRowId,
        setHighlightedRowId,
        selectedCitationNum,
        setSelectedCitationNum,
        pendingReviewSections: (activeConversation?.context?.pendingReviewSections || {}) as Record<string, PendingReviewItem>,
        clearPendingReview,
        clearAllPendingReviews,
        focusedSectionRequest,
        requestFocusSection,
        resetAllExamples,
        notifyFrameworkReady: (stateName?: string) => {
          const targetState = stateName || activeConversation?.context?.detectedState || 'your state';
          notifyFrameworkReady(targetState);
        },
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return context;
};

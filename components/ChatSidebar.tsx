'use client'

import React, { useState, useRef, useEffect } from 'react';
import { Send, Loader2, Bot, X, Sparkles, ExternalLink, Plus, FileImage, FileText, SlidersHorizontal, Check, Layers } from 'lucide-react';
import { askMistral } from '../app/actions/chat';
import { useRouter } from 'next/navigation';
import { useAuth } from './AuthProvider';
import { supabase } from '../lib/supabaseClient';
import { readChatStream, ChatStreamError, CHAT_PHASE_LABELS, type ChatPhase, type ChatStreamMeta } from '../lib/chatStream';
import { answerChatAttachment, MAX_ATTACHMENT_PROMPT_LENGTH, validateChatAttachmentSelection } from '../lib/chatAttachments';
import { prepareChatHistory } from '../lib/chatHistory';
import { recordCanvasDebugEvent } from '../lib/canvasDebugTrace';
import {
  consumePendingChatHandoff,
  extractCanvasPatchFromReply,
  isDiscoveryClarificationReply,
  isUnderspecifiedDesignPrompt,
  stashPendingCanvasPatch,
  stashPendingChatHandoff,
  type CanvasPatchProposal,
  type LiveCanvasContext,
  type SelectedCanvasConnection,
  type SelectedCanvasFlow,
} from '../lib/canvasCoBuild';
import { ChatMarkdown } from './ChatMarkdown';
import {
  DEFAULT_GENERATION_OPTIONS, DesignGenerationError, clearSavedDraft, createDesignGenerationCancellation, generateDesignStream, generationMeetsQuality,
  isDesignId, persistSavedDraft, prepareDesignHistory, recoverSavedDraft,
  type DesignGenerationProgress, type DesignGenerationResult, type GenerationStopState, type SavedDesignDraft,
} from '../lib/designGeneration';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  attachmentName?: string;
  includeInContext?: boolean;
  designId?: string;
  generationResult?: DesignGenerationResult;
  meta?: ChatStreamMeta;
}

const PHASE_LABELS: Record<DesignGenerationProgress['phase'], string> = {
  preparing: 'Preparing requirements', planning: 'Planning architecture', designing: 'Creating draft',
  validating: 'Checking requirements', refining: 'Refining saved draft', saving: 'Saving draft',
};

const SCALE_PRESETS = ['Startup (1k RPS)', 'Growth (50k RPS)', 'Hyperscale (1M+ RPS)'] as const;
const CLOUD_PRESETS = ['Kubernetes', 'AWS', 'GCP', 'Azure', 'Homelab'] as const;
const PRIORITY_PRESETS = ['Low Cost', 'Low Latency', 'Strict Compliance', 'Multi-Region HA'] as const;

const ChatSidebar: React.FC<{
  sourceDesignId?: string;
  sourceDesignName?: string;
  hasCanvas?: boolean;
}> = ({
  sourceDesignId,
  sourceDesignName,
  hasCanvas = false,
}) => {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [chatPhase, setChatPhase] = useState<ChatPhase | null>(null);
  const [chatElapsed, setChatElapsed] = useState(0);
  const [isGeneratingDesign, setIsGeneratingDesign] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const [isDraggingAttachment, setIsDraggingAttachment] = useState(false);
  const [contextNotice, setContextNotice] = useState('');
  const [useLocalQwenPreference, setUseLocalQwenPreference] = useState(false);
  const isSignedIn = Boolean(session?.access_token);
  const effectiveUseQwen = !isSignedIn || useLocalQwenPreference || Boolean(attachment);
  const chatProvider: 'qwen' | 'gemini' = effectiveUseQwen ? 'qwen' : 'gemini';
  const [includeDesignContext, setIncludeDesignContext] = useState(true);
  const [coBuildMode, setCoBuildMode] = useState(true);
  const [contextScopeOverride, setContextScopeOverride] = useState<'current_canvas' | 'fresh_canvas' | null>(null);
  const [liveCanvas, setLiveCanvas] = useState<LiveCanvasContext>({ nodes: [], connections: [] });
  const [appliedPatchIds, setAppliedPatchIds] = useState<Record<string, boolean>>({});
  const [mobileViewport, setMobileViewport] = useState<{ top: number; height: number; keyboardOpen: boolean } | null>(null);
  const [isShortDesktop, setIsShortDesktop] = useState(false);
  const [selectedNodeName, setSelectedNodeName] = useState<string | null>(null);
  const [selectedNodeDisplayName, setSelectedNodeDisplayName] = useState<string | null>(null);
  const [selectedConnection, setSelectedConnection] = useState<SelectedCanvasConnection | null>(null);
  const [selectedFlow, setSelectedFlow] = useState<SelectedCanvasFlow | null>(null);
  const [showConstraints, setShowConstraints] = useState(false);
  const [showGeneratePreFlight, setShowGeneratePreFlight] = useState(false);
  const [scaleConstraint, setScaleConstraint] = useState<string | null>(null);
  const [cloudConstraint, setCloudConstraint] = useState<string | null>(null);
  const [priorityConstraints, setPriorityConstraints] = useState<string[]>([]);
  const [refinementSourceId, setRefinementSourceId] = useState<string | null>(null);
  const hasLoadedDesign = isDesignId(sourceDesignId);
  const refineAsNewDraft = hasLoadedDesign && refinementSourceId === sourceDesignId;
  const activeConstraintCount =
    (scaleConstraint ? 1 : 0) + (cloudConstraint ? 1 : 0) + priorityConstraints.length;
  const [generationProgress, setGenerationProgress] = useState<DesignGenerationProgress | null>(null);
  const [generationNotice, setGenerationNotice] = useState('');
  const [lastSavedDraft, setLastSavedDraft] = useState<SavedDesignDraft | null>(null);
  const [generationStopState, setGenerationStopState] = useState<GenerationStopState>('idle');
  const generationAbort = useRef<AbortController | null>(null);
  const generationCancellation = useRef<ReturnType<typeof createDesignGenerationCancellation> | null>(null);
  // For streaming completion
  const [streamingCompletion, setStreamingCompletion] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const conversationVersion = useRef(0);
  const contextOwner = useRef<string | null | undefined>(undefined);
  const isBusy = isLoading || isGeneratingDesign;

  const dismissSavedDraft = React.useCallback(() => {
    setLastSavedDraft(null);
    if (session?.user.id) {
      clearSavedDraft(window.sessionStorage, session.user.id);
    }
  }, [session?.user.id]);

  const resetConversation = React.useCallback(() => {
    generationAbort.current?.abort();
    generationCancellation.current?.finish();
    conversationVersion.current += 1;
    setMessages([]);
    setInputValue('');
    setAttachment(null);
    setAttachmentError('');
    setContextNotice('');
    setStreamingCompletion('');
    setContextScopeOverride(null);
    setIsDraggingAttachment(false);
    setIsLoading(false);
    setChatPhase(null);
    setIsGeneratingDesign(false);
    setGenerationProgress(null);
    setGenerationNotice('');
    setGenerationStopState('idle');
    setShowGeneratePreFlight(false);
    dismissSavedDraft();
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [dismissSavedDraft]);

  useEffect(() => () => {
    conversationVersion.current += 1;
    generationAbort.current?.abort();
    generationCancellation.current?.finish();
  }, []);
  useEffect(() => {
    setRefinementSourceId(null);
    setSelectedNodeName(null);
    setSelectedNodeDisplayName(null);
    setSelectedConnection(null);
    setSelectedFlow(null);
    setIncludeDesignContext(true);
  }, [sourceDesignId]);
  useEffect(() => {
    const handleAskAIEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; selectedNodeName?: string }>).detail;
      const prompt = typeof detail?.prompt === 'string' ? detail.prompt.trim() : '';
      if (!prompt) return;
      if (typeof detail?.selectedNodeName === 'string' && detail.selectedNodeName.trim()) {
        setSelectedNodeName(detail.selectedNodeName.trim());
        setSelectedNodeDisplayName(detail.selectedNodeName.trim());
        setSelectedConnection(null);
      }
      setIncludeDesignContext(true);
      setIsExpanded(true);
      setInputValue(prompt);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    };
    const handleCanvasSelection = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          selectedNodeName?: string | null;
          selectedNodeDisplayName?: string | null;
          selectedConnection?: SelectedCanvasConnection | null;
          selectedFlow?: SelectedCanvasFlow | null;
        }>
      ).detail;
      const nextNode =
        typeof detail?.selectedNodeName === 'string' && detail.selectedNodeName.trim()
          ? detail.selectedNodeName.trim()
          : null;
      const nextDisplay =
        typeof detail?.selectedNodeDisplayName === 'string' && detail.selectedNodeDisplayName.trim()
          ? detail.selectedNodeDisplayName.trim()
          : nextNode;
      setSelectedNodeName(nextNode);
      setSelectedNodeDisplayName(nextDisplay);
      setSelectedConnection(detail?.selectedConnection ?? null);
      setSelectedFlow(detail?.selectedFlow ?? null);
    };
    const handleLiveCanvas = (event: Event) => {
      const detail = (event as CustomEvent<LiveCanvasContext>).detail;
      if (detail && Array.isArray(detail.nodes) && Array.isArray(detail.connections)) {
        setLiveCanvas(detail);
      }
    };
    window.addEventListener('nighutlabs:ask-ai', handleAskAIEvent as EventListener);
    window.addEventListener('nighutlabs:canvas-selection', handleCanvasSelection as EventListener);
    window.addEventListener('nighutlabs:live-canvas', handleLiveCanvas as EventListener);
    window.dispatchEvent(new CustomEvent('nighutlabs:request-live-canvas'));
    return () => {
      window.removeEventListener('nighutlabs:ask-ai', handleAskAIEvent as EventListener);
      window.removeEventListener('nighutlabs:canvas-selection', handleCanvasSelection as EventListener);
      window.removeEventListener('nighutlabs:live-canvas', handleLiveCanvas as EventListener);
    };
  }, []);
  useEffect(() => {
    if (!isExpanded || typeof window === 'undefined') {
      setMobileViewport(null);
      setIsShortDesktop(false);
      return;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (window.innerWidth >= 768) {
        setMobileViewport(null);
        setIsShortDesktop(window.innerHeight < 560);
        return;
      }
      setIsShortDesktop(false);
      if (!vv) {
        setMobileViewport(null);
        return;
      }
      const keyboardOpen = window.innerHeight - vv.height > 120 || vv.height < 520;
      const top = keyboardOpen ? Math.max(0, Math.round(vv.offsetTop)) : Math.max(64, Math.round(vv.offsetTop));
      const height = keyboardOpen
        ? Math.max(220, Math.round(vv.height))
        : Math.max(240, Math.round(vv.height - Math.max(0, 64 - vv.offsetTop)));
      setMobileViewport({ top, height, keyboardOpen });
    };
    syncViewport();
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, [isExpanded]);

  useEffect(() => {
    if (!isLoading) return;
    const started = Date.now();
    setChatElapsed(0);
    const timer = setInterval(() => setChatElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isLoading]);
  useEffect(() => {
    try {
      setLastSavedDraft(session?.user.id ? recoverSavedDraft(window.sessionStorage, session.user.id) : null);
    } catch { setLastSavedDraft(null); }
  }, [session?.user.id]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamingCompletion]);

  useEffect(() => {
    if (isExpanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isExpanded]);

  React.useLayoutEffect(() => {
    if (authLoading) return;
    const owner = session?.user.id ?? null;
    if (contextOwner.current === undefined) {
      contextOwner.current = owner;
      return;
    }
    if (contextOwner.current !== owner) {
      contextOwner.current = owner;
      setLastSavedDraft(null);
      resetConversation();
    }
  }, [authLoading, session?.user.id, resetConversation]);

  // Restore a co-build chat session handed off from Home / My Designs when opening /design?id=new
  useEffect(() => {
    if (!hasCanvas || authLoading || typeof window === 'undefined') return;
    const owner = session?.user.id ?? null;
    const handoff = consumePendingChatHandoff(window.sessionStorage, owner);
    if (!handoff) return;
    setMessages(
      handoff.messages.map((m) => ({
        ...m,
        timestamp: new Date(m.timestamp),
      })),
    );
    setAppliedPatchIds(handoff.appliedPatchIds);
    setScaleConstraint(handoff.scaleConstraint);
    setCloudConstraint(handoff.cloudConstraint);
    setPriorityConstraints(handoff.priorityConstraints);
    setCoBuildMode(handoff.coBuildMode);
    setIsExpanded(true);
  }, [hasCanvas, authLoading, session?.user.id]);

  const selectAttachment = (files: File[]) => {
    const error = validateChatAttachmentSelection(files);
    setAttachmentError(error || '');
    setAttachment(error ? null : files[0]);
    if (!error) {
      inputRef.current?.focus();
    }
  };

  const handleAttachmentChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length) selectAttachment(files);
  };

  const handleAttachmentDragOver = (event: React.DragEvent<HTMLFormElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = isBusy ? 'none' : 'copy';
    setIsDraggingAttachment(!isBusy);
  };

  const handleAttachmentDrop = (event: React.DragEvent<HTMLFormElement>) => {
    if (!event.dataTransfer.types.includes('Files') && !event.dataTransfer.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingAttachment(false);
    if (isBusy) {
      setAttachmentError('Wait for the current response before attaching another file.');
      return;
    }
    selectAttachment(Array.from(event.dataTransfer.files));
  };

  // Streaming chat helper (used by form submit, discovery quick-reply, and pre-flight clarify)
  const sendChatPrompt = async (
    explicitPrompt?: string,
    sendOptions?: { contextScopeOverride?: 'current_canvas' | 'fresh_canvas' },
  ) => {
    const rawText = typeof explicitPrompt === 'string' ? explicitPrompt : inputValue;
    const isUsingAttachment = typeof explicitPrompt !== 'string' && Boolean(attachment);
    if ((!rawText.trim() && !isUsingAttachment) || isBusy) return;
    if (rawText.trim().length > MAX_ATTACHMENT_PROMPT_LENGTH) {
      setAttachmentError('Chat questions must be at most 2,000 characters.');
      return;
    }
    setShowGeneratePreFlight(false);
    setShowConstraints(false);
    const basePrompt = rawText.trim() || (
      attachment?.type === 'application/pdf' ? 'Summarize this document.' : 'Describe this image.'
    );
    const activeConstraints: string[] = [];
    if (scaleConstraint) activeConstraints.push(`Scale: ${scaleConstraint}`);
    if (cloudConstraint) activeConstraints.push(`Cloud/Runtime: ${cloudConstraint}`);
    if (priorityConstraints.length) activeConstraints.push(`Priorities: ${priorityConstraints.join(', ')}`);
    const prompt =
      !isUsingAttachment && activeConstraints.length && !basePrompt.includes('[Constraints:')
        ? `${basePrompt}\n[Constraints: ${activeConstraints.join(' | ')}]`.slice(0, MAX_ATTACHMENT_PROMPT_LENGTH)
        : basePrompt;
    let context: ReturnType<typeof prepareChatHistory>;
    try {
      context = prepareChatHistory(
        prompt,
        messages.filter(message => message.includeInContext)
          .map(({ role, content }) => ({ role, content })),
        isUsingAttachment,
      );
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : 'The conversation could not be prepared.');
      return;
    }
    const version = conversationVersion.current;
    const isCurrentConversation = () => conversationVersion.current === version;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: prompt,
      attachmentName: isUsingAttachment ? attachment?.name : undefined,
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);
    setChatPhase(isUsingAttachment ? 'uploading' : 'connecting');
    setStreamingCompletion('');
    setAttachmentError('');
    setContextNotice(context.droppedMessages
      ? 'Older turns trimmed from model context.'
      : '');

    const addReply = (content: string, meta?: ChatStreamMeta) => {
      if (!isCurrentConversation()) return;
      setMessages(prev => [
        ...prev.map(message => message.id === userMessage.id
          ? { ...message, includeInContext: true }
          : message),
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content,
          timestamp: new Date(),
          includeInContext: true,
          ...(meta ? { meta } : {}),
        },
      ]);
    };

    const chatStartedAt = Date.now();
    recordCanvasDebugEvent({
      source: 'chat',
      phase: isUsingAttachment ? 'attachment-start' : 'start',
      status: 'info',
      route: chatProvider,
      ...(sourceDesignId ? { designId: sourceDesignId } : {}),
    });

    try {
      if (isUsingAttachment && attachment) {
        const response = await answerChatAttachment(prompt, attachment, session?.access_token, context.history, {
          onStatus: phase => {
            if (isCurrentConversation()) setChatPhase(phase);
            recordCanvasDebugEvent({ source: 'chat', phase, status: 'info', route: 'attachment' });
          },
        });
        recordCanvasDebugEvent({
          source: 'chat',
          phase: 'complete',
          status: 'ok',
          route: 'attachment',
          durationMs: Date.now() - chatStartedAt,
        });
        addReply(response);
        return;
      }
      const outgoingLiveCanvas: LiveCanvasContext | undefined = includeDesignContext
        ? {
            ...(liveCanvas.name ? { name: liveCanvas.name } : {}),
            nodes: liveCanvas.nodes,
            connections: liveCanvas.connections,
            ...(selectedNodeName ? { selectedNodeName } : {}),
            ...(selectedConnection ? { selectedConnection } : {}),
            ...(selectedFlow ? { selectedFlow } : {}),
          }
        : undefined;
      const effectiveScopeOverride = sendOptions?.contextScopeOverride ?? contextScopeOverride;
      const stream = await askMistral(
        userMessage.content,
        chatProvider,
        session?.access_token,
        context.history,
        {
          ...(hasLoadedDesign && includeDesignContext ? { designId: sourceDesignId } : {}),
          ...(selectedNodeName ? { selectedNodeName } : {}),
          ...(outgoingLiveCanvas ? { liveCanvas: outgoingLiveCanvas } : {}),
          ...(coBuildMode ? { coBuild: true } : {}),
          ...(effectiveScopeOverride ? { contextScopeOverride: effectiveScopeOverride } : {}),
        },
      );
      if (!stream) throw new Error('No stream returned');
      let completion = '';
      let streamMeta: ChatStreamMeta | undefined;

      try {
        for await (const content of readChatStream(stream, {
          requireDone: true,
          onStatus: phase => {
            if (isCurrentConversation()) setChatPhase(phase);
            recordCanvasDebugEvent({ source: 'chat', phase, status: 'info', route: chatProvider });
          },
          onMeta: meta => {
            streamMeta = meta;
            recordCanvasDebugEvent({
              source: 'chat',
              phase: `meta:${meta.mode || 'plain'}`,
              status: 'info',
              route: meta.canvasScope || 'unknown',
              ...(meta.pivotTopic ? { detail: meta.pivotTopic } : {}),
            });
          },
        })) {
          if (!isCurrentConversation()) return;
          completion += content;
          setStreamingCompletion(completion);
        }
      } catch (readError) {
        if (!completion) throw readError;
        recordCanvasDebugEvent({
          source: 'chat',
          phase: 'interrupted',
          status: 'warn',
          durationMs: Date.now() - chatStartedAt,
        });
        console.warn('Chat stream interrupted after receiving a partial response.', readError);
        setContextNotice('The response was interrupted. The partial answer is shown; retry before relying on it.');
      }

      if (!isCurrentConversation()) return;
      if (!completion.trim()) throw new Error('The model returned an empty answer.');
      recordCanvasDebugEvent({
        source: 'chat',
        phase: 'complete',
        status: 'ok',
        route: chatProvider,
        durationMs: Date.now() - chatStartedAt,
      });
      addReply(completion, streamMeta);
      setStreamingCompletion('');
    } catch (error) {
      if (!isCurrentConversation()) return;
      // This catch handles actual failures (backend down, 500 error, etc.)
      console.error('Error calling streaming chat:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: error instanceof Error && (isUsingAttachment || error instanceof ChatStreamError || error.message === 'Anonymous chat limit reached. Please try again in a minute.')
          ? error.message
          : 'Sorry, I encountered an error while processing your request.',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
      setStreamingCompletion('');
      if (isUsingAttachment) setInputValue(prompt);
    } finally {
      if (isCurrentConversation()) { setIsLoading(false); setChatPhase(null); }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendChatPrompt();
  };

  const hasChatContextForGeneration = messages.some(
    (m) => m.role === 'user' && m.includeInContext,
  );

  const handleGenerateDesign = async (skipPreFlight = false, explicitQuery?: string) => {
    const rawQuery = typeof explicitQuery === 'string' ? explicitQuery.trim() : inputValue.trim();
    const derivedFromChat = !rawQuery && hasChatContextForGeneration;
    if ((!rawQuery && !derivedFromChat) || isBusy || attachment) return;
    if (!session?.access_token) {
      setGenerationNotice('Sign in to generate and save a design draft. Your request has been kept.');
      return;
    }
    const baseQuery = rawQuery || 'Generate the complete system design incorporating all requirements, scale, latency, and constraints discussed in our conversation.';
    const hasConversationContext = messages.some((m) => m.role === 'assistant' && m.includeInContext);
    if (
      !skipPreFlight &&
      !derivedFromChat &&
      isUnderspecifiedDesignPrompt(baseQuery, {
        hasHistory: hasConversationContext,
        hasConstraints: activeConstraintCount > 0,
        isRefining: refineAsNewDraft,
      })
    ) {
      setShowGeneratePreFlight(true);
      setGenerationNotice('');
      return;
    }
    setShowGeneratePreFlight(false);
    setShowConstraints(false);
    let activeAccessToken = session.access_token;
    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    if (!expiresAtMs || expiresAtMs - Date.now() < 25 * 60 * 1000) {
      try {
        const { data } = await supabase.auth.refreshSession();
        if (data.session?.access_token) {
          activeAccessToken = data.session.access_token;
        }
      } catch {
        // Proceed with existing token if refresh fails transiently.
      }
    }
    const constraintParts: string[] = [];
    if (scaleConstraint) constraintParts.push(`Scale: ${scaleConstraint}`);
    if (cloudConstraint) constraintParts.push(`Cloud/Runtime: ${cloudConstraint}`);
    if (priorityConstraints.length) constraintParts.push(`Priorities: ${priorityConstraints.join(', ')}`);
    if (refineAsNewDraft && selectedNodeName) {
      constraintParts.push(`Focus patch primarily on "${selectedNodeName}" and its immediate neighbors while preserving unaffected components`);
    }
    const query = constraintParts.length
      ? `${baseQuery}\n[Constraints: ${constraintParts.join(' | ')}]`.slice(0, 2000)
      : baseQuery;
    if (baseQuery.length > 2000) {
      setGenerationNotice('Design requests must be at most 2,000 characters. Shorten this request or discuss requirements in Chat first.');
      return;
    }
    const context = prepareDesignHistory(
      messages
        .filter(message => message.includeInContext)
        .map(({ role, content }) => ({
          role,
          content:
            role === 'assistant'
              ? extractCanvasPatchFromReply(content).displayText
              : content,
        }))
        .filter(({ content }) => Boolean(content.trim())),
    );
    const version = conversationVersion.current;
    const controller = new AbortController();
    generationAbort.current = controller;
    const isCurrent = () => conversationVersion.current === version;
    const cancellation = createDesignGenerationCancellation(activeAccessToken, {
      signal: controller.signal,
      onStateChange: state => { if (isCurrent()) setGenerationStopState(state); },
      onError: message => { if (isCurrent()) setGenerationNotice(message); },
    });
    generationCancellation.current = cancellation;
    let currentDraft: SavedDesignDraft | null = null;
    const rememberDraft = (draft: SavedDesignDraft) => {
      if (!isCurrent()) return;
      currentDraft = draft;
      setLastSavedDraft(draft);
      try { persistSavedDraft(window.sessionStorage, session.user.id, draft); } catch { /* Storage may be disabled. */ }
    };
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: query,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, userMessage]);
    setIsGeneratingDesign(true);
    setGenerationNotice('');
    setGenerationStopState('idle');
    setGenerationProgress({ phase: 'preparing' });
    setContextNotice(context.droppedMessages
      ? 'Earlier conversation messages were omitted from generation to fit the context limits. They remain visible above.'
      : '');
    const genStartedAt = Date.now();
    recordCanvasDebugEvent({
      source: 'generation',
      phase: 'start',
      status: 'info',
      ...(refineAsNewDraft && isDesignId(sourceDesignId) ? { designId: sourceDesignId } : {}),
    });
    try {
      const result = await generateDesignStream({
        query, history: context.history,
        ...(refineAsNewDraft && isDesignId(sourceDesignId) ? { designId: sourceDesignId } : {}),
        options: DEFAULT_GENERATION_OPTIONS,
      }, activeAccessToken, {
        signal: controller.signal,
        onProgress: progress => {
          if (!isCurrent()) return;
          cancellation.onProgress(progress);
          setGenerationProgress(progress);
          recordCanvasDebugEvent({
            source: 'generation',
            phase: progress.phase,
            status: 'info',
            ...(progress.runId ? { runId: progress.runId } : {}),
            durationMs: Date.now() - genStartedAt,
          });
        },
        onDraft: rememberDraft,
      });
      if (!isCurrent()) return;
      recordCanvasDebugEvent({
        source: 'generation',
        phase: 'complete',
        status: generationMeetsQuality(result) ? 'ok' : 'warn',
        designId: result.designId,
        durationMs: Date.now() - genStartedAt,
        detail: `${result.metadata.componentsCount} nodes · ${result.metadata.connectionsCount} edges`,
      });
      // Completed generation already renders an inline Open draft button in the message bubble,
      // so clear the transient recovery banner to avoid leaving a stale banner above the composer.
      dismissSavedDraft();
      setGenerationNotice(cancellation.isStopRequested()
        ? 'Generation finished before stop took effect — open the draft above.' : '');
      setInputValue('');
      setMessages(prev => [
        ...prev,
        {
          id: `${Date.now()}-design`, role: 'assistant', timestamp: new Date(),
          content: generationMeetsQuality(result)
            ? `Saved draft: ${result.name}\nValidation criteria met. Review the design before use.`
            : `Incomplete saved draft: ${result.name}\nValidation criteria were not all met. Review the issues below before use.`,
          designId: result.designId, generationResult: result,
          // Generated reports and reasoning are never fed back as conversation instructions.
          includeInContext: false,
        },
      ]);
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof DesignGenerationError && error.designId && currentDraft?.designId !== error.designId) {
        rememberDraft({ designId: error.designId, name: 'Saved draft (review required)', componentsCount: 0, connectionsCount: 0 });
      }
      setGenerationNotice(controller.signal.aborted
        ? 'Generation stopped by you. Your request and any saved draft have been kept.'
        : error instanceof DesignGenerationError ? error.message
          : 'Generation failed. Your request and any saved draft have been kept.');
    } finally {
      cancellation.finish();
      if (isCurrent()) {
        setIsGeneratingDesign(false);
        setGenerationProgress(null);
        setGenerationStopState('idle');
      }
      if (generationAbort.current === controller) generationAbort.current = null;
      if (generationCancellation.current === cancellation) generationCancellation.current = null;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const isCompactMobile = Boolean(mobileViewport?.keyboardOpen);
  const isCompactLayout = isCompactMobile || isShortDesktop;

  return (
    <>
      {/* Expandable Sidebar */}
      <div
        data-testid="chat-sidebar-container"
        style={
          isExpanded && mobileViewport
            ? { top: `${mobileViewport.top}px`, height: `${mobileViewport.height}px`, bottom: 'auto' }
            : undefined
        }
        className={`fixed top-16 bottom-0 right-0 bg-white dark:bg-neutral-800 border-l border-teal-200 dark:border-teal-900 shadow-2xl shadow-teal-900/10 flex flex-col overflow-hidden ${
          isExpanded
            ? isCompactMobile
              ? 'w-full md:w-96 z-[2100]'
              : 'w-full md:w-96 z-[1200]'
            : 'w-0 z-40'
        }`}
      >
        {/* Chat Header - Fixed at top */}
        {isExpanded && (
          <div className={`${isCompactLayout ? 'px-3 py-1.5' : 'px-3.5 py-2.5'} border-b border-teal-100 dark:border-teal-900/60 bg-white dark:bg-neutral-800 shrink-0`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={`flex items-center gap-2 font-bold text-gray-900 dark:text-gray-100 ${isCompactLayout ? 'text-sm' : 'text-base'}`}>
                <span className="rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300 p-1">
                  <Bot size={16} aria-hidden="true" />
                </span>
                AI Assistant
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={resetConversation}
                  disabled={isBusy}
                  className="rounded-lg px-2 py-1 text-xs text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-900/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50"
                >
                  New chat
                </button>
                <button
                  onClick={() => setIsExpanded(false)}
                  className="p-1.5 hover:bg-sky-50 dark:hover:bg-sky-900/30 rounded-lg text-gray-500 dark:text-gray-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  aria-label="Close AI chat"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            {!isCompactLayout && (
            <div className="mt-2 space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={effectiveUseQwen}
                  disabled={isBusy || Boolean(attachment) || !isSignedIn}
                  onChange={(event) => setUseLocalQwenPreference(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-gray-300 accent-teal-700 focus-visible:ring-2 focus-visible:ring-teal-500"
                />
                <span>
                  Use local Qwen
                  {authLoading
                    ? ''
                    : !isSignedIn
                      ? ' (sign in for Gemini)'
                      : !effectiveUseQwen
                        ? ' · using Gemini'
                        : ''}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  data-testid="cobuild-mode-checkbox"
                  checked={coBuildMode}
                  disabled={isBusy || Boolean(attachment)}
                  onChange={(event) => setCoBuildMode(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-gray-300 accent-sky-600 focus-visible:ring-2 focus-visible:ring-sky-500"
                />
                <span>
                  {hasCanvas
                    ? `Step-by-step co-build · ${liveCanvas.nodes.length} on canvas`
                    : 'Step-by-step co-build · opens canvas on apply'}
                </span>
              </label>
              {hasLoadedDesign && (
                <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={includeDesignContext}
                    disabled={isBusy || Boolean(attachment)}
                    onChange={(event) => setIncludeDesignContext(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-gray-300 accent-teal-700 focus-visible:ring-2 focus-visible:ring-teal-500"
                  />
                  <span className="truncate">
                    Loaded design{sourceDesignName ? `: ${sourceDesignName}` : ''}
                  </span>
                </label>
              )}
              {hasCanvas && includeDesignContext && (selectedConnection || selectedNodeName || selectedFlow) && (
                <div
                  data-testid="chat-selection-focus-pill"
                  className="flex items-center gap-1.5 text-[11px] text-teal-700 dark:text-teal-300"
                >
                  <span className="truncate rounded-md bg-teal-50 dark:bg-teal-900/40 border border-teal-200 dark:border-teal-800 px-2 py-0.5">
                    {selectedConnection
                      ? `Focus: ${selectedConnection.fromDisplayName || selectedConnection.from} → ${selectedConnection.toDisplayName || selectedConnection.to}${selectedConnection.label ? ` (${selectedConnection.label})` : ''}`
                      : selectedNodeName
                        ? `Focus: ${selectedNodeDisplayName || selectedNodeName}${selectedFlow ? ` · ${selectedFlow.name}` : ''}`
                        : `Focus: Flow — ${selectedFlow!.name} (${selectedFlow!.steps.length} steps)`}
                  </span>
                  <button
                    type="button"
                    data-testid="clear-selection-focus-btn"
                    onClick={() => {
                      setSelectedNodeName(null);
                      setSelectedNodeDisplayName(null);
                      setSelectedConnection(null);
                      setSelectedFlow(null);
                    }}
                    disabled={isBusy}
                    aria-label="Clear focused selection"
                    className="rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-50"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            )}
          </div>
        )}

        {/* Messages Container */}
        {isExpanded && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="flex items-center justify-center h-full text-center px-4">
                <div>
                  <div className="w-16 h-16 bg-teal-50 dark:bg-teal-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Sparkles className="text-teal-700 dark:text-teal-300" size={24} aria-hidden="true" />
                  </div>
                  <p className="text-gray-500 dark:text-gray-400 text-sm mb-2">
                    Start a conversation or generate a system design
                  </p>
                  <p className="text-gray-400 dark:text-gray-500 text-xs">
                    Try: "Design a microservices architecture for an e-commerce platform"
                  </p>
                </div>
              </div>
            ) : (
              <>
                {messages.map((message, idx) => {
                  const parsedReply =
                    message.role === 'assistant'
                      ? extractCanvasPatchFromReply(message.content)
                      : null;
                  const visibleContent = parsedReply ? parsedReply.displayText : message.content;
                  const patch = parsedReply?.patch ?? null;
                  const isPatchApplied = Boolean(appliedPatchIds[message.id]);
                  const handleApplyPatch = (proposal: CanvasPatchProposal) => {
                    if (!hasCanvas) {
                      const nextApplied = { ...appliedPatchIds, [message.id]: true };
                      stashPendingCanvasPatch(window.sessionStorage, {
                        patch: proposal,
                        patchId: message.id,
                      });
                      stashPendingChatHandoff(window.sessionStorage, {
                        ownerId: session?.user.id ?? null,
                        messages: messages.map((m) => ({
                          id: m.id,
                          role: m.role,
                          content: m.content,
                          timestamp: m.timestamp.toISOString(),
                          ...(m.attachmentName ? { attachmentName: m.attachmentName } : {}),
                          ...(typeof m.includeInContext === 'boolean'
                            ? { includeInContext: m.includeInContext }
                            : {}),
                          ...(m.designId ? { designId: m.designId } : {}),
                        })),
                        appliedPatchIds: nextApplied,
                        scaleConstraint,
                        cloudConstraint,
                        priorityConstraints,
                        coBuildMode,
                      });
                      setAppliedPatchIds(nextApplied);
                      router.push('/design?id=new');
                      return;
                    }
                    window.dispatchEvent(
                      new CustomEvent('nighutlabs:apply-canvas-patch', {
                        detail: { patch: proposal, patchId: message.id },
                      }),
                    );
                    setAppliedPatchIds((prev) => ({ ...prev, [message.id]: true }));
                  };
                  const handleUndoPatch = () => {
                    window.dispatchEvent(
                      new CustomEvent('nighutlabs:undo-canvas-patch', {
                        detail: { patchId: message.id },
                      }),
                    );
                    setAppliedPatchIds((prev) => ({ ...prev, [message.id]: false }));
                  };

                  return (
                  <div
                    key={message.id}
                    className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-2 ${
                        message.role === 'user'
                          ? 'bg-teal-700 text-white'
                          : 'bg-gray-100 dark:bg-neutral-700 text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      {message.attachmentName && (
                        <p className="mb-1 text-xs break-all">
                          Attachment: {message.attachmentName}
                        </p>
                      )}
                      {message.role === 'assistant' ? (
                        <ChatMarkdown
                          content={
                            idx === messages.length - 1 && isLoading && streamingCompletion
                              ? `${visibleContent}${extractCanvasPatchFromReply(streamingCompletion).displayText}`
                              : visibleContent
                          }
                        />
                      ) : (
                        <p className="text-sm whitespace-pre-wrap break-words">{visibleContent}</p>
                      )}
                      {message.role === 'assistant' &&
                        !patch &&
                        idx === messages.length - 1 &&
                        !isBusy &&
                        coBuildMode &&
                        message.meta?.mode === 'pivot' && (
                          <div
                            data-testid="cobuild-pivot-card"
                            className="mt-2.5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 space-y-2"
                          >
                            <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                              Different topic detected{message.meta.pivotTopic ? ` (${message.meta.pivotTopic})` : ''} while{' '}
                              <span className="font-semibold">
                                {message.meta.currentCanvasName || 'your current canvas'}
                              </span>{' '}
                              ({message.meta.currentNodeCount ?? liveCanvas.nodes.length} components) is open.
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                data-testid="cobuild-pivot-fresh-btn"
                                onClick={() => {
                                  const recentPair = messages.slice(Math.max(0, idx - 1), idx + 1);
                                  setContextScopeOverride(null);
                                  if (hasCanvas && !hasLoadedDesign) {
                                    // Already on /design?id=new -> reset local unsaved canvas cleanly in place
                                    setMessages(recentPair);
                                    setAppliedPatchIds({});
                                    window.dispatchEvent(new CustomEvent('nighutlabs:start-fresh-canvas'));
                                  } else {
                                    stashPendingChatHandoff(window.sessionStorage, {
                                      ownerId: session?.user.id ?? null,
                                      messages: recentPair.map((m) => ({
                                        id: m.id,
                                        role: m.role,
                                        content: m.content,
                                        timestamp: m.timestamp.toISOString(),
                                        includeInContext: true,
                                      })),
                                      appliedPatchIds: {},
                                      scaleConstraint,
                                      cloudConstraint,
                                      priorityConstraints,
                                      coBuildMode,
                                      forceFreshNewCanvas: true,
                                    });
                                    router.push('/design?id=new');
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white transition-colors"
                              >
                                <Plus size={12} aria-hidden="true" />
                                <span>Start fresh canvas</span>
                              </button>
                              <button
                                type="button"
                                data-testid="cobuild-pivot-keep-btn"
                                onClick={() => {
                                  setContextScopeOverride('current_canvas');
                                  const topic = message.meta?.pivotTopic;
                                  void sendChatPrompt(
                                    topic
                                      ? `Keep the current canvas and adapt/extend it for ${topic}`
                                      : 'Keep the current canvas and continue here',
                                    { contextScopeOverride: 'current_canvas' },
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-neutral-700 transition-colors"
                              >
                                <Layers size={12} aria-hidden="true" />
                                <span>Keep current canvas</span>
                              </button>
                            </div>
                          </div>
                        )}
                      {message.role === 'assistant' &&
                        !patch &&
                        idx === messages.length - 1 &&
                        !isBusy &&
                        coBuildMode &&
                        message.meta?.mode !== 'pivot' &&
                        isDiscoveryClarificationReply(visibleContent, false) && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              data-testid="cobuild-use-defaults-btn"
                              onClick={() => void sendChatPrompt('Use sensible defaults and start Step 1')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white transition-colors"
                            >
                              <Layers size={12} aria-hidden="true" />
                              <span>Start Step 1 (defaults)</span>
                            </button>
                            {isSignedIn && (
                              <button
                                type="button"
                                data-testid="cobuild-generate-defaults-btn"
                                onClick={() =>
                                  void handleGenerateDesign(
                                    true,
                                    'Generate the complete system design using the sensible defaults discussed above.',
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-700 hover:bg-sky-800 text-white transition-colors"
                              >
                                <Sparkles size={12} aria-hidden="true" />
                                <span>Generate full design</span>
                              </button>
                            )}
                          </div>
                        )}
                      {message.role === 'assistant' && patch && (
                        <div
                          data-testid="cobuild-patch-card"
                          className="mt-3 rounded-xl border border-sky-200 dark:border-sky-800/80 bg-white dark:bg-neutral-800/90 p-2.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Layers size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                              <span className="text-xs font-semibold text-gray-900 dark:text-gray-100 leading-snug">
                                {patch.summary}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1 text-[10px] font-mono">
                            {(() => {
                              const labelFor = (ref: string) => {
                                const fromPatch = patch.addNodes.find((n) => n.name === ref);
                                if (fromPatch?.displayName) return fromPatch.displayName;
                                const fromCanvas = liveCanvas?.nodes.find((n) => n.name === ref);
                                return fromCanvas?.displayName || ref;
                              };
                              return (
                                <>
                                  {(patch.removeNodes || []).map((name) => (
                                    <span
                                      key={`rm-${name}`}
                                      className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                                    >
                                      - Remove {labelFor(name)}
                                    </span>
                                  ))}
                                  {(patch.removeConnections || []).map((c, ci) => (
                                    <span
                                      key={`rm-edge-${c.from}-${c.to}-${ci}`}
                                      className="px-1.5 py-0.5 rounded bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/70 text-rose-700 dark:text-rose-300"
                                    >
                                      - {labelFor(c.from)} → {labelFor(c.to)}
                                    </span>
                                  ))}
                                  {patch.addNodes.map((n) => (
                                    <span
                                      key={n.name}
                                      className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200"
                                    >
                                      + {n.displayName} ({n.type})
                                    </span>
                                  ))}
                                  {patch.addConnections.map((c, ci) => (
                                    <span
                                      key={`${c.from}-${c.to}-${ci}`}
                                      className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300"
                                    >
                                      {labelFor(c.from)} → {labelFor(c.to)}
                                    </span>
                                  ))}
                                </>
                              );
                            })()}
                          </div>
                          {patch.addNodes.some((n) => n.costNote || n.latencyNote) &&
                            (patch.addNodes.length > 2 ? (
                              <details className="text-[10px] text-gray-600 dark:text-gray-300 border-t border-gray-100 dark:border-neutral-700/70 pt-1.5">
                                <summary className="cursor-pointer font-medium text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100">
                                  Cost &amp; latency notes ({patch.addNodes.filter((n) => n.costNote || n.latencyNote).length} components)
                                </summary>
                                <div className="mt-1 space-y-1">
                                  {patch.addNodes.map((n) =>
                                    n.costNote || n.latencyNote ? (
                                      <div key={`meta-${n.name}`} className="leading-snug">
                                        <span className="font-semibold text-gray-800 dark:text-gray-100">{n.displayName}:</span>{' '}
                                        {n.costNote && (
                                          <span>
                                            <span className="font-semibold text-amber-700 dark:text-amber-300">Cost:</span> {n.costNote}
                                          </span>
                                        )}
                                        {n.costNote && n.latencyNote ? ' · ' : ''}
                                        {n.latencyNote && (
                                          <span>
                                            <span className="font-semibold text-teal-700 dark:text-teal-300">Latency:</span> {n.latencyNote}
                                          </span>
                                        )}
                                      </div>
                                    ) : null,
                                  )}
                                </div>
                              </details>
                            ) : (
                              <div className="text-[10px] text-gray-600 dark:text-gray-300 space-y-0.5 border-t border-gray-100 dark:border-neutral-700/70 pt-1.5">
                                {patch.addNodes.map((n) =>
                                  n.costNote || n.latencyNote ? (
                                    <div key={`meta-${n.name}`} className="leading-snug">
                                      {n.costNote && (
                                        <div>
                                          <span className="font-semibold text-amber-700 dark:text-amber-300">Cost:</span> {n.costNote}
                                        </div>
                                      )}
                                      {n.latencyNote && (
                                        <div>
                                          <span className="font-semibold text-teal-700 dark:text-teal-300">Latency:</span> {n.latencyNote}
                                        </div>
                                      )}
                                    </div>
                                  ) : null,
                                )}
                              </div>
                            ))}
                          {isPatchApplied ? (
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700/20 border border-emerald-600/60 text-emerald-700 dark:text-emerald-300">
                                <Check size={13} />
                                <span>Applied to Canvas</span>
                              </div>
                              <button
                                type="button"
                                data-testid="cobuild-undo-btn"
                                onClick={handleUndoPatch}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 dark:border-neutral-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors"
                              >
                                Undo
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid="cobuild-apply-btn"
                              onClick={() => handleApplyPatch(patch)}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors bg-sky-700 hover:bg-sky-800 text-white"
                            >
                              {hasCanvas ? <Plus size={13} /> : <ExternalLink size={13} />}
                              <span>{hasCanvas ? 'Apply to Canvas' : 'Open Canvas & Apply'}</span>
                            </button>
                          )}
                          {patch.addNodes.length >= 3 && isSignedIn && !isBusy && (
                            <button
                              type="button"
                              data-testid="cobuild-upgrade-blueprint-btn"
                              onClick={() =>
                                void handleGenerateDesign(
                                  true,
                                  'Generate the complete production system design blueprint with groups, critical flows, and ADRs incorporating all requirements and components discussed in our conversation.',
                                )
                              }
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-200 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors"
                            >
                              <Sparkles size={12} aria-hidden="true" />
                              <span>Generate Full Blueprint (Groups, Flows &amp; ADRs)</span>
                            </button>
                          )}
                        </div>
                      )}
                      {message.role === 'assistant' && message.generationResult && (
                        <div className="mt-3 rounded-lg border border-teal-200 dark:border-teal-900 bg-white/70 dark:bg-neutral-800/70 p-2.5">
                          <div className="text-xs text-gray-700 dark:text-gray-300 space-y-1">
                            <p>Validation: {generationMeetsQuality(message.generationResult) ? 'Criteria met — review required' : 'Incomplete — review required'}</p>
                            <p>Score: {message.generationResult.validationDetails.score} / 100 · Threshold: {message.generationResult.metadata.validationThreshold}</p>
                            <p>Checks passed: {message.generationResult.validationDetails.passed ? 'Yes' : 'No'} · Threshold met: {message.generationResult.metadata.thresholdMet ? 'Yes' : 'No'}</p>
                            <p>Components: {message.generationResult.metadata.componentsCount} · Connections: {message.generationResult.metadata.connectionsCount}</p>
                            {message.generationResult.metadata.retrieval && (
                              <details className="pt-1">
                                <summary className="cursor-pointer font-semibold">Retrieved references ({message.generationResult.metadata.retrieval.citations.length})</summary>
                                <p className="mt-1">Conditional guidance, not proof this draft implements it.</p>
                                <ul className="list-disc pl-4">
                                  {message.generationResult.metadata.retrieval.citations.map(source => (
                                    <li key={source.id}>
                                      <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.section} className="underline focus-visible:outline focus-visible:outline-2">{source.title}</a>
                                    </li>
                                  ))}
                                </ul>
                                <p className="mt-1 font-semibold">Evidence limitations:</p>
                                <ul className="list-disc pl-4">
                                  {message.generationResult.metadata.retrieval.gaps.map((gap, index) => <li key={index}>{gap}</li>)}
                                </ul>
                              </details>
                            )}
                            {(['missingRequirements', 'gaps', 'recommendations'] as const).map(key =>
                              message.generationResult!.validationDetails[key].length > 0 && (
                                <div key={key}>
                                  <p className="font-semibold">{key === 'missingRequirements' ? 'Missing requirements' : key === 'gaps' ? 'Gaps' : 'Recommendations'}:</p>
                                  <ul className="list-disc pl-4">
                                    {message.generationResult!.validationDetails[key].map((item, index) => <li key={index}>{item}</li>)}
                                  </ul>
                                </div>
                              ),
                            )}
                          </div>
                        </div>
                      )}
                      {/* Show "View Design" button if message has a designId */}
                      {message.designId && (
                        <button
                          onClick={() => router.push(`/design?id=${message.designId}`)}
                          className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-800"
                        >
                          <Sparkles size={16} aria-hidden="true" />
                          <span>Open draft</span>
                          <ExternalLink size={16} aria-hidden="true" />
                        </button>
                      )}
                      <p
                        className={`text-xs mt-1 ${
                          message.role === 'user'
                            ? 'text-teal-50'
                            : 'text-gray-500 dark:text-gray-400'
                        }`}
                      >
                        {message.timestamp.toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </div>
                  );
                })}
                {/* Show streaming completion as a new message if not yet added to messages */}
                {isLoading && streamingCompletion && (() => {
                  const parsedStreaming = extractCanvasPatchFromReply(streamingCompletion);
                  return (
                  <div className="flex justify-start">
                    <div className="max-w-[88%] rounded-2xl px-4 py-2 bg-gray-100 dark:bg-neutral-700 text-gray-900 dark:text-gray-100">
                      <ChatMarkdown content={parsedStreaming.displayText} />
                      {parsedStreaming.hasPendingPatchFence && (
                        <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-sky-700 dark:text-sky-300 font-medium">
                          <Loader2 size={12} className="animate-spin" />
                          <span>Preparing canvas step…</span>
                        </div>
                      )}
                    </div>
                  </div>
                  );
                })()}
                {isBusy && (
                  <div className="flex justify-start">
                    <div className="bg-gray-100 dark:bg-neutral-700 rounded-2xl px-4 py-3 flex items-center gap-2">
                      <Loader2 className="text-teal-600 dark:text-teal-400 animate-spin motion-reduce:animate-none" size={20} aria-hidden="true" />
                      {isGeneratingDesign && (
                        <span role="status" className="text-sm text-gray-600 dark:text-gray-300">
                          {generationStopState !== 'idle' ? 'Stopping — waiting for any pending save to finish'
                            : generationProgress ? PHASE_LABELS[generationProgress.phase] : 'Preparing requirements'}…
                          {generationProgress?.attempt !== undefined && ` Attempt ${generationProgress.attempt}${generationProgress.totalAttempts !== undefined ? ` of ${generationProgress.totalAttempts}` : ''}`}
                          {generationProgress?.score !== undefined && ` · Score ${generationProgress.score}/100`}
                        </span>
                      )}
                      {isLoading && chatPhase && (
                        <span role="status" aria-live="polite" className="text-sm text-gray-600 dark:text-gray-300">
                          {CHAT_PHASE_LABELS[chatPhase]} <span aria-hidden="true">{chatElapsed}s</span>
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>
        )}

        {/* Input Area - Fixed at bottom */}
        {isExpanded && (
          <div className={`${isCompactLayout ? 'px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]' : 'px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:p-3.5'} border-t border-teal-100 dark:border-teal-900/60 bg-white dark:bg-neutral-800 shrink-0`}>
            <form
              onSubmit={handleSubmit}
              onDragEnter={handleAttachmentDragOver}
              onDragOver={handleAttachmentDragOver}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                  setIsDraggingAttachment(false);
                }
              }}
              onDrop={handleAttachmentDrop}
              aria-label="Chat composer"
              className={`flex flex-col ${isCompactLayout ? 'gap-1.5' : 'gap-2'} ${isDraggingAttachment ? 'rounded-xl outline outline-2 outline-offset-4 outline-sky-500 bg-sky-50 dark:bg-sky-950' : ''}`}
            >
              <div className={`${isCompactMobile ? 'max-h-14' : isShortDesktop ? 'max-h-20' : 'max-h-44'} overflow-y-auto space-y-2 empty:hidden`}>
              {isDraggingAttachment && (
                <p role="status" className="text-sm text-sky-700 dark:text-sky-300">
                  Drop one image or PDF here
                </p>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={handleAttachmentChange}
                aria-label="Choose an image or PDF"
                disabled={isBusy}
                className="sr-only"
                tabIndex={-1}
              />
              {attachment && (
                <div className="flex items-center gap-2 rounded-lg border border-gray-200 dark:border-neutral-600 p-2 text-sm text-gray-700 dark:text-gray-200">
                  {attachment.type === 'application/pdf' ? <FileText size={20} className="text-amber-700 dark:text-amber-300" aria-hidden="true" /> : <FileImage size={20} className="text-sky-700 dark:text-sky-300" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate" title={attachment.name}>{attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => { setAttachment(null); setAttachmentError(''); }}
                    aria-label={`Remove attachment ${attachment.name}`}
                    disabled={isBusy}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
              {isDesignId(sourceDesignId) && (
                <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={refineAsNewDraft} disabled={isBusy}
                    onChange={event => setRefinementSourceId(event.target.checked ? sourceDesignId! : null)} className="h-3.5 w-3.5 accent-teal-700 focus-visible:ring-2 focus-visible:ring-teal-500" />
                  <span className="truncate">
                    Refine as new draft (keeps original)
                    {selectedNodeName ? ` · ${selectedNodeName}` : ''}
                  </span>
                </label>
              )}
              {showGeneratePreFlight && (
                <div
                  data-testid="generate-preflight-card"
                  className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-2.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sky-900 dark:text-sky-100 leading-snug">
                      <span className="font-semibold">Need sharper context?</span> Clarify scale &amp; trade-offs in Chat first, expand optional constraints below, or generate now with defaults.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowGeneratePreFlight(false)}
                      aria-label="Dismiss quick context prompt"
                      className="rounded p-0.5 text-sky-700/70 dark:text-sky-300/70 hover:text-sky-900 dark:hover:text-sky-100 shrink-0"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="preflight-clarify-btn"
                      onClick={() => void sendChatPrompt(inputValue.trim())}
                      className="px-2.5 py-1.5 rounded-lg border border-teal-600/70 text-teal-800 dark:text-teal-200 hover:bg-teal-50 dark:hover:bg-teal-900/40 font-medium transition-colors"
                    >
                      Clarify in Chat first
                    </button>
                    <button
                      type="button"
                      data-testid="preflight-generate-btn"
                      onClick={() => void handleGenerateDesign(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-medium transition-colors"
                    >
                      Generate now
                    </button>
                  </div>
                </div>
              )}
              {/* Optional Pre-Generation Constraint Chips */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowConstraints((v) => !v)}
                  disabled={isBusy || Boolean(attachment)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-200 disabled:opacity-50"
                >
                  <SlidersHorizontal size={12} aria-hidden="true" />
                  <span>
                    Generation constraints{activeConstraintCount > 0 ? ` (${activeConstraintCount} active)` : ''}
                  </span>
                </button>
                {showConstraints && (
                  <div
                    data-testid="generation-constraints-panel"
                    className="rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-900/70 p-2.5 space-y-2 text-[11px]"
                  >
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">Scale</div>
                      <div className="flex flex-wrap gap-1">
                        {SCALE_PRESETS.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setScaleConstraint((prev) => (prev === opt ? null : opt))}
                            className={`px-2 py-0.5 rounded-md border transition-colors ${
                              scaleConstraint === opt
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'border-gray-300 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-neutral-800'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">Cloud / Runtime</div>
                      <div className="flex flex-wrap gap-1">
                        {CLOUD_PRESETS.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setCloudConstraint((prev) => (prev === opt ? null : opt))}
                            className={`px-2 py-0.5 rounded-md border transition-colors ${
                              cloudConstraint === opt
                                ? 'bg-teal-600 text-white border-teal-600'
                                : 'border-gray-300 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-neutral-800'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">Priorities</div>
                      <div className="flex flex-wrap gap-1">
                        {PRIORITY_PRESETS.map((opt) => {
                          const selected = priorityConstraints.includes(opt);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setPriorityConstraints((prev) =>
                                  selected ? prev.filter((p) => p !== opt) : [...prev, opt],
                                )
                              }
                              className={`px-2 py-0.5 rounded-md border transition-colors ${
                                selected
                                  ? 'bg-purple-600 text-white border-purple-600'
                                  : 'border-gray-300 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-neutral-800'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {!authLoading && !session?.access_token && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  <button
                    type="button"
                    onClick={() => {
                      const currentPath =
                        typeof window !== 'undefined'
                          ? `${window.location.pathname}${window.location.search}`
                          : '/mydesigns';
                      router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
                    }}
                    className="underline font-medium"
                  >
                    Sign in
                  </button>{' '}
                  to generate saved drafts. Chat remains available.
                </p>
              )}
              {generationNotice && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{generationNotice}</p>}
              {lastSavedDraft && (isGeneratingDesign || Boolean(generationNotice)) && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/30 px-2.5 py-1.5 text-xs text-gray-700 dark:text-gray-300">
                  <span className="truncate" title={lastSavedDraft.name}>
                    Draft: <span className="font-medium">{lastSavedDraft.name}</span>
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      className="rounded-sm font-medium text-sky-700 dark:text-sky-300 underline hover:text-sky-900 dark:hover:text-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                      href={`/design?id=${lastSavedDraft.designId}`}
                      target={isGeneratingDesign ? '_blank' : undefined}
                      rel={isGeneratingDesign ? 'noopener noreferrer' : undefined}
                    >
                      {isGeneratingDesign ? 'Preview' : 'Open'}
                    </a>
                    {!isGeneratingDesign && (
                      <button
                        type="button"
                        onClick={dismissSavedDraft}
                        aria-label="Dismiss saved draft notice"
                        className="rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )}
              {isGeneratingDesign && (
                <>
                  <button type="button" onClick={() => {
                    setGenerationNotice('');
                    generationCancellation.current?.requestStop();
                  }} disabled={generationStopState !== 'idle'}
                    className="rounded-lg border border-amber-300 dark:border-amber-800 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50">
                    {generationStopState === 'idle' ? 'Stop generation' : 'Stopping…'}
                  </button>
                  {generationStopState !== 'idle' && (
                    <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
                      Waiting for server to confirm stop…
                    </p>
                  )}
                </>
              )}
              {contextNotice && (
                <div role="status" className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                  <span>{contextNotice}</span>
                  <button
                    type="button"
                    onClick={() => setContextNotice('')}
                    aria-label="Dismiss context notice"
                    className="rounded p-0.5 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              )}
              {attachmentError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{attachmentError}</p>}
              </div>
              {hasCanvas && includeDesignContext && !isBusy && !isCompactLayout && (selectedConnection || selectedNodeName || selectedFlow) && (
                <div
                  data-testid="chat-selection-quick-prompts"
                  className="flex items-center gap-1 overflow-x-auto shrink-0 pb-0.5"
                >
                  {(selectedConnection
                    ? [
                        {
                          label: 'Latency & retries',
                          prompt: `Analyze p99 latency, timeout, and retry/idempotency trade-offs for the selected connection ${selectedConnection.fromDisplayName || selectedConnection.from} → ${selectedConnection.toDisplayName || selectedConnection.to}.`,
                        },
                        {
                          label: 'Make async',
                          prompt: `Should we decouple the selected connection ${selectedConnection.fromDisplayName || selectedConnection.from} → ${selectedConnection.toDisplayName || selectedConnection.to} with an async queue? If yes, propose the canvas patch.`,
                        },
                        {
                          label: 'Security / auth',
                          prompt: `How should we secure the selected connection ${selectedConnection.fromDisplayName || selectedConnection.from} → ${selectedConnection.toDisplayName || selectedConnection.to} (TLS/mTLS, auth, rate limiting)?`,
                        },
                      ]
                    : selectedNodeName
                      ? [
                          {
                            label: 'Trade-offs & cost',
                            prompt: `Analyze the trade-offs, cost, and p99 latency of the selected component "${selectedNodeDisplayName || selectedNodeName}".`,
                          },
                          {
                            label: 'What if it fails?',
                            prompt: `What happens if the selected component "${selectedNodeDisplayName || selectedNodeName}" goes down or slows down, and how do we mitigate it?`,
                          },
                          {
                            label: 'Optimize / swap',
                            prompt: `How can we optimize or replace the selected component "${selectedNodeDisplayName || selectedNodeName}" for better reliability or lower cost?`,
                          },
                        ]
                      : [
                          {
                            label: 'End-to-end p99',
                            prompt: `Break down the end-to-end p99 latency budget across each hop in the selected flow "${selectedFlow!.name}".`,
                          },
                          {
                            label: 'Bottlenecks & SPOFs',
                            prompt: `Identify the biggest bottlenecks, failure modes, and single points of failure in the selected flow "${selectedFlow!.name}".`,
                          },
                          {
                            label: 'Optimize flow',
                            prompt: `How can we optimize the selected flow "${selectedFlow!.name}" for lower latency or higher reliability? Propose a canvas patch if warranted.`,
                          },
                        ]
                  ).map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => void sendChatPrompt(chip.prompt)}
                      className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Attach an image or PDF"
                  title="Attach an image or PDF (10 MiB; PDF up to 4 pages)"
                  disabled={isBusy}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-200 dark:border-sky-900 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50"
                >
                  <Plus size={20} aria-hidden="true" />
                </button>
                <textarea
                  ref={inputRef}
                  aria-label="Chat message"
                  name="message"
                  autoComplete="off"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    hasCanvas && includeDesignContext && selectedConnection
                      ? `Ask about ${selectedConnection.fromDisplayName || selectedConnection.from} → ${selectedConnection.toDisplayName || selectedConnection.to}...`
                      : hasCanvas && includeDesignContext && selectedNodeName
                        ? `Ask about "${selectedNodeDisplayName || selectedNodeName}"...`
                        : hasCanvas && includeDesignContext && selectedFlow
                          ? `Ask about flow "${selectedFlow.name}"...`
                          : 'Ask a question or describe a system design...'
                  }
                  rows={isCompactLayout ? 1 : 2}
                  className={`min-w-0 flex-1 ${isCompactLayout ? 'min-h-[40px] max-h-20' : 'min-h-[44px] md:min-h-[54px] max-h-28'} px-3 py-2 text-base leading-snug bg-gray-50 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-600 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:focus-visible:ring-teal-400 resize-none text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500`}
                  disabled={isBusy}
                  maxLength={attachment ? MAX_ATTACHMENT_PROMPT_LENGTH : undefined}
                  style={{ 
                    fontSize: '16px',
                    WebkitTextSizeAdjust: '100%',
                    touchAction: 'manipulation'
                  }}
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  data-testid="chat-submit-btn"
                  disabled={(!inputValue.trim() && !attachment) || isBusy}
                  className="shrink-0 flex items-center justify-center gap-1.5 px-4 py-2.5 md:py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Send size={15} className="shrink-0" aria-hidden="true" />
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  data-testid="generate-design-btn"
                  onClick={() => void handleGenerateDesign(false)}
                  disabled={(!inputValue.trim() && !hasChatContextForGeneration) || isBusy || Boolean(attachment)}
                  className="min-w-0 flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 md:py-2 bg-sky-700 hover:bg-sky-800 text-white text-sm font-medium rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Sparkles size={15} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {refineAsNewDraft && isDesignId(sourceDesignId)
                      ? 'Refine Draft'
                      : !inputValue.trim() && hasChatContextForGeneration
                        ? 'Generate from Chat'
                        : 'Generate Design'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Toggle Button - Only show when collapsed */}
      {!isExpanded && (
        <button
          onClick={() => setIsExpanded(true)}
          className="fixed top-[calc(50%-100px)] right-0 -translate-y-1/2 z-[2000] bg-teal-700 hover:bg-teal-800 text-white p-3 shadow-lg shadow-teal-900/20 transition-colors duration-200 group rounded-l-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-900"
          aria-label="Open AI chat"
          title="Open AI Assistant"
        >
          <div className="relative">
            <Bot size={24} className="motion-safe:group-hover:scale-110 motion-safe:transition-transform" aria-hidden="true" />
            <span className="absolute -top-1 -right-1 w-2 h-2 bg-sky-300 rounded-full" aria-hidden="true"></span>
          </div>
        </button>
      )}
    </>
  );
};

export default ChatSidebar;

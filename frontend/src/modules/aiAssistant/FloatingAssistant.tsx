'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { XProvider } from '@ant-design/x';
import { Alert, Button, Checkbox, Input, Modal, Select, Tag, Typography, theme } from 'antd';
import type { MentionsRef } from 'antd/es/mentions';
import { ArrowDown, ArrowLeft, ChevronDown, FileText, History, Maximize2, Minimize2, Plus, RefreshCw, ScanEye, X } from 'lucide-react';
import { streamAiAssistantPageChat, decidePageChatApproval, fetchAiAssistantAgentCatalog, fetchModelCatalog, clientChatDiagnostic, listConversations, createConversation, getConversation, renameConversation, deleteConversation, type ConversationSummary, type ConversationDetail, type ModelCatalogEntry, type AssistantAgentCatalogEntry, type PageChatContext } from 'services/aiAssistant';
import { collectPageContext } from './pageContext';
import { useAssistantPageContext } from './AssistantPageContext';
import { applyChatEvent, failChatTurn, finishChatTurn, type ChatMessage, type ChatStep } from './chatState';
import { validateAgentMentions } from './agentMentions';
import { canContinueConversation, conversationError, conversationModel, hasConfirmedSavedTurn, restoreConversation, type HistoryMessage } from './conversationHistory';
import { MODEL_PREFERENCE_KEY, chatModelRequest, initialModelChoice } from './chatModel';
import AssistantHistory from './AssistantHistory';
import AssistantComposer from './AssistantComposer';
import AssistantMessages from './AssistantMessages';
import AssistantFollowUps from './AssistantFollowUps';
import AssistantWelcome from './AssistantWelcome';
import styles from './FloatingAssistant.module.css';

export default function FloatingAssistant({ pathname, readonly = false, docked, canDock, onDockChange }: {
  pathname: string;
  readonly?: boolean;
  docked: boolean;
  canDock: boolean;
  onDockChange: (docked: boolean) => void;
}) {
  const { token } = theme.useToken();
  const [modal, modalHolder] = Modal.useModal();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<HistoryMessage[]>([]);
  const [conversation, setConversation] = useState<ConversationSummary | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [followingLatest, setFollowingLatest] = useState(true);
  const [historyRows, setHistoryRows] = useState<ConversationSummary[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasNext, setHistoryHasNext] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [canViewAllHistory, setCanViewAllHistory] = useState(false);
  const [historyScope, setHistoryScope] = useState<'mine' | 'all' | undefined>();
  const [historyOwner, setHistoryOwner] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [approvalBusy, setApprovalBusy] = useState<Set<string>>(new Set());
  const [sharePage, setSharePage] = useState(true);
  const [includeContent, setIncludeContent] = useState(true);
  const [context, setContext] = useState<PageChatContext | null>(null);
  const [agents, setAgents] = useState<AssistantAgentCatalogEntry[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [agentsError, setAgentsError] = useState('');
  const [models, setModels] = useState<ModelCatalogEntry[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const modelSelectionRef = useRef<string | null>(null);
  const modelsRequestRef = useRef<AbortController | null>(null);
  const inputRef = useRef<MentionsRef>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const historySequence = useRef(0);
  const unconfirmedSaveRef = useRef<{ requestId?: string; failed: boolean } | null>(null);
  const registeredContext = useAssistantPageContext(pathname);
  const latestMessage = messages.at(-1);
  const busy = loading || historyBusy;
  const reviewing = conversation?.readonly === true;
  const canContinue = canContinueConversation(conversation);
  const modelUnavailable = !selectedModel || !!modelsError || !models.some((model) => model.id === selectedModel);
  const composerDisabled = busy || readonly || !canContinue || needsRefresh;

  const chooseModel = useCallback((value: string, remember = true) => {
    modelSelectionRef.current = value;
    setSelectedModel(value);
    if (remember) {
      try { localStorage.setItem(MODEL_PREFERENCE_KEY, value); } catch { /* The choice remains available for this tab. */ }
    }
  }, []);

  const loadModels = useCallback(async () => {
    if (readonly) return;
    modelsRequestRef.current?.abort();
    const controller = new AbortController();
    modelsRequestRef.current = controller;
    setModelsLoading(true);
    setModelsError('');
    if (!modelSelectionRef.current) {
      try {
        const preferred = initialModelChoice([], localStorage.getItem(MODEL_PREFERENCE_KEY));
        if (preferred) chooseModel(preferred, false);
      } catch { /* Use the server catalog when browser storage is unavailable. */ }
    }
    try {
      const catalog = await fetchModelCatalog(controller.signal);
      if (controller.signal.aborted) return;
      setModels(catalog);
      if (!modelSelectionRef.current) chooseModel(initialModelChoice(catalog, null), false);
    } catch {
      if (!controller.signal.aborted) setModelsError('Available models could not be loaded. Refresh the model list before sending.');
    } finally { if (!controller.signal.aborted) setModelsLoading(false); }
  }, [chooseModel, readonly]);

  const restore = (detail: ConversationDetail, resumeModel = false) => {
    setConversation(detail);
    setMessages(restoreConversation(detail));
    const options = detail.turns.at(-1)?.context_options;
    if (options) { setSharePage(options.share_page); setIncludeContent(options.include_content); }
    if (resumeModel && !detail.readonly) {
      const savedModel = conversationModel(detail);
      if (savedModel) chooseModel(savedModel.id);
    }
    setNeedsRefresh(false);
    unconfirmedSaveRef.current = null;
    setError('');
  };

  const loadHistory = async (page = historyPage, scope = historyScope, owner = historyOwner) => {
    const sequence = ++historySequence.current;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const result = await listConversations(page, undefined, { scope, owner: owner || undefined });
      if (sequence !== historySequence.current) return;
      setHistoryRows(result.results);
      setHistoryHasNext(!!result.next);
      setHistoryPage(page);
      setCanViewAllHistory(result.can_view_all);
    } catch (err) {
      if (sequence === historySequence.current) { setHistoryRows([]); setHistoryError(conversationError(err)); }
    } finally {
      if (sequence === historySequence.current) setHistoryBusy(false);
    }
  };

  const openConversation = async (id: string, clearDraft = true) => {
    if (requestRef.current || historyBusy) return;
    const sequence = ++historySequence.current;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const detail = await getConversation(id);
      if (sequence !== historySequence.current) return;
      const unconfirmed = unconfirmedSaveRef.current;
      if (!clearDraft && !detail.partial_history && unconfirmed && !hasConfirmedSavedTurn(detail, unconfirmed.requestId, unconfirmed.failed)) {
        setConversation(detail);
        setHistoryError(unconfirmed.failed
          ? 'Some output could not be saved and remains visible here. Open the conversation from History to review the saved information before continuing.'
          : 'The saved result is not yet confirmed. Your visible output is retained. Refresh again when the execution has finished.');
        return;
      }
      restore(detail, clearDraft);
      if (clearDraft) setDraft('');
      setApprovalBusy(new Set());
      setShowHistory(false);
    } catch (err) {
      if (sequence === historySequence.current) setHistoryError(conversationError(err));
    } finally {
      if (sequence === historySequence.current) setHistoryBusy(false);
    }
  };

  const newConversation = () => {
    if (requestRef.current || historyBusy) return;
    setConversation(null);
    setFollowingLatest(true);
    setMessages([]);
    setDraft('');
    setError('');
    setHistoryError('');
    setNeedsRefresh(false);
    unconfirmedSaveRef.current = null;
    setApprovalBusy(new Set());
    setShowHistory(false);
    setSharePage(true);
    setIncludeContent(true);
  };

  const rename = async (id: string) => {
    if (!renameTitle.trim() || busy || !historyRows.find((row) => row.id === id)?.can_manage) return;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const updated = await renameConversation(id, renameTitle.trim());
      setHistoryRows((rows) => rows.map((row) => row.id === id ? updated : row));
      setConversation((current) => current?.id === id ? { ...current, ...updated } : current);
      setRenaming(null);
    } catch (err) { setHistoryError(conversationError(err)); }
    finally { setHistoryBusy(false); }
  };

  const remove = (row: ConversationSummary) => {
    if (!row.can_manage || readonly) return;
    modal.confirm({
      title: 'Delete this conversation?',
      content: 'Its messages, shared page snapshots and recorded execution steps will be permanently deleted.',
      okText: 'Delete', okButtonProps: { danger: true }, cancelText: 'Cancel',
      onOk: async () => {
        if (requestRef.current) return;
        setHistoryBusy(true);
        setHistoryError('');
        try {
          await deleteConversation(row.id);
          if (conversation?.id === row.id) { setConversation(null); setMessages([]); setDraft(''); setNeedsRefresh(false); unconfirmedSaveRef.current = null; }
          setRenaming(null);
          await loadHistory(historyRows.length === 1 && historyPage > 1 ? historyPage - 1 : historyPage);
        } catch (err) { setHistoryError(conversationError(err)); }
        finally { setHistoryBusy(false); }
      },
    });
  };

  const capturePage = (): PageChatContext => {
    const page = collectPageContext(document.getElementById('argus-page-content'), pathname, includeContent && !registeredContext);
    return includeContent && registeredContext ? { ...page, ...registeredContext } : page;
  };

  useEffect(() => {
    if (open) {
      setContext(sharePage ? capturePage() : null);
    }
  }, [open, pathname, sharePage, includeContent, registeredContext]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpenRef.current) triggerRef.current?.focus();
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open || readonly) return;
    const controller = new AbortController();
    setAgentsLoading(true);
    setAgentsError('');
    void fetchAiAssistantAgentCatalog(controller.signal).then((catalog) => {
      if (!controller.signal.aborted) setAgents(catalog);
    }).catch(() => {
      if (!controller.signal.aborted) { setAgents([]); setAgentsError('Agent suggestions could not be loaded. Sending will retry.'); }
    }).finally(() => { if (!controller.signal.aborted) setAgentsLoading(false); });
    return () => controller.abort();
  }, [open, readonly]);

  useEffect(() => {
    if (!open) return;
    void loadModels();
    return () => { modelsRequestRef.current?.abort(); };
  }, [open, loadModels]);

  useLayoutEffect(() => {
    const log = historyRef.current;
    if (followingLatest && log) log.scrollTop = messages.length ? log.scrollHeight : 0;
  }, [messages, loading, open, showHistory, followingLatest]);

  useEffect(() => () => { requestRef.current?.abort(); historySequence.current++; }, []);

  const close = () => {
    setFollowingLatest(true);
    setOpen(false);
    onDockChange(false);
  };

  const updateTurn = (index: number, update: (turn: ChatMessage) => ChatMessage) => {
    setMessages((previous) => previous.map((turn, turnIndex) => turnIndex === index ? update(turn) : turn));
  };

  const decideApproval = async (index: number, step: ChatStep, decision: 'approve' | 'reject') => {
    const controller = requestRef.current;
    if (!step.executionId || !controller || controller.signal.aborted || readonly || reviewing || approvalBusy.has(step.id)) return;
    setApprovalBusy((previous) => new Set(previous).add(step.id));
    setError('');
    try {
      await decidePageChatApproval(step.executionId, decision, controller.signal);
      if (controller.signal.aborted) return;
      updateTurn(index, (turn) => turn.status !== 'running' || !turn.steps?.some((item) => item.id === step.id && item.status === 'approval') ? turn : {
        ...turn,
        phase: decision === 'approve' ? 'Approved; waiting for the tool result' : 'Rejected; continuing…',
        steps: turn.steps?.map((item) => item.id === step.id && item.status === 'approval'
          ? { ...item, status: decision === 'approve' ? 'approved' : 'rejected' } : item),
      });
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const status = (err as { response?: { status?: number } })?.response?.status;
      setError(status === 404 || status === 409 || status === 410
        ? 'This approval has expired or has already been decided.'
        : 'Could not confirm the approval status. Check the execution steps before retrying.');
      if (status === 404 || status === 409 || status === 410) updateTurn(index, (turn) => ({
        ...turn, steps: turn.steps?.map((item) => item.id === step.id && item.status === 'approval' ? { ...item, status: 'unconfirmed' } : item),
      }));
    } finally {
      setApprovalBusy((previous) => { const next = new Set(previous); next.delete(step.id); return next; });
    }
  };

  const stop = () => {
    requestRef.current?.abort();
    setMessages((previous) => previous.map((turn) => turn.status === 'running' ? finishChatTurn(turn, 'stopped') : turn));
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || requestRef.current || readonly || historyBusy || !canContinue || needsRefresh || modelsLoading || modelUnavailable || !selectedModel) return;
    const modelSnapshot = models.find((model) => model.id === selectedModel);
    const controller = new AbortController();
    const assistantIndex = messages.length + 1;
    let turnStarted = false;
    let receivedEvent = false;
    let receivedRequestId: string | undefined;
    let saveFailed = false;
    let requestRejected = false;
    let currentConversation = conversation;
    requestRef.current = controller;
    setError('');
    setHistoryError('');
    setLoading(true);
    try {
      const modelFields = chatModelRequest(selectedModel);
      let selectedAgents: string[];
      let catalog: AssistantAgentCatalogEntry[];
      try {
        catalog = await fetchAiAssistantAgentCatalog(controller.signal);
      } catch {
        if (controller.signal.aborted) return;
        setError('Could not verify available agents. Check your session and AI Assistant > Agents, then send again.');
        return;
      }
      if (controller.signal.aborted) return;
      setAgents(catalog);
      setAgentsError('');
      try { selectedAgents = validateAgentMentions(text, catalog); }
      catch (err) { setError(err instanceof Error ? err.message : 'Check your agent mentions.'); return; }
      const snapshot = sharePage ? capturePage() : undefined;
      setContext(snapshot || null);
      if (!currentConversation) {
        currentConversation = await createConversation(controller.signal);
        setConversation(currentConversation);
      }
      if (controller.signal.aborted) return;
      turnStarted = true;
      setFollowingLatest(true);
      setMessages((previous) => [...previous,
        { role: 'user', content: text, pageContext: snapshot },
        { role: 'assistant', content: '', steps: [], status: 'running', phase: 'Connecting…', modelSnapshot },
      ]);
      setDraft('');
      await streamAiAssistantPageChat({
        message: text,
        agent_names: selectedAgents.length ? selectedAgents : undefined,
        conversation_id: currentConversation.id,
        revision: currentConversation.revision,
        context_options: { share_page: sharePage, include_content: includeContent },
        page_context: snapshot,
        ...modelFields,
      }, (event) => {
        if (controller.signal.aborted) return;
        receivedEvent = true;
        receivedRequestId ||= event.request_id;
        if (event.code === 'conversation_save_failed') saveFailed = true;
        updateTurn(assistantIndex, (turn) => applyChatEvent(turn, event));
      }, controller.signal);
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        updateTurn(assistantIndex, (turn) => finishChatTurn(turn, 'stopped'));
        return;
      }
      const diagnostic = clientChatDiagnostic(err);
      requestRejected = !receivedEvent && [400, 401, 403, 404, 406, 409, 413, 429].includes(diagnostic.status_code || 0);
      if (turnStarted) updateTurn(assistantIndex, (turn) => failChatTurn(turn, diagnostic));
      else setError(conversationError(err));
      if (!receivedEvent) { setDraft(text); setHistoryError(turnStarted ? diagnostic.message : conversationError(err)); }
    } finally {
      if (requestRef.current === controller) {
        if (currentConversation && turnStarted) {
          try {
            const detail = await getConversation(currentConversation.id);
            if (detail.partial_history || requestRejected || hasConfirmedSavedTurn(detail, receivedRequestId, saveFailed)) {
              restore(detail);
            } else {
              setConversation(detail);
              setNeedsRefresh(true);
              unconfirmedSaveRef.current = { requestId: receivedRequestId, failed: saveFailed };
              setHistoryError(saveFailed
                ? 'Some output could not be saved and remains visible here. Open the conversation from History to review the saved information before continuing.'
                : 'The saved result is not yet confirmed. Your visible output is retained. Refresh before sending again.');
            }
          } catch {
            setNeedsRefresh(true);
            unconfirmedSaveRef.current = { requestId: receivedRequestId, failed: saveFailed };
            setHistoryError('Could not confirm the saved conversation. Your visible output is retained. Refresh before sending again.');
          }
        }
        requestRef.current = null;
        setLoading(false);
      }
    }
  };

  const selectPrompt = (question: string) => {
    if (composerDisabled || draft) return;
    setDraft(question);
    inputRef.current?.focus();
  };

  return <XProvider>
    <div data-ai-context-exclude className={docked ? styles.dockedRoot : undefined} style={{
      '--assistant-heading': token.colorTextHeading,
      '--assistant-accent': token.colorPrimaryText,
      '--assistant-accent-bg': token.colorPrimaryBg,
      '--assistant-surface': token.colorBgContainer,
      '--assistant-muted': token.colorTextSecondary,
      '--assistant-border': token.colorBorderSecondary,
      '--assistant-secondary-bg': token.colorFillAlter,
    } as React.CSSProperties}>
      {modalHolder}
      {open && (
        <section
          id="argus-ai-chat"
          role="dialog"
          aria-modal="false"
          aria-labelledby="argus-ai-chat-title"
          className={`${styles.panel} ${docked ? styles.dockedPanel : ''}`}
          style={{ background: token.colorBgContainer, color: token.colorText, borderColor: token.colorBorderSecondary, boxShadow: docked ? undefined : token.boxShadowSecondary }}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}
        >
          <header className={styles.header}>
            <span className={styles.brandIcon} aria-hidden="true"><ScanEye size={23} strokeWidth={1.7} /></span>
            <div className={styles.title}>
              <strong id="argus-ai-chat-title" title={showHistory ? undefined : conversation?.title}>{showHistory ? 'Conversation history' : conversation?.title || 'Argus AI'}</strong>
              <span>{showHistory || conversation?.title ? 'Argus AI' : 'Security assistant'}</span>
            </div>
            <div className={styles.headerActions}>
              <Button type="text" icon={<Plus size={18} />} aria-label="New chat" title="New chat" disabled={busy || readonly} onClick={newConversation} />
              <Button type="text" aria-label={showHistory ? 'Back to conversation' : 'Conversation history'}
                title={showHistory ? 'Back to conversation' : 'Conversation history'} disabled={busy}
                icon={showHistory ? <ArrowLeft size={18} /> : <History size={18} />}
                onClick={() => { if (showHistory) setShowHistory(false); else { setFollowingLatest(true); setShowHistory(true); void loadHistory(1); } }} />
              <Button
                type="text"
                aria-label={docked ? 'Restore floating chat' : 'Expand AI chat'}
                aria-pressed={docked}
                title={docked ? 'Restore floating chat' : canDock ? 'Expand AI chat' : 'Widen the page or collapse the sidebar to use split view'}
                disabled={!docked && !canDock}
                icon={docked ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                onClick={() => onDockChange(!docked)}
              />
              <Button type="text" aria-label="Close AI chat" icon={<X size={18} />} onClick={close} />
            </div>
          </header>
          {showHistory ? <AssistantHistory rows={historyRows} activeId={conversation?.id} busy={busy} readonly={readonly}
            error={historyError} page={historyPage} hasNext={historyHasNext}
            filters={canViewAllHistory && <>
              <Select aria-label="Conversation history scope" value={historyScope || 'all'} disabled={busy}
                style={{ minWidth: 135 }} options={[{ value: 'all', label: 'All users' }, { value: 'mine', label: 'My history' }]}
                onChange={(value: 'mine' | 'all') => { setHistoryScope(value); setHistoryOwner(''); void loadHistory(1, value, ''); }} />
              {(historyScope || 'all') === 'all' && <Input.Search aria-label="Filter history by username" placeholder="Username"
                allowClear value={historyOwner} maxLength={150} disabled={busy}
                onChange={(event) => setHistoryOwner(event.target.value)} onSearch={(value) => void loadHistory(1, 'all', value)} />}
            </>}
            editing={{ id: renaming, title: renameTitle, change: setRenameTitle, cancel: () => setRenaming(null), save: rename }}
            onOpen={(id) => void openConversation(id)}
            onRename={(row) => { setRenaming(row.id); setRenameTitle(row.title); }}
            onDelete={remove} onPageChange={(page) => void loadHistory(page)} onRefresh={() => void loadHistory()} /> : <>
          <div className={styles.transcript}>
            <div className={styles.history} ref={historyRef} role="log" aria-live="polite" aria-label="AI conversation" aria-busy={loading} tabIndex={0}
              onScroll={({ currentTarget: log }) => {
                if (messages.length) setFollowingLatest(log.scrollHeight - log.clientHeight - log.scrollTop <= 2);
              }}>
              {!messages.length && <AssistantWelcome sharePage={sharePage} canAsk={!readonly && canContinue && !needsRefresh}
                disabled={composerDisabled || !!draft} onSelect={selectPrompt} />}
              {!!messages.length && <AssistantMessages key={conversation?.id} messages={messages}
                userLabel={reviewing ? conversation?.owner.username || 'Conversation owner' : 'You'}
                reviewing={reviewing} readonly={readonly} approvalBusy={approvalBusy} onDecide={decideApproval} />}
              {!readonly && canContinue && !needsRefresh && latestMessage?.status === 'done' &&
                <AssistantFollowUps message={latestMessage} userMessage={messages.at(-2)?.content} disabled={busy || !!draft}
                  onSelect={selectPrompt} />}
            </div>
            {!followingLatest && <Button className={styles.jumpToLatest} size="small" shape="round" icon={<ArrowDown size={13} />}
              onClick={() => { historyRef.current?.focus({ preventScroll: true }); setFollowingLatest(true); }}>Jump to latest</Button>}
          </div>
          <div className={styles.context}>
            <div className={styles.contextBar}>
              {reviewing ? <Tag>Read-only · {conversation?.owner.username}</Tag> :
                <Checkbox checked={sharePage} disabled={busy} onChange={(event) => setSharePage(event.target.checked)}>Share current page</Checkbox>}
              {!reviewing && sharePage && <Checkbox checked={includeContent} disabled={busy} onChange={(event) => setIncludeContent(event.target.checked)}>{registeredContext ? 'Include ticket data' : 'Include visible content'}</Checkbox>}
              {conversation && <Button size="small" type="text" icon={<RefreshCw size={14} />} aria-label="Refresh saved conversation" title="Refresh saved conversation" disabled={busy} onClick={() => void openConversation(conversation.id, false)} />}
            </div>
            {!reviewing && sharePage && context && (
              <details className={styles.contextDetails}>
                <summary title={`Preview shared context · ${context.title || context.path}`}><FileText size={13} /><span>{context.title || context.path}</span><ChevronDown size={13} /></summary>
                <Typography.Text type="secondary">{includeContent && registeredContext
                  ? 'Shares original alert identifiers and loaded ticket data across tabs with the configured AI model. Credential values are filtered. Attachments include metadata only; omissions are marked below.'
                  : 'Refreshes when you send. Inputs, hidden content and raw code are excluded; sensitive text is filtered.'}</Typography.Text>
                <pre className={styles.preview}>{context.path}{'\n'}{context.content || 'No visible page text.'}</pre>
                <Button size="small" onClick={() => setContext(capturePage())}>Refresh preview</Button>
              </details>
            )}
          </div>
          <footer className={styles.footer} style={{ borderColor: token.colorBorderSecondary }}>
            {conversation?.partial_history && <Alert type="info" showIcon message="Part of this history is restricted. Start a new chat to continue." />}
            {reviewing && <Alert type="info" showIcon message="Read-only history review. Only the owner can continue, rename, delete or approve calls in this conversation." />}
            {readonly && <Alert type="info" showIcon message="Chat is unavailable for read-only accounts." />}
            {conversation?.active && !conversation.partial_history && !loading && <Alert type="info" showIcon message="This conversation has an active execution. Refresh to check its result before continuing." />}
            {historyError && <Alert type="error" showIcon message={historyError} closable onClose={() => setHistoryError('')} />}
            {error && <Alert type="error" showIcon message={error} closable onClose={() => setError('')} />}
            {agentsError && <Typography.Text type="warning">{agentsError}</Typography.Text>}
            {loading && <Typography.Text type="secondary" style={{ fontSize: 12 }}>Model changes apply to your next message.</Typography.Text>}
            {modelsError && <Typography.Text type="warning">{modelsError}</Typography.Text>}
            {!readonly && !modelsLoading && !modelsError && models.length === 0 && <Typography.Text type="warning">No models are available to your account. Ask a model administrator to enable a model and grant access to your role.</Typography.Text>}
            {!modelsLoading && !modelsError && models.length > 0 && selectedModel && modelUnavailable && <Typography.Text type="warning">The selected model is disabled or unavailable. Choose another model before sending.</Typography.Text>}
            <AssistantComposer inputRef={inputRef} value={draft} onChange={setDraft} agents={agents}
              agentsLoading={agentsLoading} agentsError={agentsError} disabled={composerDisabled} loading={loading}
              sendDisabled={composerDisabled || !draft.trim() || modelsLoading || modelUnavailable}
              onSend={() => void send()} onStop={stop} modelControl={<div className={styles.modelControl}>
                <Select size="small" variant="borderless" aria-label={loading ? 'Model for next message' : 'Chat model'} placeholder="Choose a model" value={selectedModel || undefined}
                  style={{ flex: 1, minWidth: 0 }} loading={modelsLoading} disabled={readonly || historyBusy || reviewing}
                  onChange={(value) => chooseModel(value)} onDropdownVisibleChange={(visible) => { if (visible) void loadModels(); }}
                  options={[
                    ...models.map((model) => ({ value: model.id, label: `${model.name} · ${model.model}` })),
                    ...(selectedModel && !models.some((model) => model.id === selectedModel)
                      ? [{ value: selectedModel, label: 'Unavailable model (choose another)', disabled: true }] : []),
                  ]} />
                <Button type="text" size="small" icon={<RefreshCw size={14} />} aria-label="Refresh available models" title="Refresh models" disabled={readonly || historyBusy || modelsLoading} onClick={() => void loadModels()} />
              </div>} />
            <span className={styles.inputHint}>@mention up to 3 agents · Shift+Enter for a new line</span>
          </footer>
          </>}
        </section>
      )}
      <Button
        ref={triggerRef}
        className={styles.trigger}
        hidden={docked}
        type="primary"
        shape="round"
        aria-label={open ? 'Close AI chat' : 'Open AI chat'}
        aria-expanded={open}
        aria-controls="argus-ai-chat"
        title="Argus AI"
        icon={open ? <ChevronDown size={17} /> : <ScanEye size={18} />}
        onClick={() => open ? close() : setOpen(true)}
      >Argus AI</Button>
    </div>
  </XProvider>;
}

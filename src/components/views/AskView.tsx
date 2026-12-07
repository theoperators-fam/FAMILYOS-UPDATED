import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye } from 'lucide-react';
import { askDemoRecord, type AskAnswer } from '../../utils/logicEngine';
import { AnimatedWords } from '../AnimatedWords';
import { DocumentPreviewModal } from '../DocumentPreviewModal';
import type { FamilyWorkspace, RoleKey, VaultDocumentMeta } from '../../types/familyos';

interface AskViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onAskServer?: (query: string) => Promise<AskAnswer>;
  onSendMessage: (payload: {
    toName: string;
    toMemberId?: string;
    matterId: string;
    subject: string;
    body: string;
  }) => Promise<string> | string;
}

const DEMO_QUESTIONS = [
  'Who approved the previous property acquisition?',
  'What is outstanding for Halloran Holdings?',
  'Approve the Quay Street purchase',
];

const LIVE_QUESTIONS = [
  'Summarise active matters and open decisions.',
  'What obligations are pending or overdue?',
  'Approve the current pending decision',
];

export function AskView({
  workspace,
  currentUserRole,
  onAskServer,
  onSendMessage,
}: AskViewProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [answerKey, setAnswerKey] = useState(0);
  const [forwardTo, setForwardTo] = useState('');
  const [forwardNotice, setForwardNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewDocName, setPreviewDocName] = useState<string | null>(null);
  const [previewVaultDoc, setPreviewVaultDoc] = useState<VaultDocumentMeta | null>(null);

  const aiDisabled =
    !workspace.isDemo && (workspace.rules.aiEnabled === false || workspace.aiCircleEnabled === false);

  const runQuestion = async (text: string) => {
    setQuery(text);
    setError('');
    setForwardNotice(null);
    if (workspace.isDemo) {
      setAnswer(askDemoRecord(text, currentUserRole, workspace));
      setAnswerKey((k) => k + 1);
      return;
    }
    if (!onAskServer) return;
    setLoading(true);
    try {
      const res = await onAskServer(text);
      setAnswer(res);
      setAnswerKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query server AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleAsk = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    void runQuestion(query);
  };

  const handleForward = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer || !forwardTo.trim()) return;
    const matchedMember = (workspace.membersList || []).find(
      (m) => m.displayName.toLowerCase() === forwardTo.trim().toLowerCase()
    );
    const err = await onSendMessage({
      toName: forwardTo.trim(),
      toMemberId: matchedMember?.id,
      matterId: '',
      subject: 'Answer from the record',
      body: answer.text,
    });
    if (err) {
      setForwardNotice({ ok: false, text: err });
    } else {
      setForwardNotice({ ok: true, text: `Sent to ${forwardTo.trim()}` });
      setForwardTo('');
    }
  };

  const recipientNames = !workspace.isDemo && workspace.membersList
    ? workspace.membersList
        .filter((m) => m.id !== workspace.currentMember?.id && m.status === 'active')
        .map((m) => m.displayName)
    : (Object.keys(workspace.people) as RoleKey[])
        .filter((r) => r !== currentUserRole)
        .map((r) => workspace.people[r].name);

  const previewableSources = answer
    ? answer.sources.filter((s) => /\.(pdf|txt|csv|png|jpg|md)/i.test(s))
    : [];

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords
          text="Ask the record"
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
        />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          {workspace.isDemo
            ? 'Demo — simulated responses scoped to the sample role. Live Gemini answers run inside real workspaces.'
            : 'Server-side Gemini queries only read records visible to your circles and marked AI-readable. Every query is logged. AI assists; people decide.'}
        </p>
      </div>

      {aiDisabled && (
        <div className="glass-panel rounded-2xl p-4 text-xs" style={{ color: 'var(--accent)' }}>
          Ask AI is currently disabled ({workspace.rules.aiEnabled === false ? 'global workspace switch off' : 'disabled for your circle'} in Settings).
        </div>
      )}

      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <form onSubmit={handleAsk} className="flex flex-wrap gap-3">
          <input
            required
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask about a matter, obligation, document, or decision"
            aria-label="Question"
            className="glass-input flex-1 min-w-[220px] rounded-full px-4 py-2.5 text-sm"
          />
          <motion.button
            type="submit"
            disabled={loading}
            whileTap={{ scale: 0.96 }}
            className="glass-btn-primary px-6 py-2.5 rounded-full text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Reading...' : 'Ask'}
          </motion.button>
        </form>

        <div className="flex flex-wrap gap-2">
          {(workspace.isDemo ? DEMO_QUESTIONS : LIVE_QUESTIONS).map((q) => (
            <motion.button
              key={q}
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => runQuestion(q)}
              className="glass-btn px-3.5 py-1.5 rounded-full text-xs cursor-pointer"
            >
              {q}
            </motion.button>
          ))}
        </div>

        {error && (
          <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
            {error}
          </p>
        )}
      </section>

      <AnimatePresence mode="wait">
        {answer && (
          <motion.section
            key={answerKey}
            initial={{ opacity: 0, y: 12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="glass-panel rounded-3xl p-6 space-y-4"
          >
            {typeof answer.readCount === 'number' && (
              <p className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                Read: {answer.readCount} {answer.readCount === 1 ? 'item' : 'items'}
                {answer.policyNote ? ` · ${answer.policyNote}` : ''}
              </p>
            )}

            <AnimatedWords
              key={`ans-${answerKey}`}
              text={answer.text}
              as="p"
              className="text-base leading-relaxed"
              delay={0.18}
              stagger={0.075}
            />

            {answer.sources.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular" style={{ color: 'var(--accent)' }}>
                <span>Sources: {answer.sources.join(' · ')}</span>
                {previewableSources.map((src) => {
                  const cleanName = src.replace(/\s*\(v\d+\).*$/i, '').replace(/\s*\(p\.\s*\d+\)$/i, '').trim();
                  const vaultMatch = (workspace.documentsList || []).find((d) => d.name === cleanName);
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => {
                        setPreviewVaultDoc(vaultMatch || null);
                        setPreviewDocName(cleanName);
                      }}
                      className="glass-btn px-3 py-1 rounded-full text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      <span>Preview {cleanName}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={handleForward}
              className="pt-4 border-t flex flex-wrap gap-2.5 items-center"
              style={{ borderColor: 'var(--edge)' }}
            >
              <input
                list="ask-recipients"
                required
                value={forwardTo}
                onChange={(e) => setForwardTo(e.target.value)}
                placeholder="Forward this answer to (person's name)"
                aria-label="Send answer to"
                className="glass-input flex-1 min-w-[200px] rounded-full px-4 py-2 text-xs"
              />
              <datalist id="ask-recipients">
                {recipientNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <button type="submit" className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer">
                Send via Inbox
              </button>
            </form>

            {forwardNotice && (
              <p
                className="text-xs"
                style={{ color: forwardNotice.ok ? 'var(--ok)' : 'var(--bad)' }}
              >
                {forwardNotice.text}
              </p>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {previewDocName && (
          <DocumentPreviewModal
            docName={previewDocName}
            docList={previewableSources.map((s) => s.replace(/\s*\(.*$/i, '').trim())}
            vaultDoc={previewVaultDoc}
            workspace={workspace}
            onSelectDoc={(name) => {
              setPreviewDocName(name);
              setPreviewVaultDoc((workspace.documentsList || []).find((d) => d.name === name) || null);
            }}
            onClose={() => {
              setPreviewDocName(null);
              setPreviewVaultDoc(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

import { useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Check, Copy, Eye, FileText, KeyRound, Lock, Upload } from 'lucide-react';
import { AnimatedWords } from '../AnimatedWords';
import { DocumentPreviewModal } from '../DocumentPreviewModal';
import { readFileAsBase64AndText, sealFileBytes } from '../../utils/crypto';
import type { FamilyWorkspace, VaultDocumentMeta } from '../../types/familyos';

interface DocumentsViewProps {
  workspace: FamilyWorkspace;
  onUploadDocument: (payload: {
    name: string;
    mimeType: string;
    contentBase64: string;
    matterId?: string | null;
    classification: string;
    sealed: boolean;
    sealedIv?: string | null;
    aiReadable: boolean;
    expiresAt?: string | null;
    extractedText?: string;
    pageCount?: number;
  }) => Promise<void>;
  onUpdateDocumentPolicy: (
    docId: string,
    patch: { aiReadable?: boolean; classification?: string; expiresAt?: string | null }
  ) => Promise<void>;
}

export function DocumentsView({
  workspace,
  onUploadDocument,
  onUpdateDocumentPolicy,
}: DocumentsViewProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [matterId, setMatterId] = useState('');
  const [classification, setClassification] = useState<string>(
    workspace.rules.defaultClassification
  );
  const [sealed, setSealed] = useState(false);
  const [aiReadable, setAiReadable] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [oneTimeRecoveryKey, setOneTimeRecoveryKey] = useState<{
    docName: string;
    key: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<VaultDocumentMeta | null>(null);

  const docs = workspace.documentsList || [];
  const canUpload =
    !workspace.isDemo &&
    (workspace.isPrincipal ||
      workspace.scopes?.Documents === 'edit' ||
      workspace.scopes?.Documents === 'approve');

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setSelectedFile(e.target.files?.[0] || null);
    setError('');
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Select a PDF, image, or spreadsheet to upload.');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const parsed = await readFileAsBase64AndText(selectedFile);
      if (sealed) {
        const sealedBundle = await sealFileBytes(parsed.bytes);
        await onUploadDocument({
          name: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          contentBase64: sealedBundle.ciphertextBase64,
          matterId: matterId || null,
          classification,
          sealed: true,
          sealedIv: sealedBundle.ivBase64,
          aiReadable: false,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          extractedText: '',
          pageCount: parsed.pageCount,
        });
        setOneTimeRecoveryKey({
          docName: selectedFile.name,
          key: sealedBundle.recoveryKeyDisplay,
        });
      } else {
        await onUploadDocument({
          name: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          contentBase64: parsed.base64,
          matterId: matterId || null,
          classification,
          sealed: false,
          sealedIv: null,
          aiReadable,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          extractedText: parsed.extractedText,
          pageCount: parsed.pageCount,
        });
      }
      setSelectedFile(null);
      setExpiresAt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const copyRecovery = async () => {
    if (!oneTimeRecoveryKey) return;
    await navigator.clipboard.writeText(oneTimeRecoveryKey.key).catch(() => {});
    setCopiedKey(true);
    window.setTimeout(() => setCopiedKey(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords
          text="Document Vault"
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
        />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Per-document classification, expiry, version history, and client-side Web Crypto AES-GCM sealing.
        </p>
      </div>

      {oneTimeRecoveryKey && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel rounded-3xl p-6 space-y-3 border"
          style={{ borderColor: 'var(--accent)' }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
            <div className="space-y-1 flex-1 min-w-0">
              <h2 className="font-serif-display text-xl">
                One-time recovery key for {oneTimeRecoveryKey.docName}
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--bad)' }}>
                Save this recovery key now. It was generated inside your browser and is never stored on the server. Losing this key permanently loses the document.
              </p>
              <div className="glass-surface rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 mt-2">
                <code className="text-xs font-mono-tabular break-all" style={{ color: 'var(--ink)' }}>
                  {oneTimeRecoveryKey.key}
                </code>
                <button
                  type="button"
                  onClick={copyRecovery}
                  className="glass-btn px-3 py-1 rounded-full text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOneTimeRecoveryKey(null)}
              className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer"
            >
              I saved it
            </button>
          </div>
        </motion.div>
      )}

      {canUpload && (
        <form onSubmit={handleUpload} className="glass-panel rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-2xl">Upload &amp; classify file</h2>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
              Max 8 MB · Uploading an existing filename creates v+1
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="vault-file" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                PDF, image, CSV, or spreadsheet
              </label>
              <input
                id="vault-file"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.tsv,.txt,.md,.json,.xlsx,.xls"
                onChange={handleFileChange}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="vault-matter" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                Linked matter (optional)
              </label>
              <select
                id="vault-matter"
                value={matterId}
                onChange={(e) => setMatterId(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="">General vault</option>
                {workspace.matters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code || m.id} · {m.title.slice(0, 28)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="vault-cls" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                Classification
              </label>
              <select
                id="vault-cls"
                value={classification}
                onChange={(e) => setClassification(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="Ordinary">Ordinary</option>
                <option value="Confidential">Confidential</option>
                <option value="Highly sensitive">Highly sensitive (Principal only)</option>
              </select>
            </div>

            <div>
              <label htmlFor="vault-exp" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                Expiry date (optional)
              </label>
              <input
                id="vault-exp"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-5 pt-4">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sealed}
                  onChange={(e) => {
                    setSealed(e.target.checked);
                    if (e.target.checked) setAiReadable(false);
                  }}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                <span className="inline-flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  Seal in browser (AES-GCM)
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={sealed}
                  checked={sealed ? false : aiReadable}
                  onChange={(e) => setAiReadable(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                <span>Allow Ask AI to read</span>
              </label>
            </div>

            <div className="flex items-end justify-end">
              <button
                type="submit"
                disabled={uploading || !selectedFile}
                className="glass-btn-primary px-5 py-2 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Uploading...' : sealed ? 'Seal & upload' : 'Upload to vault'}</span>
              </button>
            </div>
          </div>

          {error && (
            <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
              {error}
            </p>
          )}
        </form>
      )}

      <section className="glass-panel rounded-3xl px-6 py-2">
        {docs.length === 0 ? (
          <p className="py-8 text-sm text-center" style={{ color: 'var(--mute)' }}>
            No documents visible to your active circles.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {docs.map((doc) => {
              const linkedMatter = doc.matterId
                ? workspace.matters.find((m) => m.id === doc.matterId)
                : null;
              const isExpired = !!doc.expiresAt && new Date(doc.expiresAt) <= new Date();

              return (
                <div
                  key={doc.id}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        className="text-sm font-mono-tabular font-medium hover:underline cursor-pointer text-left"
                      >
                        {doc.name}
                      </button>
                      <span className="text-xs font-mono-tabular" style={{ color: 'var(--accent)' }}>
                        v{doc.version}
                      </span>
                      {doc.sealed && (
                        <span className="text-xs inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                          <KeyRound className="w-3 h-3" /> Sealed
                        </span>
                      )}
                      {isExpired && (
                        <span className="text-xs" style={{ color: 'var(--bad)' }}>
                          Expired
                        </span>
                      )}
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                      {doc.classification} · {(doc.sizeBytes / 1024).toFixed(1)} KB · {doc.pageCount}{' '}
                      {doc.pageCount === 1 ? 'page' : 'pages'}
                      {linkedMatter ? ` · ${linkedMatter.code || linkedMatter.id}` : ' · General vault'}
                      {doc.expiresAt ? ` · Expires ${new Date(doc.expiresAt).toLocaleDateString()}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {!doc.sealed && canUpload && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDocumentPolicy(doc.id, { aiReadable: !doc.aiReadable })
                        }
                        className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer"
                      >
                        AI: {doc.aiReadable ? 'On' : 'Off'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      className="glass-btn-primary px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{doc.sealed ? 'Unseal & preview' : 'Preview'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <AnimatePresence>
        {previewDoc && (
          <DocumentPreviewModal
            docName={previewDoc.name}
            docList={docs.map((d) => d.name)}
            vaultDoc={previewDoc}
            workspace={workspace}
            onSelectDoc={(name) => {
              const found = docs.find((d) => d.name === name);
              if (found) setPreviewDoc(found);
            }}
            onClose={() => setPreviewDoc(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

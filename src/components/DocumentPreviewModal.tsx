import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Download, FileText, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { AnimatedWords } from './AnimatedWords';
import { getDocumentContent } from '../utils/apiClient';
import { base64ToBytes, unsealFileBytes } from '../utils/crypto';
import type { FamilyWorkspace, MatterItem, VaultDocumentMeta } from '../types/familyos';

interface DocumentPreviewModalProps {
  docName: string;
  docList: string[];
  vaultDoc?: VaultDocumentMeta | null;
  workspace: FamilyWorkspace;
  matter?: MatterItem | null;
  onSelectDoc: (docName: string) => void;
  onClose: () => void;
}

interface DemoPreviewContent {
  title: string;
  docType: string;
  author: string;
  dateLabel: string;
  matterRef: string;
  summary: string;
  sections: { heading: string; body: string }[];
  verificationNote: string;
}

function buildDemoContent(
  docName: string,
  workspace: FamilyWorkspace,
  matter?: MatterItem | null
): DemoPreviewContent {
  const lower = docName.toLowerCase();

  if (lower === 'sale_agreement_draft.pdf') {
    return {
      title: 'Commercial Purchase Agreement (Draft v3)',
      docType: 'Demo — simulated · Legal Transaction Draft',
      author: 'Prepared by Reyes & Cole LLP (External Counsel)',
      dateLabel: 'Updated 18 Nov · Target close 19 Dec',
      matterRef: 'M-0142 · 18 Quay Street',
      summary:
        'Demo — simulated: Draft sale and purchase agreement between Quay Holdings SPV and Halloran Property Ltd.',
      sections: [
        {
          heading: '1. Consideration & Escrow',
          body: 'Total purchase consideration of $2,000,000 USD, payable 10% on formal exchange of contracts and 90% upon completion.',
        },
        {
          heading: '2. Execution Authority',
          body: `Requires formal approval from ${workspace.people.p.name}.`,
        },
      ],
      verificationNote: 'Demo — simulated document preview in the Halloran sandbox.',
    };
  }

  if (lower === 'title_review.pdf') {
    return {
      title: 'Title & Encumbrance Legal Opinion',
      docType: 'Demo — simulated · Task Evidence',
      author: `${workspace.people.a.name} (${workspace.people.a.roleLabel})`,
      dateLabel: 'Sample evidence record',
      matterRef: 'M-0142 · 18 Quay Street',
      summary:
        'Demo — simulated: Sample legal title opinion confirming clean freehold title and valid commercial planning permissions.',
      sections: [
        {
          heading: '1. Root of Title',
          body: 'Unbroken 35-year freehold chain.',
        },
      ],
      verificationNote: 'Demo — simulated evidence preview.',
    };
  }

  if (lower === 'purchase_agreement_2023.pdf') {
    return {
      title: 'Harbour Warehouse Executed Acquisition Deed',
      docType: 'Demo — simulated · Archived Matter Record',
      author: 'Daniel Reyes · Authorised by Edmund Halloran',
      dateLabel: 'Closed 14 Mar 2023',
      matterRef: 'M-0098 · D-009',
      summary: 'Demo — simulated historical precedent record.',
      sections: [
        {
          heading: '1. Governance Trail',
          body: 'Prepared by Sofia Marchetti, reviewed by counsel, approved by Edmund Halloran under D-009.',
        },
      ],
      verificationNote: 'Demo — simulated precedent.',
    };
  }

  return {
    title: matter ? `${matter.id} Sample Document — ${docName}` : docName,
    docType: 'Demo — simulated preview',
    author: workspace.people.m.name,
    dateLabel: 'Sample preview',
    matterRef: matter ? matter.id : workspace.name,
    summary: 'Demo — simulated extract in Halloran demo mode. Upload real files inside a live workspace Document Vault.',
    sections: [],
    verificationNote: 'Demo — simulated · Read-only sample.',
  };
}

export function DocumentPreviewModal({
  docName,
  docList,
  vaultDoc,
  workspace,
  matter,
  onSelectDoc,
  onClose,
}: DocumentPreviewModalProps) {
  const [loadingReal, setLoadingReal] = useState(false);
  const [realError, setRealError] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [decodedText, setDecodedText] = useState('');
  const [sealedRecord, setSealedRecord] = useState<{
    contentBase64: string;
    sealedIv: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [recoveryKey, setRecoveryKey] = useState('');

  const demoContent = buildDemoContent(docName, workspace, matter);
  const currentIndex = docList.indexOf(docName);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < docList.length - 1;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onSelectDoc(docList[currentIndex - 1]);
      if (e.key === 'ArrowRight' && hasNext) onSelectDoc(docList[currentIndex + 1]);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentIndex, docList, hasNext, hasPrev, onClose, onSelectDoc]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setBlobUrl(null);
    setRawBytes(null);
    setDecodedText('');
    setSealedRecord(null);
    setRealError('');
    setRecoveryKey('');

    if (!workspace.isDemo && vaultDoc) {
      setLoadingReal(true);
      getDocumentContent(workspace.id, vaultDoc.id)
        .then((res) => {
          if (!active) return;
          const doc = res.document;
          if (doc.sealed && doc.sealedIv) {
            setSealedRecord({
              contentBase64: doc.contentBase64,
              sealedIv: doc.sealedIv,
              mimeType: doc.mimeType,
              name: doc.name,
            });
            return;
          }
          const bytes = base64ToBytes(doc.contentBase64);
          setRawBytes(bytes);
          const safeBuf = new Uint8Array(bytes).buffer;
          const blob = new Blob([safeBuf], { type: doc.mimeType || 'application/octet-stream' });
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);

          if (
            doc.mimeType.startsWith('text/') ||
            doc.name.endsWith('.csv') ||
            doc.name.endsWith('.txt') ||
            doc.name.endsWith('.md') ||
            doc.name.endsWith('.json')
          ) {
            setDecodedText(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
          } else if (doc.extractedText) {
            setDecodedText(doc.extractedText);
          }
        })
        .catch((err) => {
          if (!active) return;
          setRealError(err instanceof Error ? err.message : 'Unable to load document bytes.');
        })
        .finally(() => {
          if (active) setLoadingReal(false);
        });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [vaultDoc, workspace.id, workspace.isDemo]);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  const handleUnseal = async () => {
    if (!sealedRecord || !recoveryKey.trim()) return;
    setRealError('');
    try {
      const plainBytes = await unsealFileBytes(
        sealedRecord.contentBase64,
        sealedRecord.sealedIv,
        recoveryKey.trim()
      );
      setRawBytes(plainBytes);
      const safeBuf = new Uint8Array(plainBytes).buffer;
      const blob = new Blob([safeBuf], {
        type: sealedRecord.mimeType || 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      setBlobUrl(url);
      if (
        sealedRecord.mimeType.startsWith('text/') ||
        sealedRecord.name.endsWith('.csv') ||
        sealedRecord.name.endsWith('.txt')
      ) {
        setDecodedText(new TextDecoder('utf-8', { fatal: false }).decode(plainBytes));
      }
      setSealedRecord(null);
    } catch {
      setRealError('Decryption failed. Verify your Web Crypto recovery key.');
    }
  };

  const handleDownloadReal = () => {
    if (!rawBytes || !vaultDoc) return;
    const safeBuf = new Uint8Array(rawBytes).buffer;
    const blob = new Blob([safeBuf], { type: vaultDoc.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = vaultDoc.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderRealViewer = () => {
    if (loadingReal) {
      return <p className="text-sm py-8 text-center" style={{ color: 'var(--mute)' }}>Loading encrypted storage payload...</p>;
    }
    if (sealedRecord) {
      return (
        <div className="space-y-4 py-4">
          <div className="flex items-start gap-2.5 text-sm">
            <KeyRound className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <div>
              <p className="font-medium">This document is client-sealed (AES-GCM)</p>
              <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                The server stores only ciphertext and cannot decrypt it. Paste your base64url recovery key below to decrypt locally in your browser.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={recoveryKey}
              onChange={(e) => setRecoveryKey(e.target.value)}
              placeholder="Paste recovery key..."
              className="glass-input flex-1 min-w-[200px] rounded-xl px-3.5 py-2 text-xs font-mono-tabular"
            />
            <button
              type="button"
              onClick={handleUnseal}
              className="glass-btn-primary px-4 py-2 rounded-full text-xs cursor-pointer"
            >
              Decrypt in browser
            </button>
          </div>
          {realError && (
            <p className="text-xs" style={{ color: 'var(--bad)' }}>
              {realError}
            </p>
          )}
        </div>
      );
    }
    if (realError) {
      return <p className="text-sm py-6" style={{ color: 'var(--bad)' }}>{realError}</p>;
    }
    if (!blobUrl || !vaultDoc) {
      return <p className="text-sm py-6" style={{ color: 'var(--mute)' }}>File preview unavailable.</p>;
    }

    if (vaultDoc.mimeType.includes('pdf') || vaultDoc.name.toLowerCase().endsWith('.pdf')) {
      return (
        <iframe
          title={vaultDoc.name}
          src={blobUrl}
          className="w-full h-[55vh] rounded-xl border bg-white"
          style={{ borderColor: 'var(--edge)' }}
        />
      );
    }

    if (vaultDoc.mimeType.startsWith('image/')) {
      return (
        <img
          src={blobUrl}
          alt={vaultDoc.name}
          className="max-h-[55vh] mx-auto rounded-xl object-contain"
        />
      );
    }

    if (decodedText) {
      return (
        <pre className="text-xs font-mono-tabular whitespace-pre-wrap break-words max-h-[50vh] overflow-y-auto p-3 rounded-xl glass-panel">
          {decodedText}
        </pre>
      );
    }

    return (
      <div className="py-8 text-center space-y-2">
        <p className="text-sm">
          Binary spreadsheet or archive ({vaultDoc.mimeType || 'file'} · {(vaultDoc.sizeBytes / 1024).toFixed(1)} KB).
        </p>
        <p className="text-xs" style={{ color: 'var(--mute)' }}>
          Use Download original file below to open in your desktop spreadsheet editor.
        </p>
      </div>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45 }}
      onClick={onClose}
      className="fixed inset-0 z-50 glass-veil flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${docName}`}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 14 }}
        transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="glass-panel rounded-3xl w-full max-w-3xl p-6 sm:p-8 my-auto relative"
      >
        <div className="flex items-start justify-between gap-4 pb-5 border-b" style={{ borderColor: 'var(--edge)' }}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
              <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="font-mono-tabular" style={{ color: 'var(--ink)' }}>
                {vaultDoc ? `${vaultDoc.name} (v${vaultDoc.version})` : docName}
              </span>
              <span aria-hidden="true">·</span>
              <span style={{ color: 'var(--accent)' }}>
                {vaultDoc ? vaultDoc.classification : workspace.rules.defaultClassification}
              </span>
              {vaultDoc?.sealed && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                    <Lock className="w-3 h-3" /> Sealed AES-GCM
                  </span>
                </>
              )}
            </div>
            <AnimatedWords
              key={docName}
              text={vaultDoc ? vaultDoc.name : demoContent.title}
              as="h2"
              className="font-serif-display text-2xl sm:text-3xl"
              stagger={0.11}
            />
            {vaultDoc && (
              <p className="text-xs font-mono-tabular mt-1" style={{ color: 'var(--mute)' }}>
                {vaultDoc.storagePath} · {(vaultDoc.sizeBytes / 1024).toFixed(1)} KB · {vaultDoc.pageCount}{' '}
                {vaultDoc.pageCount === 1 ? 'page' : 'pages'}
                {vaultDoc.expiresAt ? ` · Expires ${new Date(vaultDoc.expiresAt).toLocaleDateString()}` : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="glass-btn p-2 rounded-full shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="glass-surface rounded-2xl p-4 sm:p-5 my-4">
          {!workspace.isDemo && vaultDoc ? (
            renderRealViewer()
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--accent)' }}>
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{demoContent.docType}</span>
              </div>
              <p className="text-sm leading-relaxed">{demoContent.summary}</p>
              {demoContent.sections.map((sec) => (
                <div key={sec.heading} className="pt-2 border-t" style={{ borderColor: 'var(--edge)' }}>
                  <h3 className="font-serif-display text-lg mb-1" style={{ color: 'var(--accent)' }}>
                    {sec.heading}
                  </h3>
                  <p className="text-sm" style={{ color: 'var(--mute)' }}>
                    {sec.body}
                  </p>
                </div>
              ))}
              <p className="text-xs pt-2 border-t" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
                {demoContent.verificationNote}
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t" style={{ borderColor: 'var(--edge)' }}>
          <div className="flex items-center gap-2">
            {docList.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => hasPrev && onSelectDoc(docList[currentIndex - 1])}
                  className="glass-btn px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="text-xs font-mono-tabular px-1" style={{ color: 'var(--mute)' }}>
                  {currentIndex + 1} / {docList.length}
                </span>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => hasNext && onSelectDoc(docList[currentIndex + 1])}
                  className="glass-btn px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {!workspace.isDemo && rawBytes && vaultDoc && (
              <button
                type="button"
                onClick={handleDownloadReal}
                className="glass-btn px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download original file</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

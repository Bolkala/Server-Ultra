import { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2, X } from 'lucide-react';
import {
  displayFileName,
  formatDateTime,
  formatFileSize,
  isAudioFile,
  isImageFile,
  isPdfFile,
  isSafeHttpUrl,
  isTextFile,
  isVideoFile,
} from '../lib/format';

export interface PreviewableFile {
  title: string;
  description?: string;
  file_url: string;
  file_name: string;
  file_size?: number | null;
  mime_type?: string | null;
  created_by?: string;
  created_at?: string;
}

interface FilePreviewModalProps {
  file: PreviewableFile | null;
  onClose: () => void;
}

export function FilePreviewModal({ file, onClose }: FilePreviewModalProps) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [file, onClose]);

  useEffect(() => {
    setTextContent(null);
    setTextError(null);
    if (!file) return;
    const safeUrl = isSafeHttpUrl(file.file_url);
    const shouldLoadText =
      safeUrl &&
      isTextFile(file.file_name, file.file_url, file.mime_type || '') &&
      !isImageFile(file.file_name, file.file_url, file.mime_type || '');
    if (!shouldLoadText) return;

    let cancelled = false;
    setTextLoading(true);
    fetch(file.file_url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((txt) => {
        if (!cancelled) setTextContent(txt.slice(0, 120000));
      })
      .catch(() => {
        if (!cancelled) setTextError('Could not load inline text preview.');
      })
      .finally(() => {
        if (!cancelled) setTextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) return null;

  const safeUrl = isSafeHttpUrl(file.file_url);
  const mime = file.mime_type || '';
  const isImg = isImageFile(file.file_name, file.file_url, mime);
  const isPdf = isPdfFile(file.file_name, file.file_url, mime);
  const isVid = isVideoFile(file.file_name, file.file_url, mime);
  const isAud = isAudioFile(file.file_name, file.file_url, mime);
  const isTxt = isTextFile(file.file_name, file.file_url, mime) && !isImg;

  return (
    <div
      className="fixed inset-0 z-[65] flex flex-col bg-[#0B0F19]/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={file.title}
    >
      {/* Top Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#1F2937] bg-[#111827] px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-[#F9FAFB] sm:text-base">
            {file.title || displayFileName(file.file_name)}
          </h2>
          <p className="truncate text-xs text-[#9CA3AF] tabular-nums">
            {displayFileName(file.file_name)}
            {file.file_size ? ` · ${formatFileSize(file.file_size)}` : ''}
            {file.created_by ? ` · ${file.created_by}` : ''}
            {file.created_at ? ` · ${formatDateTime(file.created_at)}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {safeUrl && (
            <>
              <a
                href={file.file_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Open</span>
              </a>
              <a
                href={file.file_url}
                download={displayFileName(file.file_name)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#10B981] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#059669]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </a>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Preview Stage */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto p-4 sm:p-6">
        {!safeUrl ? (
          <div className="text-center text-sm text-[#9CA3AF]">
            Preview URL is unavailable.
          </div>
        ) : isImg ? (
          <img
            src={file.file_url}
            alt={file.title}
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full rounded-lg border border-[#1F2937] object-contain shadow-2xl"
          />
        ) : isPdf ? (
          <iframe
            src={file.file_url}
            title={file.title}
            className="h-full w-full max-w-5xl rounded-lg border border-[#1F2937] bg-white"
          />
        ) : isVid ? (
          <video
            src={file.file_url}
            controls
            playsInline
            className="max-h-full max-w-5xl rounded-lg border border-[#1F2937] bg-black shadow-2xl"
          />
        ) : isAud ? (
          <div className="w-full max-w-md rounded-xl border border-[#1F2937] bg-[#111827] p-8 text-center">
            <FileText className="mx-auto mb-4 h-10 w-10 text-[#10B981]" aria-hidden="true" />
            <p className="mb-4 truncate text-sm font-semibold text-[#F9FAFB]">
              {file.title}
            </p>
            <audio src={file.file_url} controls className="w-full" />
          </div>
        ) : isTxt ? (
          <div className="h-full w-full max-w-5xl overflow-auto rounded-xl border border-[#1F2937] bg-[#111827] p-5">
            {textLoading ? (
              <div className="flex items-center gap-2 text-sm text-[#9CA3AF]">
                <Loader2 className="h-4 w-4 animate-spin text-[#10B981]" aria-hidden="true" />
                <span>Loading preview...</span>
              </div>
            ) : textError ? (
              <p className="text-sm text-[#FCA5A5]">{textError}</p>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#E5E7EB]">
                {textContent ?? ''}
              </pre>
            )}
          </div>
        ) : (
          <div className="max-w-md rounded-xl border border-[#1F2937] bg-[#111827] p-8 text-center">
            <FileText className="mx-auto mb-3 h-10 w-10 text-[#10B981]" aria-hidden="true" />
            <p className="text-base font-semibold text-[#F9FAFB]">{file.title}</p>
            <p className="mt-1 text-xs text-[#9CA3AF]">
              No inline preview available for this file type. Use the Download button above to save it.
            </p>
          </div>
        )}
      </div>

      {file.description && (
        <div className="shrink-0 border-t border-[#1F2937] bg-[#111827] px-6 py-3 text-xs text-[#9CA3AF]">
          {file.description}
        </div>
      )}
    </div>
  );
}

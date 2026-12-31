import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Download,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  displayFileName,
  formatDateTime,
  formatFileSize,
  isImageFile,
  isPdfFile,
  isSafeHttpUrl,
} from '../lib/format';
import { MAX_UPLOAD_BYTES, type AppItem } from '../types';

function FilePreview({ item }: { item: AppItem }) {
  const [imgError, setImgError] = useState(false);
  const safeUrl = isSafeHttpUrl(item.file_url);
  const isImg = isImageFile(item.file_name, item.file_url);
  const isPdf = isPdfFile(item.file_name, item.file_url);

  if (safeUrl && isImg && !imgError) {
    return (
      <div className="overflow-hidden rounded-lg border border-[#1F2937] bg-[#0B0F19]">
        <img
          src={item.file_url}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-48 w-full object-cover"
        />
      </div>
    );
  }

  if (safeUrl && isPdf) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] px-4 text-center">
        <div className="flex flex-col items-center gap-2">
          <FileText className="h-8 w-8 text-[#10B981]" aria-hidden="true" />
          <span className="max-w-full truncate text-xs font-medium text-[#F9FAFB]">
            {displayFileName(item.file_name)}
          </span>
          <a
            href={item.file_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-[#10B981] hover:underline"
          >
            Preview PDF
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-48 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] px-4 text-center">
      <div className="flex flex-col items-center gap-2 text-[#9CA3AF]">
        {isImg ? (
          <ImageIcon className="h-8 w-8" aria-hidden="true" />
        ) : (
          <FileText className="h-8 w-8" aria-hidden="true" />
        )}
        <span className="max-w-full truncate text-xs text-[#9CA3AF]">
          {displayFileName(item.file_name) || 'Attached File'}
        </span>
      </div>
    </div>
  );
}

export function FilesPage() {
  const [items, setItems] = useState<AppItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadItems = async () => {
    setError(null);
    try {
      const res = await api.getItems();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load uploaded files.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadItems();
  }, []);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError(
        `File exceeds the 10 MB limit (selected ${formatFileSize(file.size)}).`
      );
      setSelectedFile(null);
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setUploadError('Please enter a Title for the file.');
      return;
    }
    if (!selectedFile) {
      setUploadError('Please select a file to upload (max 10 MB).');
      return;
    }

    setUploading(true);
    try {
      const res = await api.uploadItem({
        title: cleanTitle,
        description: description.trim(),
        file: selectedFile,
      });
      setItems((prev) => [res.item, ...prev]);
      setTitle('');
      setDescription('');
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setDeletingId(id);
    try {
      await api.deleteItem(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete file.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB] sm:text-2xl">
          Shared Files
        </h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">
          Upload images or documents up to 10 MB to share with your workspace.
        </p>
      </div>

      {/* Upload Form Card */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#F9FAFB]">Upload a File</h2>
        {uploadError && (
          <div
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-3 text-sm text-[#FCA5A5]"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
        )}

        <form onSubmit={handleUpload} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="file-title"
                className="mb-1.5 block text-sm font-medium text-[#F9FAFB]"
              >
                Title
              </label>
              <input
                id="file-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Quarterly report, floor plan, screenshot..."
                className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3.5 py-2.5 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="file-picker"
                className="mb-1.5 block text-sm font-medium text-[#F9FAFB]"
              >
                File (Max 10 MB)
              </label>
              <input
                ref={fileInputRef}
                id="file-picker"
                type="file"
                onChange={handleFileChange}
                className="w-full cursor-pointer rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#9CA3AF] file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-[#1F2937] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[#F9FAFB] hover:file:bg-[#374151] focus:border-[#10B981] focus:outline-none"
              />
              {selectedFile && (
                <p className="mt-1.5 truncate text-xs text-[#9CA3AF] tabular-nums">
                  Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="file-description"
              className="mb-1.5 block text-sm font-medium text-[#F9FAFB]"
            >
              Description
            </label>
            <textarea
              id="file-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add optional notes or context about this file"
              className="w-full resize-y rounded-lg border border-[#374151] bg-[#0B0F19] px-3.5 py-2.5 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none focus:ring-1 focus:ring-[#10B981]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#10B981] px-5 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#059669] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Live File Feed */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#F9FAFB]">Live File Feed</h2>
          <span className="text-xs text-[#9CA3AF] tabular-nums">
            {loading ? 'Loading...' : `${items.length} ${items.length === 1 ? 'file' : 'files'}`}
          </span>
        </div>

        {error && (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-4 py-3 text-sm text-[#FCA5A5]"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="space-y-3 rounded-xl border border-[#1F2937] bg-[#111827] p-4"
              >
                <div className="h-48 animate-pulse rounded-lg bg-[#1F2937]" />
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#1F2937]" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-[#1F2937]" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-[#1F2937] bg-[#111827] px-6 py-16 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#1F2937] bg-[#0B0F19] text-[#9CA3AF]">
              <FolderOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-semibold text-[#F9FAFB]">No files uploaded yet</h3>
            <p className="mt-1 max-w-sm text-sm text-[#9CA3AF]">
              Upload your first file above to see it in the shared workspace feed.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const safeUrl = isSafeHttpUrl(item.file_url);
              const isBusy = deletingId === item.id;
              const isConfirming = confirmDeleteId === item.id;

              return (
                <article
                  key={item.id}
                  className="flex flex-col gap-3 rounded-xl border border-[#1F2937] bg-[#111827] p-4"
                >
                  <FilePreview item={item} />

                  <div className="flex-1 space-y-1.5">
                    <h3 className="truncate text-sm font-semibold text-[#F9FAFB]">
                      {item.title}
                    </h3>
                    {item.description && (
                      <p className="line-clamp-2 text-xs text-[#9CA3AF]">{item.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 text-xs text-[#9CA3AF]">
                      <span className="truncate">{item.created_by || 'Unknown'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDateTime(item.created_at)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#1F2937] pt-3">
                    {safeUrl ? (
                      <a
                        href={item.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={displayFileName(item.file_name)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3 py-1.5 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    ) : (
                      <span className="text-xs text-[#9CA3AF]">Unavailable</span>
                    )}

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(item.id)}
                          className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-lg bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-50"
                        >
                          {isBusy ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-2.5 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F9FAFB]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3 py-1.5 text-xs font-medium text-[#FCA5A5] transition-colors hover:bg-[#7F1D1D]/70 hover:text-white disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

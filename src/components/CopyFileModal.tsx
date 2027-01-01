import { useState } from 'react';
import { Copy, Folder, Loader2, X } from 'lucide-react';
import { canUserEditFolder } from '../lib/format';
import type { AppFolder, AppItem, AppUser } from '../types';

interface CopyFileModalProps {
  item: AppItem | null;
  currentUser: AppUser;
  folders: AppFolder[];
  onClose: () => void;
  onConfirmCopy: (item: AppItem, targetFolderId: string) => Promise<void>;
}

export function CopyFileModal({
  item,
  currentUser,
  folders,
  onClose,
  onConfirmCopy,
}: CopyFileModalProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  if (!item) return null;

  const editableFolders = folders.filter((f) => canUserEditFolder(currentUser, f, folders));

  const handleCopy = async () => {
    if (!selectedFolderId) return;
    setCopying(true);
    try {
      await onConfirmCopy(item, selectedFolderId);
      setSelectedFolderId(null);
      onClose();
    } finally {
      setCopying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[66] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Copy file to folder"
    >
      <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#334155] bg-[#111827] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#F9FAFB]">Copy File</h2>
            <p className="truncate text-xs text-[#9CA3AF]">{item.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close copy dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#0B0F19] p-4">
          {editableFolders.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#9CA3AF]">
              You do not have edit access to any folders yet.
            </p>
          ) : (
            <div className="space-y-1">
              {editableFolders.map((folder) => {
                const selected = selectedFolderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => setSelectedFolderId(folder.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-[#10B981]/15 ring-1 ring-[#10B981]'
                        : 'hover:bg-[#111827]'
                    }`}
                  >
                    <Folder className="h-4 w-4 shrink-0 text-[#10B981]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#F9FAFB]">{folder.name}</p>
                      <p className="text-xs text-[#9CA3AF]">
                        {folder.folder_type === 'project'
                          ? 'Project Folder'
                          : folder.folder_type === 'user_root'
                            ? `${folder.owner_name}'s Root`
                            : 'Subfolder'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#334155] bg-[#111827] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#374151] bg-[#1F2937] px-4 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedFolderId || copying}
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
            <span>Copy Here</span>
          </button>
        </div>
      </div>
    </div>
  );
}

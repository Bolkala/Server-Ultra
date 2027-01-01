import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  Briefcase,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileAudio,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  MoreVertical,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  canUserEditFolder,
  displayFileName,
  formatDateTime,
  formatFileSize,
  isAudioFile,
  isImageFile,
  isPdfFile,
  isSafeHttpUrl,
  isVideoFile,
} from '../lib/format';
import {
  MAX_UPLOAD_BYTES,
  type AppFolder,
  type AppItem,
  type AppUser,
  type PermissionRequest,
  type ToastItem,
} from '../types';
import { CopyFileModal } from './CopyFileModal';
import type { PreviewableFile } from './FilePreviewModal';
import type { SharePayload } from './ShareForwardModal';
import { UserAvatar } from './UserAvatar';

interface FilesPageProps {
  currentUser: AppUser;
  users: AppUser[];
  folders: AppFolder[];
  items: AppItem[];
  permissionRequests: PermissionRequest[];
  initialFolderId?: string | null;
  onClearInitialFolder?: () => void;
  onRefreshData: () => Promise<void>;
  onPreviewFile: (file: PreviewableFile) => void;
  onOpenShare: (payload: SharePayload) => void;
  onToast: (toast: Omit<ToastItem, 'id'>) => void;
}

function getFileIcon(item: { file_name: string; file_url: string; mime_type?: string | null }) {
  const mime = item.mime_type || '';
  if (isImageFile(item.file_name, item.file_url, mime)) return ImageIcon;
  if (isVideoFile(item.file_name, item.file_url, mime)) return FileVideo;
  if (isAudioFile(item.file_name, item.file_url, mime)) return FileAudio;
  if (isPdfFile(item.file_name, item.file_url, mime)) return FileText;
  return FileText;
}

export function FilesPage({
  currentUser,
  users,
  folders,
  items,
  permissionRequests,
  initialFolderId,
  onClearInitialFolder,
  onRefreshData,
  onPreviewFile,
  onOpenShare,
  onToast,
}: FilesPageProps) {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [fullScreen, setFullScreen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Floating upload / camera dock state
  const [fabOpen, setFabOpen] = useState(false);
  const [uploadingRaw, setUploadingRaw] = useState(false);
  const [moreStagedOpen, setMoreStagedOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Create / rename subfolder & file modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [editingFolder, setEditingFolder] = useState<AppFolder | null>(null);
  const [editFolderName, setEditFolderName] = useState('');

  const [editingItem, setEditingItem] = useState<AppItem | null>(null);
  const [editItemTitle, setEditItemTitle] = useState('');
  const [editItemDesc, setEditItemDesc] = useState('');

  const [copyingItem, setCopyingItem] = useState<AppItem | null>(null);
  const [contextItem, setContextItem] = useState<AppItem | null>(null);
  const [contextFolder, setContextFolder] = useState<AppFolder | null>(null);

  const [membersDrawerOpen, setMembersDrawerOpen] = useState(false);
  const [requestingPerm, setRequestingPerm] = useState(false);
  const [joiningProject, setJoiningProject] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (initialFolderId) {
      setCurrentFolderId(initialFolderId);
      setMinimized(false);
      onClearInitialFolder?.();
    }
  }, [initialFolderId, onClearInitialFolder]);

  // Cleanup camera stream when modal closes
  useEffect(() => {
    if (!cameraOpen) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      return;
    }
    let active = true;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera unavailable in this browser. Use the photo picker button below.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (active) {
          setCameraError('Camera permission denied or unavailable. Use the photo picker below.');
        }
      });
    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [cameraOpen]);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const currentFolder = currentFolderId ? folderMap.get(currentFolderId) || null : null;
  const canEditCurrent = currentFolder
    ? canUserEditFolder(currentUser, currentFolder, folders)
    : false;

  const breadcrumbs = useMemo(() => {
    const trail: AppFolder[] = [];
    let node = currentFolder;
    const seen = new Set<string>();
    while (node && !seen.has(node.id)) {
      seen.add(node.id);
      trail.unshift(node);
      node = node.parent_id ? folderMap.get(node.parent_id) || null : null;
    }
    return trail;
  }, [currentFolder, folderMap]);

  const visibleFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = currentFolderId
      ? folders.filter((f) => f.parent_id === currentFolderId)
      : folders.filter((f) => f.folder_type === 'user_root' || f.folder_type === 'project');
    return list
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.owner_name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.owner_id === currentUser.id && b.owner_id !== currentUser.id) return -1;
        if (b.owner_id === currentUser.id && a.owner_id !== currentUser.id) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [folders, currentFolderId, search, currentUser.id]);

  const isDraftForUser = (item: AppItem) =>
    item.owner_id === currentUser.id &&
    (item.is_draft === true || (item.is_draft === undefined && !item.folder_id));

  const stagedDrafts = useMemo(
    () => items.filter((i) => isDraftForUser(i)),
    [items, currentUser.id]
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nonDraftItems = items.filter(
      (i) => i.is_draft !== true && !(i.is_draft === undefined && !i.folder_id && i.owner_id === currentUser.id)
    );
    const list = currentFolderId
      ? nonDraftItems.filter((i) => i.folder_id === currentFolderId)
      : nonDraftItems.filter((i) => !i.folder_id);
    return list.filter(
      (i) =>
        !q ||
        i.title.toLowerCase().includes(q) ||
        i.file_name.toLowerCase().includes(q) ||
        i.created_by.toLowerCase().includes(q)
    );
  }, [items, currentFolderId, search, currentUser.id]);

  const hasPendingRequest = currentFolder
    ? permissionRequests.some(
        (r) =>
          r.folder_id === currentFolder.id &&
          r.requester_id === currentUser.id &&
          r.status === 'pending'
      )
    : false;

  const isProjectFolder = currentFolder?.folder_type === 'project';
  const isProjectMember = isProjectFolder
    ? currentUser.is_admin ||
      currentFolder.owner_id === currentUser.id ||
      (currentFolder.members || []).includes(currentUser.id)
    : false;

  const handleStageFile = async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      onToast({
        tone: 'error',
        title: 'File too large',
        message: `${file.name} exceeds the 10 MB limit (${formatFileSize(file.size)}).`,
      });
      return;
    }
    setUploadingRaw(true);
    try {
      await api.uploadItem({
        title: file.name,
        description: '',
        file,
        folder_id: null,
        is_draft: true,
      });
      await onRefreshData();
      onToast({
        tone: 'success',
        title: 'Saved to Staging Dock',
        message: `"${file.name}" is saved as a draft. Drag it into a folder anytime.`,
      });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Upload failed',
        message: err instanceof Error ? err.message : 'Could not upload file.',
      });
    } finally {
      setUploadingRaw(false);
    }
  };

  const handleFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    setFabOpen(false);
    for (const file of selected) {
      await handleStageFile(file);
    }
  };

  const handleCaptureCameraPhoto = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        const photo = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
        setCameraOpen(false);
        await handleStageFile(photo);
      },
      'image/jpeg',
      0.9
    );
  };

  const commitStagedIntoCurrentFolder = async (staged: AppItem) => {
    if (!currentFolder) {
      onToast({
        tone: 'warning',
        title: 'No folder open',
        message: 'Open a folder you can edit first, then drop the file inside.',
      });
      return;
    }
    if (!canEditCurrent) {
      onToast({
        tone: 'warning',
        title: 'Edit permission required',
        message: `Request edit permission for "${currentFolder.name}" before adding files here.`,
      });
      return;
    }
    setBusyId(staged.id);
    try {
      await api.updateItem(staged.id, {
        folder_id: currentFolder.id,
        is_draft: false,
      });
      await onRefreshData();
      onToast({
        tone: 'success',
        title: 'Saved to folder',
        message: `"${staged.title}" is now inside "${currentFolder.name}".`,
      });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not save file',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveDraft = async (staged: AppItem) => {
    setBusyId(staged.id);
    try {
      await api.deleteItem(staged.id);
      await onRefreshData();
      onToast({ tone: 'info', title: 'Draft removed', message: staged.title });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not remove draft',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDropOnFolder = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const stagedId = e.dataTransfer.getData('text/pls-staged-id');
    if (stagedId) {
      const staged = stagedDrafts.find((s) => s.id === stagedId);
      if (staged) {
        await commitStagedIntoCurrentFolder(staged);
      }
      return;
    }
    // Also support dropping OS files straight onto an open editable folder
    const nativeFiles = Array.from(e.dataTransfer.files || []);
    if (nativeFiles.length > 0) {
      if (!currentFolder || !canEditCurrent) {
        for (const f of nativeFiles) await handleStageFile(f);
        onToast({
          tone: 'warning',
          title: 'Staged at bottom dock',
          message: 'Open a folder with edit access to save files into it.',
        });
        return;
      }
      for (const f of nativeFiles) {
        if (f.size > MAX_UPLOAD_BYTES) {
          onToast({
            tone: 'error',
            title: 'File too large',
            message: `${f.name} exceeds 10 MB.`,
          });
          continue;
        }
        try {
          await api.uploadItem({
            title: f.name,
            description: '',
            file: f,
            folder_id: currentFolder.id,
          });
          onToast({ tone: 'success', title: 'Uploaded', message: `${f.name} saved.` });
        } catch (err) {
          onToast({
            tone: 'error',
            title: 'Upload failed',
            message: err instanceof Error ? err.message : 'Failed to upload file.',
          });
        }
      }
      await onRefreshData();
    }
  };

  const handleCreateSubfolder = async (e: FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name || !currentFolder) return;
    setCreatingFolder(true);
    try {
      await api.createFolder({
        name,
        parent_id: currentFolder.id,
        folder_type: 'subfolder',
      });
      setNewFolderName('');
      setNewFolderOpen(false);
      await onRefreshData();
      onToast({ tone: 'success', title: 'Folder created', message: `"${name}" created.` });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not create folder',
        message: err instanceof Error ? err.message : 'Failed to create folder.',
      });
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleRequestPermission = async () => {
    if (!currentFolder) return;
    setRequestingPerm(true);
    try {
      await api.createPermissionRequest(currentFolder.id);
      await onRefreshData();
      onToast({
        tone: 'success',
        title: 'Permission requested',
        message: `An approval card was sent to ${currentFolder.owner_name} in Chat.`,
      });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Request failed',
        message: err instanceof Error ? err.message : 'Could not send request.',
      });
    } finally {
      setRequestingPerm(false);
    }
  };

  const handleJoinProject = async () => {
    if (!currentFolder) return;
    setJoiningProject(true);
    try {
      await api.joinProject(currentFolder.id);
      await onRefreshData();
      onToast({
        tone: 'success',
        title: 'Joined project',
        message: `You can now upload, edit, and collaborate inside "${currentFolder.name}".`,
      });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not join project',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setJoiningProject(false);
    }
  };

  const handleRemoveProjectMember = async (memberId: string) => {
    if (!currentFolder) return;
    setBusyId(memberId);
    try {
      await api.removeProjectMember(currentFolder.id, memberId);
      await onRefreshData();
      onToast({ tone: 'info', title: 'Member removed' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Could not remove member',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (item: AppItem) => {
    setBusyId(item.id);
    setContextItem(null);
    try {
      await api.deleteItem(item.id);
      await onRefreshData();
      onToast({ tone: 'success', title: 'File deleted', message: item.title });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Delete failed',
        message: err instanceof Error ? err.message : 'Could not delete file.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteFolder = async (folder: AppFolder) => {
    setBusyId(folder.id);
    setContextFolder(null);
    try {
      await api.deleteFolder(folder.id);
      if (currentFolderId === folder.id) setCurrentFolderId(folder.parent_id);
      await onRefreshData();
      onToast({ tone: 'success', title: 'Folder deleted', message: folder.name });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Delete failed',
        message: err instanceof Error ? err.message : 'Could not delete folder.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveItemEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editItemTitle.trim()) return;
    setBusyId(editingItem.id);
    try {
      await api.updateItem(editingItem.id, {
        title: editItemTitle.trim(),
        description: editItemDesc.trim(),
      });
      setEditingItem(null);
      await onRefreshData();
      onToast({ tone: 'success', title: 'File updated' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Update failed',
        message: err instanceof Error ? err.message : 'Could not update file.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveFolderEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFolder || !editFolderName.trim()) return;
    setBusyId(editingFolder.id);
    try {
      await api.updateFolder(editingFolder.id, { name: editFolderName.trim() });
      setEditingFolder(null);
      await onRefreshData();
      onToast({ tone: 'success', title: 'Folder renamed' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Rename failed',
        message: err instanceof Error ? err.message : 'Could not rename folder.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyConfirm = async (item: AppItem, targetFolderId: string) => {
    try {
      await api.commitItem({
        title: `${item.title} (Copy)`,
        description: item.description || '',
        folder_id: targetFolderId,
        file_url: item.file_url,
        file_name: item.file_name,
        file_size: item.file_size || 0,
        mime_type: item.mime_type || 'application/octet-stream',
      });
      await onRefreshData();
      onToast({ tone: 'success', title: 'File copied' });
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Copy failed',
        message: err instanceof Error ? err.message : 'Could not copy file.',
      });
    }
  };

  const startLongPress = (cb: () => void) => {
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      window.getSelection()?.removeAllRanges();
      cb();
    }, 520);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const visibleStaged = stagedDrafts.slice(0, 4);
  const extraStaged = stagedDrafts.slice(4);

  const shellClass = fullScreen
    ? 'fixed inset-0 z-40 flex flex-col bg-[#0B0F19]'
    : 'flex min-h-[68vh] flex-col rounded-xl border border-[#1F2937] bg-[#111827]';

  return (
    <div className={stagedDrafts.length > 0 ? 'pb-28' : 'pb-20'}>
      {minimized ? (
        <div className="flex items-center justify-between rounded-xl border border-[#1F2937] bg-[#111827] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Folder className="h-5 w-5 text-[#10B981]" />
            <span className="text-sm font-semibold text-[#F9FAFB]">
              Google File Manager — {currentFolder ? currentFolder.name : 'Workspace Root'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#059669]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Restore</span>
          </button>
        </div>
      ) : (
        <section
          className={shellClass}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDropOnFolder}
        >
          {/* File Manager Top Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] bg-[#111827] px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              {currentFolder && (
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(currentFolder.parent_id)}
                  aria-label="Go up one folder"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#F9FAFB] hover:bg-[#374151]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <nav
                aria-label="Folder breadcrumbs"
                className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap text-sm"
              >
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(null)}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    !currentFolder
                      ? 'text-[#F9FAFB]'
                      : 'text-[#9CA3AF] hover:bg-[#1F2937] hover:text-[#F9FAFB]'
                  }`}
                >
                  All Folders
                </button>
                {breadcrumbs.map((crumb, idx) => (
                  <div key={crumb.id} className="flex items-center gap-1">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#4B5563]" />
                    <button
                      type="button"
                      onClick={() => setCurrentFolderId(crumb.id)}
                      className={`max-w-[160px] truncate rounded-md px-2 py-1 font-medium transition-colors ${
                        idx === breadcrumbs.length - 1
                          ? 'text-[#10B981]'
                          : 'text-[#9CA3AF] hover:bg-[#1F2937] hover:text-[#F9FAFB]'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </div>
                ))}
              </nav>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Project Controls */}
              {isProjectFolder && !isProjectMember && (
                <button
                  type="button"
                  disabled={joiningProject}
                  onClick={handleJoinProject}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#10B981] px-3 text-xs font-semibold text-white hover:bg-[#059669] disabled:opacity-50"
                >
                  {joiningProject ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  <span>Join Project</span>
                </button>
              )}

              {isProjectFolder && (
                <button
                  type="button"
                  onClick={() => setMembersDrawerOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
                >
                  <Users className="h-3.5 w-3.5 text-[#10B981]" />
                  <span>Members ({(currentFolder.members || []).length})</span>
                </button>
              )}

              {/* Share current project button */}
              {currentFolder && isProjectFolder && (
                <button
                  type="button"
                  onClick={() => onOpenShare({ kind: 'project', folder: currentFolder })}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Share</span>
                </button>
              )}

              {/* Request Permission button when viewing another user's folder without edit access */}
              {currentFolder && !canEditCurrent && !isProjectFolder && (
                <button
                  type="button"
                  disabled={requestingPerm || hasPendingRequest}
                  onClick={handleRequestPermission}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D97706]/60 bg-[#451A03]/60 px-3 text-xs font-semibold text-[#FCD34D] hover:bg-[#78350F]/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {requestingPerm ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>{hasPendingRequest ? 'Request Pending' : 'Request Permission'}</span>
                </button>
              )}

              {/* New Subfolder (when inside editable folder) */}
              {currentFolder && canEditCurrent && (
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#10B981] px-3 text-xs font-semibold text-white hover:bg-[#059669]"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New Folder</span>
                </button>
              )}

              {/* Minimize / Full-screen controls */}
              {!fullScreen && (
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  title="Minimize"
                  aria-label="Minimize File Manager"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151] hover:text-[#F9FAFB]"
                >
                  <Minus className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setFullScreen((p) => !p)}
                title={fullScreen ? 'Restore Window' : 'Full Screen'}
                aria-label={fullScreen ? 'Exit full screen' : 'Enter full screen'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:bg-[#374151] hover:text-[#F9FAFB]"
              >
                {fullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Search & Folder Status Sub-bar */}
          <div className="flex flex-col gap-2 border-b border-[#1F2937] bg-[#0B0F19]/60 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search folders and files..."
                className="w-full rounded-lg border border-[#374151] bg-[#111827] py-1.5 pl-9 pr-3 text-sm text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#10B981] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 text-xs text-[#9CA3AF] tabular-nums">
              {currentFolder ? (
                <>
                  <span>Owner: {currentFolder.owner_name}</span>
                  <span aria-hidden="true">·</span>
                  <span className={canEditCurrent ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                    {canEditCurrent ? 'Can edit & upload' : 'View only'}
                  </span>
                </>
              ) : (
                <span>
                  {visibleFolders.length} {visibleFolders.length === 1 ? 'folder' : 'folders'}
                </span>
              )}
            </div>
          </div>

          {/* Drag-over feedback banner */}
          {isDragOver && (
            <div className="border-b border-[#10B981] bg-[#064E3B]/50 px-5 py-3 text-center text-sm font-medium text-[#6EE7B7]">
              {currentFolder && canEditCurrent
                ? `Drop file to save directly into "${currentFolder.name}"`
                : 'Open a folder with edit access to drop files here'}
            </div>
          )}

          {/* List View Table */}
          <div className="flex-1 overflow-auto bg-[#0B0F19]">
            <div className="min-w-[640px]">
              {/* Column Header */}
              <div className="grid grid-cols-[minmax(220px,2fr)_minmax(110px,1fr)_90px_145px_96px_48px] items-center gap-3 border-b border-[#1F2937] bg-[#111827]/70 px-5 py-2.5 text-xs font-medium text-[#9CA3AF]">
                <span>Name</span>
                <span>Owner</span>
                <span>Size</span>
                <span>Modified</span>
                <span>Access</span>
                <span className="text-right">Action</span>
              </div>

              {visibleFolders.length === 0 && visibleItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                  <Folder className="mb-3 h-10 w-10 text-[#374151]" />
                  <p className="text-sm font-medium text-[#F9FAFB]">
                    {currentFolder ? 'This folder is empty' : 'No folders created yet'}
                  </p>
                  <p className="mt-1 text-xs text-[#9CA3AF]">
                    {currentFolder && canEditCurrent
                      ? 'Create a subfolder or drag a staged file from the bottom dock here.'
                      : 'Folders appear automatically when members register or create projects.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#1F2937]/80">
                  {/* Folder Rows */}
                  {visibleFolders.map((folder) => {
                    const editable = canUserEditFolder(currentUser, folder, folders);
                    const FolderIcon = folder.folder_type === 'project' ? Briefcase : Folder;
                    return (
                      <div
                        key={folder.id}
                        onTouchStart={() => startLongPress(() => setContextFolder(folder))}
                        onTouchEnd={cancelLongPress}
                        onTouchMove={cancelLongPress}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          window.getSelection()?.removeAllRanges();
                          setContextFolder(folder);
                        }}
                        className="long-press-target grid select-none grid-cols-[minmax(220px,2fr)_minmax(110px,1fr)_90px_145px_96px_48px] items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-[#111827]"
                      >
                        <button
                          type="button"
                          onClick={() => setCurrentFolderId(folder.id)}
                          className="flex min-w-0 items-center gap-3 text-left"
                        >
                          <FolderIcon
                            className={`h-5 w-5 shrink-0 ${
                              folder.folder_type === 'project'
                                ? 'text-[#38BDF8]'
                                : 'text-[#10B981]'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#F9FAFB]">{folder.name}</p>
                            {folder.folder_type === 'project' && (
                              <p className="text-xs text-[#9CA3AF]">Project · {(folder.members || []).length} members</p>
                            )}
                          </div>
                        </button>
                        <span className="truncate text-xs text-[#9CA3AF]">{folder.owner_name}</span>
                        <span className="text-xs text-[#9CA3AF]">—</span>
                        <span className="text-xs text-[#9CA3AF] tabular-nums">
                          {formatDateTime(folder.updated_at || folder.created_at)}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            editable ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {editable ? 'Edit' : 'View only'}
                        </span>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setContextFolder(folder)}
                            aria-label={`Actions for ${folder.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-[#1F2937] hover:text-[#F9FAFB]"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* File Rows */}
                  {visibleItems.map((item) => {
                    const FileIcon = getFileIcon(item);
                    const fileEditable =
                      currentUser.is_admin ||
                      item.owner_id === currentUser.id ||
                      item.created_by === currentUser.username ||
                      canEditCurrent;
                    return (
                      <div
                        key={item.id}
                        onTouchStart={() => startLongPress(() => setContextItem(item))}
                        onTouchEnd={cancelLongPress}
                        onTouchMove={cancelLongPress}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          window.getSelection()?.removeAllRanges();
                          setContextItem(item);
                        }}
                        className="long-press-target grid select-none grid-cols-[minmax(220px,2fr)_minmax(110px,1fr)_90px_145px_96px_48px] items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-[#111827]"
                      >
                        <button
                          type="button"
                          onClick={() => onPreviewFile(item)}
                          className="flex min-w-0 items-center gap-3 text-left"
                        >
                          {isImageFile(item.file_name, item.file_url, item.mime_type || '') &&
                          isSafeHttpUrl(item.file_url) ? (
                            <img
                              src={item.file_url}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 shrink-0 rounded-md border border-[#374151] object-cover"
                            />
                          ) : (
                            <FileIcon className="h-5 w-5 shrink-0 text-[#9CA3AF]" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#F9FAFB]">{item.title}</p>
                            <p className="truncate text-xs text-[#6B7280]">
                              {displayFileName(item.file_name)}
                            </p>
                          </div>
                        </button>
                        <span className="truncate text-xs text-[#9CA3AF]">{item.created_by}</span>
                        <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                          {formatFileSize(item.file_size)}
                        </span>
                        <span className="text-xs text-[#9CA3AF] tabular-nums">
                          {formatDateTime(item.created_at)}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            fileEditable ? 'text-[#10B981]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {fileEditable ? 'Edit' : 'View only'}
                        </span>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setContextItem(item)}
                            aria-label={`Actions for ${item.title}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-[#1F2937] hover:text-[#F9FAFB]"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Hidden inputs for Upload / Camera */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInput}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInput}
        className="hidden"
      />

      {/* Persistent Bottom Staging Dock (draft app_items saved across logouts) */}
      {stagedDrafts.length > 0 && (
        <div className="fixed bottom-4 left-4 right-20 z-30 flex items-center gap-2 rounded-xl border border-[#374151] bg-[#1E293B]/95 p-2.5 shadow-2xl backdrop-blur-md">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            {visibleStaged.map((staged) => (
              <div
                key={staged.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/pls-staged-id', staged.id);
                  e.dataTransfer.effectAllowed = 'copyMove';
                }}
                title="Drag into an open folder or click to save there"
                className="flex min-w-0 max-w-[180px] flex-1 cursor-grab select-none items-center gap-2 rounded-lg border border-[#374151] bg-[#111827] px-2.5 py-1.5 active:cursor-grabbing"
              >
                {isImageFile(staged.file_name, staged.file_url, staged.mime_type || '') ? (
                  <img
                    src={staged.file_url}
                    alt={staged.title}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 shrink-0 rounded object-cover"
                  />
                ) : (
                  <FileText className="h-5 w-5 shrink-0 text-[#10B981]" />
                )}
                <button
                  type="button"
                  onClick={() => void commitStagedIntoCurrentFolder(staged)}
                  disabled={busyId === staged.id}
                  className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[#F9FAFB] hover:text-[#10B981]"
                  title="Click to place in open folder or drag directly"
                >
                  {staged.title}
                </button>
                <button
                  type="button"
                  disabled={busyId === staged.id}
                  onClick={() => void handleRemoveDraft(staged)}
                  aria-label={`Remove ${staged.title}`}
                  className="shrink-0 text-[#9CA3AF] hover:text-[#EF4444] disabled:opacity-40"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {extraStaged.length > 0 && (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMoreStagedOpen((p) => !p)}
                className="inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-lg border border-[#374151] bg-[#111827] px-2.5 text-xs font-medium text-[#F9FAFB] hover:bg-[#1F2937]"
              >
                <span>+{extraStaged.length} more</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {moreStagedOpen && (
                <div className="absolute bottom-12 right-0 w-72 rounded-xl border border-[#374151] bg-[#1E293B] p-2 shadow-2xl">
                  <div className="max-h-56 space-y-1 overflow-y-auto">
                    {extraStaged.map((staged) => (
                      <div
                        key={staged.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/pls-staged-id', staged.id);
                        }}
                        className="flex select-none items-center gap-2 rounded-lg bg-[#111827] px-2.5 py-2"
                      >
                        <FileText className="h-4 w-4 shrink-0 text-[#10B981]" />
                        <button
                          type="button"
                          onClick={() => void commitStagedIntoCurrentFolder(staged)}
                          className="min-w-0 flex-1 truncate text-left text-xs text-[#F9FAFB] hover:text-[#10B981]"
                        >
                          {staged.title}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === staged.id}
                          onClick={() => void handleRemoveDraft(staged)}
                          className="text-[#9CA3AF] hover:text-[#EF4444] disabled:opacity-40"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Fixed Floating Upload / Camera Button (Bottom Right) */}
      <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2">
        {fabOpen && (
          <div className="flex flex-col gap-2 rounded-xl border border-[#374151] bg-[#1E293B] p-2 shadow-2xl">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#334155]"
            >
              <Upload className="h-4 w-4 text-[#10B981]" />
              <span>Upload Files (max 10 MB)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setCameraOpen(true);
              }}
              className="flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#334155]"
            >
              <Camera className="h-4 w-4 text-[#38BDF8]" />
              <span>Capture with Camera</span>
            </button>
          </div>
        )}
        <button
          type="button"
          disabled={uploadingRaw}
          onClick={() => setFabOpen((p) => !p)}
          aria-label="Upload file or capture photo"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#10B981] text-white shadow-2xl transition-transform duration-150 hover:scale-105 hover:bg-[#059669] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F19]"
        >
          {uploadingRaw ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : fabOpen ? (
            <X className="h-6 w-6" />
          ) : (
            <Plus className="h-6 w-6" />
          )}
        </button>
      </div>

      {/* Camera Capture Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B]">
            <div className="flex items-center justify-between border-b border-[#334155] bg-[#111827] px-4 py-3">
              <h3 className="text-sm font-semibold text-[#F9FAFB]">Camera Capture</h3>
              <button
                type="button"
                onClick={() => setCameraOpen(false)}
                className="rounded-lg p-1 text-[#9CA3AF] hover:text-[#F9FAFB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black p-4">
              {cameraError ? (
                <div className="py-10 text-center text-sm text-[#FCA5A5]">{cameraError}</div>
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-video w-full rounded-lg bg-black object-cover"
                />
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#334155] bg-[#111827] px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  setCameraOpen(false);
                  cameraInputRef.current?.click();
                }}
                className="rounded-lg border border-[#374151] bg-[#1F2937] px-3 py-2 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
              >
                Use Device Picker
              </button>
              {!cameraError && (
                <button
                  type="button"
                  onClick={() => void handleCaptureCameraPhoto()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669]"
                >
                  <Camera className="h-4 w-4" />
                  <span>Take Photo</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Project Members Slide-Over Drawer */}
      {membersDrawerOpen && currentFolder && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-black/60">
          <div className="flex h-full w-full max-w-sm flex-col border-l border-[#374151] bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F9FAFB]">Project Members</h3>
                <p className="text-xs text-[#9CA3AF]">{currentFolder.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setMembersDrawerOpen(false)}
                className="rounded-lg border border-[#374151] bg-[#1F2937] p-1.5 text-[#9CA3AF] hover:text-[#F9FAFB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {(currentFolder.members || []).map((memberId) => {
                const u = userMap.get(memberId);
                const name = u?.username || 'Member';
                const isOwner = currentFolder.owner_id === memberId;
                return (
                  <div
                    key={memberId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#1F2937] bg-[#0B0F19] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar name={name} avatarUrl={u?.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#F9FAFB]">{name}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          {isOwner ? 'Owner' : u?.is_online ? 'Active member' : 'Member'}
                        </p>
                      </div>
                    </div>
                    {(isProjectMember || currentUser.is_admin) && !isOwner && (
                      <button
                        type="button"
                        disabled={busyId === memberId}
                        onClick={() => void handleRemoveProjectMember(memberId)}
                        title="Remove member"
                        className="rounded-lg border border-[#7F1D1D] bg-[#450A0A] p-1.5 text-[#FCA5A5] hover:bg-[#7F1D1D]"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* File Context Menu Modal */}
      {contextItem && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center"
          onClick={() => setContextItem(null)}
        >
          <div
            className="w-full max-w-xs overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-[#334155] bg-[#111827] px-4 py-3">
              <p className="truncate text-sm font-semibold text-[#F9FAFB]">{contextItem.title}</p>
              <p className="truncate text-xs text-[#9CA3AF]">
                {displayFileName(contextItem.file_name)}
              </p>
            </div>
            <div className="p-1.5">
              <button
                type="button"
                onClick={() => {
                  onOpenShare({ kind: 'file', item: contextItem });
                  setContextItem(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
              >
                <Share2 className="h-4 w-4 text-[#10B981]" />
                <span>Share</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCopyingItem(contextItem);
                  setContextItem(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
              >
                <Copy className="h-4 w-4 text-[#38BDF8]" />
                <span>Copy</span>
              </button>
              {(currentUser.is_admin ||
                contextItem.owner_id === currentUser.id ||
                contextItem.created_by === currentUser.username ||
                canEditCurrent) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(contextItem);
                      setEditItemTitle(contextItem.title);
                      setEditItemDesc(contextItem.description || '');
                      setContextItem(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                  >
                    <Edit3 className="h-4 w-4 text-[#F59E0B]" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteItem(contextItem)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCA5A5] hover:bg-[#450A0A]"
                  >
                    <Trash2 className="h-4 w-4 text-[#EF4444]" />
                    <span>Delete</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Folder Context Menu Modal */}
      {contextFolder && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center"
          onClick={() => setContextFolder(null)}
        >
          <div
            className="w-full max-w-xs overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-[#334155] bg-[#111827] px-4 py-3">
              <p className="truncate text-sm font-semibold text-[#F9FAFB]">{contextFolder.name}</p>
              <p className="text-xs text-[#9CA3AF]">Owner: {contextFolder.owner_name}</p>
            </div>
            <div className="p-1.5">
              {contextFolder.folder_type === 'project' && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenShare({ kind: 'project', folder: contextFolder });
                    setContextFolder(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                >
                  <Share2 className="h-4 w-4 text-[#10B981]" />
                  <span>Share Project</span>
                </button>
              )}
              {canUserEditFolder(currentUser, contextFolder, folders) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolder(contextFolder);
                      setEditFolderName(contextFolder.name);
                      setContextFolder(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#F9FAFB] hover:bg-[#334155]"
                  >
                    <Edit3 className="h-4 w-4 text-[#F59E0B]" />
                    <span>Rename</span>
                  </button>
                  {contextFolder.folder_type !== 'user_root' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteFolder(contextFolder)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#FCA5A5] hover:bg-[#450A0A]"
                    >
                      <Trash2 className="h-4 w-4 text-[#EF4444]" />
                      <span>Delete</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Subfolder Modal */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleCreateSubfolder}
            className="w-full max-w-sm rounded-xl border border-[#374151] bg-[#1E293B] p-5 shadow-2xl"
          >
            <h3 className="text-base font-semibold text-[#F9FAFB]">New Folder</h3>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">
              Inside {currentFolder?.name || 'Root'}
            </p>
            <input
              autoFocus
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="mt-4 w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 py-2 text-xs font-medium text-[#F9FAFB]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669] disabled:opacity-50"
              >
                {creatingFolder ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit File Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSaveItemEdit}
            className="w-full max-w-sm space-y-3 rounded-xl border border-[#374151] bg-[#1E293B] p-5 shadow-2xl"
          >
            <h3 className="text-base font-semibold text-[#F9FAFB]">Edit File</h3>
            <input
              type="text"
              value={editItemTitle}
              onChange={(e) => setEditItemTitle(e.target.value)}
              placeholder="Title"
              className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
            />
            <textarea
              rows={3}
              value={editItemDesc}
              onChange={(e) => setEditItemDesc(e.target.value)}
              placeholder="Description"
              className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 py-2 text-xs font-medium text-[#F9FAFB]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingItem.id}
                className="rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669]"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Folder Modal */}
      {editingFolder && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSaveFolderEdit}
            className="w-full max-w-sm space-y-3 rounded-xl border border-[#374151] bg-[#1E293B] p-5 shadow-2xl"
          >
            <h3 className="text-base font-semibold text-[#F9FAFB]">Rename Folder</h3>
            <input
              type="text"
              value={editFolderName}
              onChange={(e) => setEditFolderName(e.target.value)}
              className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingFolder(null)}
                className="rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 py-2 text-xs font-medium text-[#F9FAFB]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingFolder.id}
                className="rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669]"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      <CopyFileModal
        item={copyingItem}
        currentUser={currentUser}
        folders={folders}
        onClose={() => setCopyingItem(null)}
        onConfirmCopy={handleCopyConfirm}
      />
    </div>
  );
}

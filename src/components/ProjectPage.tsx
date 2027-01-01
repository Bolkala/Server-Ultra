import { useState, type FormEvent } from 'react';
import {
  Briefcase,
  Edit3,
  Loader2,
  Plus,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { AppFolder, AppUser, ToastItem } from '../types';
import type { SharePayload } from './ShareForwardModal';

interface ProjectPageProps {
  currentUser: AppUser;
  folders: AppFolder[];
  onOpenProject: (projectId: string) => void;
  onOpenShare: (payload: SharePayload) => void;
  onRefreshData: () => Promise<void>;
  onToast: (toast: Omit<ToastItem, 'id'>) => void;
}

export function ProjectPage({
  currentUser,
  folders,
  onOpenProject,
  onOpenShare,
  onRefreshData,
  onToast,
}: ProjectPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AppFolder | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const allProjects = folders.filter((f) => f.folder_type === 'project');
  const myProjects = allProjects.filter(
    (p) => p.owner_id === currentUser.id || (p.members || []).includes(currentUser.id)
  );

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (project: AppFolder) => {
    setEditing(project);
    setName(project.name);
    setDescription(project.description || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    setSaving(true);
    try {
      if (editing) {
        await api.updateFolder(editing.id, {
          name: cleanName,
          description: description.trim(),
        });
        onToast({ tone: 'success', title: 'Project updated', message: cleanName });
      } else {
        await api.createFolder({
          name: cleanName,
          description: description.trim(),
          folder_type: 'project',
        });
        onToast({ tone: 'success', title: 'Project created', message: cleanName });
      }
      setModalOpen(false);
      await onRefreshData();
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Save failed',
        message: err instanceof Error ? err.message : 'Could not save project.',
      });
    } finally {
      setSaving(false);
    }
  };

  const renderCard = (project: AppFolder) => {
    const isJoined =
      currentUser.is_admin ||
      project.owner_id === currentUser.id ||
      (project.members || []).includes(currentUser.id);
    return (
      <article
        key={project.id}
        className="flex flex-col justify-between gap-4 rounded-xl border border-[#1F2937] bg-[#111827] p-5 transition-colors hover:border-[#374151]"
      >
        <button
          type="button"
          onClick={() => onOpenProject(project.id)}
          className="text-left"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] text-[#38BDF8]">
              <Briefcase className="h-5 w-5" />
            </div>
            <span
              className={`text-xs font-medium ${
                isJoined ? 'text-[#10B981]' : 'text-[#9CA3AF]'
              }`}
            >
              {isJoined ? 'Joined' : 'View only'}
            </span>
          </div>
          <h3 className="mt-3 truncate text-base font-semibold text-[#F9FAFB]">
            {project.name}
          </h3>
          {project.description && (
            <p className="mt-1 line-clamp-2 text-xs text-[#9CA3AF]">{project.description}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9CA3AF] tabular-nums">
            <span>Owner: {project.owner_name}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {(project.members || []).length}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatDateTime(project.created_at)}</span>
          </div>
        </button>

        <div className="flex items-center justify-between gap-2 border-t border-[#1F2937] pt-3">
          <button
            type="button"
            onClick={() => onOpenProject(project.id)}
            className="text-xs font-semibold text-[#10B981] hover:underline"
          >
            Open Folder
          </button>
          <div className="flex items-center gap-1.5">
            {isJoined && (
              <button
                type="button"
                onClick={() => openEditModal(project)}
                aria-label={`Edit ${project.name}`}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:text-[#F9FAFB]"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenShare({ kind: 'project', folder: project })}
              aria-label={`Share ${project.name}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#374151] bg-[#1F2937] px-2.5 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-8 pb-20">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB] sm:text-2xl">
          Projects
        </h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">
          Shared multi-user workspace folders where joined members collaborate on files.
        </p>
      </div>

      {/* Section 1: My Projects */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#F9FAFB]">My Projects</h2>
          <span className="text-xs text-[#9CA3AF] tabular-nums">{myProjects.length}</span>
        </div>
        {myProjects.length === 0 ? (
          <div className="rounded-xl border border-[#1F2937] bg-[#111827] px-6 py-10 text-center text-sm text-[#9CA3AF]">
            You have not created or joined any projects yet. Use the + button below to create one.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {myProjects.map(renderCard)}
          </div>
        )}
      </section>

      {/* Section 2: All Projects */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#F9FAFB]">All Projects</h2>
          <span className="text-xs text-[#9CA3AF] tabular-nums">{allProjects.length}</span>
        </div>
        {allProjects.length === 0 ? (
          <div className="rounded-xl border border-[#1F2937] bg-[#111827] px-6 py-10 text-center text-sm text-[#9CA3AF]">
            No projects exist across the workspace yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {allProjects.map(renderCard)}
          </div>
        )}
      </section>

      {/* Fixed Floating + Create Project Button (Bottom Right) */}
      <button
        type="button"
        onClick={openCreateModal}
        aria-label="Create new project"
        className="fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#10B981] text-white shadow-2xl transition-transform duration-150 hover:scale-105 hover:bg-[#059669] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F19]"
      >
        <Plus className="h-6 w-6" />
      </button>

      {/* Create / Edit Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#374151] bg-[#1E293B] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F9FAFB]">
                {editing ? 'Edit Project' : 'Create New Project'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-[#9CA3AF] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#F9FAFB]">
                Project Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Website redesign, Q1 audit..."
                className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#F9FAFB]">
                Description
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional overview of this collaborative workspace"
                className="w-full rounded-lg border border-[#374151] bg-[#0B0F19] px-3 py-2 text-sm text-[#F9FAFB] focus:border-[#10B981] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#374151] bg-[#1F2937] px-4 py-2 text-xs font-medium text-[#F9FAFB]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{editing ? 'Save Changes' : 'Create Project'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

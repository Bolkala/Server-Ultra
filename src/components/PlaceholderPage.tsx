import { Briefcase, MessageSquare } from 'lucide-react';

interface PlaceholderPageProps {
  kind: 'chat' | 'project';
}

export function PlaceholderPage({ kind }: PlaceholderPageProps) {
  const isChat = kind === 'chat';
  const Icon = isChat ? MessageSquare : Briefcase;
  const title = isChat ? 'Chat — Coming Soon' : 'Project — Coming Soon';
  const subtitle = isChat
    ? 'Real-time workspace messaging is scheduled for an upcoming release.'
    : 'Shared project boards and task tracking are scheduled for an upcoming release.';

  return (
    <div className="flex min-h-[55vh] items-center justify-center">
      <div className="w-full max-w-lg rounded-xl border border-[#1F2937] bg-[#111827] px-8 py-14 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#1F2937] bg-[#0B0F19] text-[#10B981]">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB]">{title}</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-[#9CA3AF]">{subtitle}</p>
      </div>
    </div>
  );
}

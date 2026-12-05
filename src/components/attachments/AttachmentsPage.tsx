'use client';

import { useMe } from '@/hooks/useCan';
import { ErrorState, Panel, Skeleton } from '@/components/ui/primitives';
import { AttachmentsPanel } from './AttachmentsPanel';

/** The sidebar's Attachments page: every file kept with any lot or project the user may see, with its lot and project. */
export function AttachmentsPage() {
  const me = useMe();
  const allowed = me.data?.grants.includes('lot:view') || me.data?.grants.includes('project:view');

  if (me.isLoading) return <Skeleton className="h-48 w-full" />;
  if (!allowed) {
    return (
      <Panel>
        <ErrorState message="You don’t have access to attachments." hint="Ask an administrator for permission to view lots or projects." />
      </Panel>
    );
  }
  return (
    <div className="flex w-full flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-[18px] font-semibold tracking-[-0.022em] text-ink sm:text-[22px]">Attachments</h1>
        <p className="m-0 text-[12.5px] leading-relaxed text-ink-3">
          Every file kept with a lot or a project. To add one, open the lot or project and use its Attachments tab.
        </p>
      </header>
      <AttachmentsPanel target={{ all: true }} />
    </div>
  );
}

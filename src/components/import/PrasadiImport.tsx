'use client';

import { useMe } from '@/hooks/useCan';
import { ErrorState, Panel, Skeleton } from '@/components/ui/primitives';
import { BrowserImport } from './BrowserImport';

/**
 * Import PrasadiApp data: choose the extracted folder on this computer, check the result (a preview of the Prasadi sheet with its
 * photos), then import. The browser reads the folder, so it works on the online site too; see BrowserImport.
 */
export function PrasadiImport() {
  const me = useMe();
  const canRun = Boolean(me.data?.grants.includes('lot:create') && me.data?.grants.includes('lot:edit'));

  if (me.isLoading) return <Skeleton className="h-48 w-full" />;
  if (!canRun) {
    return (
      <Panel>
        <ErrorState message="You can’t import data." hint="Importing needs permission to create and edit lots. Ask an administrator." />
      </Panel>
    );
  }

  return (
    <div className="flex w-full flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-[18px] font-semibold tracking-[-0.022em] text-ink sm:text-[22px]">Import PrasadiApp Data</h1>
        <p className="m-0 text-[12.5px] leading-relaxed text-ink-3">
          Brings the old PrasadiApp items and photos into the Prasadi sheet. Choose the folder, check the result, then import.
        </p>
      </header>
      <BrowserImport />
    </div>
  );
}

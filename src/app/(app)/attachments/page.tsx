import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AttachmentsPage } from '@/components/attachments/AttachmentsPage';

export const metadata: Metadata = { title: 'Attachments · Archive Tracker' };

export default function AttachmentsRoute() {
  return (
    <Suspense fallback={null}>
      <AttachmentsPage />
    </Suspense>
  );
}

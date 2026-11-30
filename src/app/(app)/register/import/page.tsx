import type { Metadata } from 'next';
import { PrasadiImport } from '@/components/import/PrasadiImport';

export const metadata: Metadata = {
  title: 'Import PrasadiApp data — Archive Tracker',
};

export default function ImportPage() {
  return <PrasadiImport />;
}

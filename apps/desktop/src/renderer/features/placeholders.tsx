import { Construction } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState, Page, PageHeader } from '../components/ui/misc';

/** Phase 5 placeholder body for screens built in later phases. */
export function ScreenPlaceholder({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Page narrow>
      <PageHeader title={title} subtitle={subtitle} />
      {children ?? (
        <EmptyState
          icon={<Construction />}
          title="Coming in a later build"
          description="This screen is part of the plan but is not built yet."
        />
      )}
    </Page>
  );
}

export function CaptureScreen() {
  return (
    <ScreenPlaceholder
      title="Capture"
      subtitle="Save a web page with its assets for offline use."
    />
  );
}

export function UniqueizeScreen() {
  return (
    <ScreenPlaceholder
      title="Uniqueize"
      subtitle="Make HTML and PHP files unique while keeping their layout."
    />
  );
}

export function HistoryScreen() {
  return <ScreenPlaceholder title="History" subtitle="Every capture and uniqueize job." />;
}

export function JobScreen({ jobId }: { jobId: string }) {
  return (
    <ScreenPlaceholder
      title="Job"
      subtitle={<span className="font-mono text-code">{jobId}</span>}
    />
  );
}

export function SettingsScreen({ label }: { label: string }) {
  return <ScreenPlaceholder title="Settings" subtitle={label} />;
}

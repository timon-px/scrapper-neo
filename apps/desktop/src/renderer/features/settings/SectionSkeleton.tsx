import { Skeleton } from '../../components/ui/misc';

/** PART 9 §6.6: a section skeleton while settings load. */
export function SectionSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-[58px]" />
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  );
}

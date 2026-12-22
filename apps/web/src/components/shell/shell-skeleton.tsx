import { KpiSkeleton } from '@/components/dashboard/kpi-card';
import { FormSkeleton, ListSkeleton, RowsSkeleton, TicketSkeleton } from '@/components/skeletons';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';

/** Placeholder while the session is restored, with the shape of the section being opened. */
export function ShellSkeleton({ pathname }: { pathname: string }) {
  const portal = pathname.startsWith('/portal');
  if (/\/tickets\/\d+$/.test(pathname)) return <TicketSkeleton panel={!portal} />;
  const dashboard = pathname.endsWith('/dashboard');
  const form = pathname.endsWith('/new') || pathname.endsWith('/settings');
  return (
    <div>
      <SkeletonGroup className="mb-4 flex h-[34px] items-center">
        <Skeleton className="h-6 w-48" />
      </SkeletonGroup>
      {dashboard ? (
        <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1 min-[1180px]:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <KpiSkeleton key={i} />
          ))}
        </div>
      ) : form ? (
        <FormSkeleton className="max-w-[760px]" />
      ) : (
        <div className="rounded-lg bg-surface shadow-ring">
          {portal ? <ListSkeleton /> : <RowsSkeleton />}
        </div>
      )}
    </div>
  );
}

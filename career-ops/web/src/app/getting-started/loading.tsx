import { Skeleton } from "@/components/ui/skeleton";

export default function GettingStartedLoading() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8" aria-label="Loading getting started">
      <div className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-96 max-w-full" />
        <Skeleton className="h-4 w-full" />
      </div>
      <div className="mt-8 space-y-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

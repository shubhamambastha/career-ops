import { Skeleton } from "@/components/ui/skeleton";

export default function StudioLoading() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-10" aria-label="Loading AI Studio">
      <Skeleton className="h-8 w-32" />
      <Skeleton className="mt-2 h-4 w-96 max-w-full" />
      <Skeleton className="mt-8 h-10 w-full rounded-lg" />
      <Skeleton className="mt-4 h-32 w-full rounded-lg" />
      <Skeleton className="mt-4 h-8 w-20 rounded-full" />
    </div>
  );
}

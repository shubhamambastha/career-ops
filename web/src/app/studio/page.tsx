import { Suspense } from "react";
import { StudioView } from "@/components/studio-view";

export default function StudioPage() {
  return (
    <Suspense>
      <StudioView />
    </Suspense>
  );
}

import { LiveHealthWidget } from "@/components/LiveHealthWidget";
import { toPublicHealthResponse } from "@/lib/health-store";
import { getCachedHealthSnapshotRow } from "@/lib/snapshot-cache";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let initialData = null;
  try {
    const row = await getCachedHealthSnapshotRow();
    initialData = toPublicHealthResponse(row, new Date());
  } catch {
    initialData = null;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
      <LiveHealthWidget initialData={initialData} className="mx-auto" />
    </main>
  );
}

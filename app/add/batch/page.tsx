import { LogIn } from "lucide-react";

import { getArchive } from "@/lib/archive";
import { aiCatalogingEnabled } from "@/lib/ai";
import { BatchCatalog } from "@/components/batch-catalog";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Batch add posters" };

/** Batch cataloging: upload a stack, review each row, save one by one.
 * Works fully manually; AI suggestions appear only when configured. */
export default async function BatchAddPage() {
  const archive = await getArchive();
  if (archive.demo) {
    return (
      <EmptyState
        icon={LogIn}
        title="Sign in to batch-add posters"
        description="Upload a stack of poster photos and catalog them in one sitting."
      />
    );
  }
  return (
    <div>
      <PageHeader
        title="Batch add posters"
        subtitle="Drop a stack of photos, review each one, save as you go. Every record stays fully editable afterward — link shows, editions, and details from the poster page."
      />
      <BatchCatalog aiEnabled={aiCatalogingEnabled()} />
    </div>
  );
}

import { FileQuestion } from "lucide-react";

import { setPosterStatusAction } from "@/app/manage-actions";
import { Button } from "@/components/ui/button";
import { inputClass, selectClass } from "@/components/form-controls";

const STATUS_COPY: Record<string, { label: string; detail: string }> = {
  unknown: {
    label: "Poster status unknown",
    detail:
      "Nobody has recorded whether this show had an official poster yet.",
  },
  none_known: {
    label: "No poster known",
    detail:
      "Collectors haven't found an official poster for this show — one may still surface.",
  },
  confirmed_none: {
    label: "Confirmed: no official poster",
    detail: "Verified against a source — this show had no official poster.",
  },
};

/**
 * Poster availability for a show WITHOUT any cataloged poster. (When a
 * poster exists, status is self-evident and the card isn't rendered.)
 * "Confirmed none" is a definitive claim, so it requires evidence; the
 * other statuses are honest uncertainty and don't.
 */
export function PosterStatusCard({
  showId,
  status,
  evidence,
  signedIn,
}: {
  showId: string;
  status: string | null;
  evidence: string | null;
  signedIn: boolean;
}) {
  const current = STATUS_COPY[status ?? "unknown"] ?? STATUS_COPY.unknown;
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <FileQuestion className="h-4 w-4 text-primary" />
        {current.label}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{current.detail}</p>
      {status === "confirmed_none" && evidence ? (
        <p className="mt-1.5 border-l-2 border-border pl-2 text-xs text-muted-foreground">
          Evidence: {evidence}
        </p>
      ) : null}
      {signedIn ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
            Know something? Update the status
          </summary>
          <form action={setPosterStatusAction} className="mt-2 space-y-2">
            <input type="hidden" name="showId" value={showId} />
            <select
              name="status"
              defaultValue={status ?? "unknown"}
              className={selectClass}
            >
              <option value="unknown">Unknown</option>
              <option value="none_known">
                No poster known (may still surface)
              </option>
              <option value="confirmed_none">
                Confirmed — no official poster existed
              </option>
            </select>
            <textarea
              name="evidence"
              rows={2}
              defaultValue={evidence ?? ""}
              placeholder="Required for “confirmed”: cite a source — the artist, promoter, venue, or a documented posterography."
              className={`${inputClass} h-auto py-2`}
            />
            <Button type="submit" variant="outline" size="sm">
              Save status
            </Button>
            <p className="text-[11px] text-muted-foreground">
              If this show DID have a poster, the better contribution is
              cataloging it — add it and the status confirms itself.
            </p>
          </form>
        </details>
      ) : null}
    </div>
  );
}

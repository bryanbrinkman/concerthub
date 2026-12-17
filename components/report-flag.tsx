import { reportFlagAction } from "@/app/manage-actions";
import { Button } from "@/components/ui/button";
import { inputClass, selectClass } from "@/components/form-controls";

/**
 * "Report an issue" — community moderation entry point. Renders only for
 * signed-in viewers; reports land in the admin queue (/admin/integrity)
 * and never change the record directly.
 */
export function ReportFlag({
  entity,
  entityId,
  signedIn,
}: {
  entity: "show" | "poster" | "design" | "artist" | "venue";
  entityId: string;
  signedIn: boolean;
}) {
  if (!signedIn) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer transition-colors hover:text-foreground">
        Report an issue with this record
      </summary>
      <form action={reportFlagAction} className="mt-2 max-w-md space-y-2">
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="entityId" value={entityId} />
        <select name="reason" defaultValue="wrong_info" className={selectClass}>
          <option value="duplicate">Duplicate record</option>
          <option value="wrong_info">Incorrect information</option>
          <option value="invalid_performer">Invalid performer</option>
          <option value="other">Something else</option>
        </select>
        <input
          name="detail"
          placeholder="What's wrong? (optional, but it helps)"
          className={inputClass}
        />
        <Button type="submit" variant="outline" size="sm">
          Send report
        </Button>
        <p>Reports go to the site moderators — thanks for keeping the archive accurate.</p>
      </form>
    </details>
  );
}

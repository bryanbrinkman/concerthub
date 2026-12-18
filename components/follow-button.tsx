import { BellPlus, Check } from "lucide-react";

import { toggleFollowAction } from "@/app/follow-actions";
import { Button } from "@/components/ui/button";
import type { FollowEntity } from "@/lib/follows";

/**
 * Follow/unfollow control (server form — no client JS). Rendered only
 * for signed-in viewers; following feeds the /activity page and the
 * optional digest.
 */
export function FollowButton({
  entity,
  entityId,
  following,
  signedIn,
  size = "sm",
}: {
  entity: FollowEntity;
  entityId: string;
  following: boolean;
  signedIn: boolean;
  size?: "sm" | "default";
}) {
  if (!signedIn) return null;
  return (
    <form action={toggleFollowAction}>
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="entityId" value={entityId} />
      <Button
        type="submit"
        size={size}
        variant={following ? "secondary" : "outline"}
      >
        {following ? <Check /> : <BellPlus />}
        {following ? "Following" : "Follow"}
      </Button>
    </form>
  );
}

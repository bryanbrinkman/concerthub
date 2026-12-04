/**
 * Deterministic gradient assignment for entities without artwork.
 * Lives in its own dependency-free module so Node scripts (scripts/*.ts)
 * can import it without dragging in the auth/session stack via lib/archive.
 */

import type { GradientKey } from "@/lib/types";

const GRADIENT_KEYS: GradientKey[] = [
  "aurora",
  "dusk",
  "ember",
  "ocean",
  "jade",
  "gold",
  "midnight",
  "neon",
];

export function gradientFor(seedString: string): GradientKey {
  let hash = 0;
  for (let i = 0; i < seedString.length; i++) {
    hash = (hash * 31 + seedString.charCodeAt(i)) | 0;
  }
  return GRADIENT_KEYS[Math.abs(hash) % GRADIENT_KEYS.length];
}

/**
 * Illustrated avatars for the leaderboard.
 *
 * The app's own avatar ids (nova/milo/zoe/kai/ruby/theo) predate these
 * artworks, which are named after the characters they depict — so the six ids
 * map onto six of the illustrations, and the rest serve as a deterministic
 * fallback for students who never picked an avatar. Deterministic, not
 * random: a child should see the same face every time they open the page.
 */

const BASE = '/assets/images/leaderboard';

/** The app's six avatar ids, mapped to the artwork that best matches them. */
const BY_AVATAR_ID: Record<string, string> = {
  nova: `${BASE}/maya.webp`,
  milo: `${BASE}/arjun.webp`,
  zoe: `${BASE}/zoe.webp`,
  kai: `${BASE}/kenji.webp`,
  ruby: `${BASE}/emma.webp`,
  theo: `${BASE}/omar.webp`,
};

/** Used for students with no avatar — spread across the artworks that aren't
 *  already spoken for, so a class doesn't appear as rows of the same face. */
const FALLBACKS = [
  `${BASE}/amara.webp`,
  `${BASE}/leo.webp`,
  `${BASE}/lucas.webp`,
  `${BASE}/sofia.webp`,
];

export const MASCOT_IMAGE = `${BASE}/mascot.webp`;

export function avatarImage(avatarId: string | null | undefined, seed: string): string {
  if (avatarId && BY_AVATAR_ID[avatarId]) return BY_AVATAR_ID[avatarId];
  // A simple character sum is enough to spread ids evenly and, crucially,
  // to give the same student the same face on every visit.
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash + seed.charCodeAt(i)) % FALLBACKS.length;
  return FALLBACKS[hash];
}

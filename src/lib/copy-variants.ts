/**
 * Sales-page copy versions for the copy learner.
 *
 * Each kit's own listing headline/subhead (in ready-cows.ts) is always the "control"
 * version. Versions listed here are tried against it on the kit's stall page, and the
 * learner shifts traffic toward whichever sells best.
 *
 * Every entry here is shown to real buyers: add only copy Boyer has approved.
 * With no entries for a kit, its stall page is unchanged and nothing is recorded.
 * The learner also stays off unless the server has COPY_LEARNER=on.
 */
export type CopyVariant = { id: string; headline: string; subhead: string };

export const COPY_VARIANTS: Record<string, CopyVariant[]> = {
  // Teen Build Kit Open: two angles, both using only claims the listing already makes.
  "ready-teen-build-kit-open": [
    {
      id: "safety-first",
      headline: "Make Roblox games with your teen, with the predator protections switched on.",
      subhead:
        "Battles, horror, trading and tycoons, built together in plain English. Personal details, moving chats to other apps, meet-up requests and gifts are blocked inside your game. No AI subscription.",
    },
    {
      id: "build-together",
      headline: "Your teen designs the game. You build it together in plain English.",
      subhead:
        "Double-click setup, eleven starter games from battle arenas to haunted escapes, and a teen safety layer. Works with a free AI helper, so no subscription.",
    },
  ],
};

/** Share of visits that try a random version instead of the current best. */
export const COPY_EPSILON = 0.15;
/** A view with no purchase within this many hours counts as "did not buy". */
export const COPY_WINDOW_HOURS = 24;

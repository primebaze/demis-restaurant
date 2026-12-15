import { revalidatePath } from "next/cache";

/**
 * Rebuild the blog's saved pages now: every post page (each one lists other posts,
 * so a new or deleted post shows everywhere) and the blog home. Pages rebuild on
 * their next visit, so this costs nothing for posts nobody opens.
 */
export function revalidateBlog() {
  try {
    revalidatePath("/blog/[slug]", "page");
    revalidatePath("/blog");
  } catch {
    // Never let a cache refresh fail the save itself.
  }
}

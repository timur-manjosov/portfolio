/**
 * Open Graph images per page (DECISIONS R6-D10, gold since R7). Pages whose
 * path matches get their own 1200×630 image at `/og/<path>.png`, rendered
 * after `astro build` by tools/og-images.mjs from the page's own meta tags;
 * every other page keeps the site image.
 */
export const DEFAULT_OG_IMAGE = "/images/og-default.png";

const OWN_IMAGE = [
  /^\/$/, // home
  /^\/(work|writing|about|contact)\/$/, // main pages
  /^\/writing\/(?!(mathematics|computer-science|cryptography|opinions)\/)[^/]+\/$/, // articles
  /^\/work\/[^/]+\/$/, // projects
];

/** Path of the page's Open Graph image (its own one, or the site image). */
export function ogImageFor(pathname: string, noindex = false): string {
  if (noindex || !OWN_IMAGE.some((re) => re.test(pathname))) return DEFAULT_OG_IMAGE;
  return pathname === "/" ? "/og/home.png" : `/og${pathname.replace(/\/$/, "")}.png`;
}

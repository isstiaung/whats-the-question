/**
 * Only same-origin post-sign-in redirects. A prefix check isn't enough: browsers
 * treat `\` as `/` and strip tabs/newlines, so `/\evil.com` or `/<TAB>/evil.com`
 * become `//evil.com`. Resolve the way the browser will and compare origins.
 */
export function sameOriginPath(from: string | null | undefined): string {
  if (!from) return "/";
  const base = "http://same.origin";
  try {
    const url = new URL(from, base);
    return url.origin === base ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

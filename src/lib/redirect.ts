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
    if (url.origin !== base) return "/";
    // Dot segments can leave a path that itself starts with `//` (`/.//evil.com`
    // resolves to the path `//evil.com`), which a browser — or `new URL(path,
    // request.url)` — reads as another host.
    if (/^\/[/\\]/.test(url.pathname)) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

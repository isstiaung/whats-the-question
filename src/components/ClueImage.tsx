/** A clue's picture, if it has one (the URL arrives only once the question may be seen). */
export function ClueImage({ url, className = "" }: { url: string | null; className?: string }) {
  if (!url) return null;
  // Already sized for the screen, and behind the sign-in cookie: next/image's optimizer can't fetch it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="Picture for this clue" className={`mx-auto max-w-full rounded-lg object-contain ${className}`} />;
}

// TillVerify added to a phone's home screen.

/** Running from the home screen icon rather than in the browser. */
export const isInstalledApp = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Which page the home screen icon should open: a company's /c/ page, or the front page. */
export function setHomeScreenPage(slug: string | null) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = slug ? `/c/${slug}/manifest.json` : "/manifest.json";
}

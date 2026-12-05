/**
 * The tab badge: an unread count in front of the page title, "(3) Inbox ·
 * MarshallDesk". Next.js rewrites `document.title` on navigation, so a
 * MutationObserver re-applies the prefix to whatever the title becomes.
 * A count of 0 restores the plain title.
 */

const PREFIX = /^\(\d+\+?\) /;

const strip = (title: string) => title.replace(PREFIX, "");

export function badgedTitle(title: string, count: number): string {
  const base = strip(title);
  if (count <= 0) return base;
  return `(${count > 99 ? "99+" : count}) ${base}`;
}

export function watchTabBadge(getCount: () => number): {
  update: () => void;
  dispose: () => void;
} {
  const update = () => {
    const next = badgedTitle(document.title, getCount());
    if (document.title !== next) document.title = next;
  };
  // Title changes (navigation) replace the <title> node or its text.
  const observer = new MutationObserver(update);
  observer.observe(document.head, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  update();
  return {
    update,
    dispose: () => {
      observer.disconnect();
      document.title = strip(document.title);
    },
  };
}

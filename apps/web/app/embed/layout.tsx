import type { Metadata } from "next";

import { EmbedLightTheme } from "@/components/embed/embed-light-theme";

export const metadata: Metadata = {
  title: "Messages",
  robots: { index: false, follow: false },
};

// The widget iframe on a customer's page: transparent around the launcher
// and panel, light in v1, and nothing from the dashboard shell (in
// development, not even the Next.js indicator, which would sit on the launcher).
const EMBED_STYLES = `html,body{background:transparent!important;color-scheme:light!important;overflow:hidden}nextjs-portal{display:none!important}`;

export default function EmbedLayout({ children }: LayoutProps<"/embed">) {
  return (
    <>
      <style href="marshaldesk-embed" precedence="high">
        {EMBED_STYLES}
      </style>
      <EmbedLightTheme />
      {children}
    </>
  );
}

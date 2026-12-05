import { ORPCError } from "@orpc/client";
import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmbedWidget } from "@/components/embed/embed-widget";
import { orpc } from "@/lib/orpc/client";
import { getQueryClient } from "@/lib/query/get-query-client";

// The widget iframe (/embed/<widgetKey>), added to a customer's page by
// /widget.js. proxy.ts sets its frame-ancestors from the allowed domains.

export default function EmbedPage({ params }: PageProps<"/embed/[widgetKey]">) {
  // Nothing in the fallback: the host page shows through until the launcher.
  return (
    <Suspense fallback={null}>
      <PrefetchedEmbed params={params} />
    </Suspense>
  );
}

function originOf(url: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const { origin } = new URL(url);
    return origin === "null" ? undefined : origin;
  } catch {
    return undefined;
  }
}

async function PrefetchedEmbed({
  params,
}: Pick<PageProps<"/embed/[widgetKey]">, "params">) {
  // Request-time data: opt out of prerendering before TanStack reads Date.now().
  await connection();
  const { widgetKey } = await params;
  const queryClient = getQueryClient();
  try {
    await queryClient.fetchQuery(
      orpc.widget.config.queryOptions({ input: { widgetKey } }),
    );
  } catch (error) {
    if (
      error instanceof ORPCError &&
      (error.code === "WIDGET_NOT_FOUND" || error.code === "BAD_REQUEST")
    ) {
      notFound();
    }
    throw error;
  }
  // The host page, as the browser reported it when loading the iframe;
  // widget.session checks it against the allowed domains.
  const referrerOrigin = originOf((await headers()).get("referer"));

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <EmbedWidget widgetKey={widgetKey} referrerOrigin={referrerOrigin} />
    </HydrationBoundary>
  );
}

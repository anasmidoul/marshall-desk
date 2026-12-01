import { InboxIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { requireDashboardUser } from "@/lib/auth/routing";

export const metadata: Metadata = { title: "Inbox · MarshallDesk" };

export default function InboxPage() {
  return (
    <div className="flex flex-1 flex-col p-4 lg:p-6">
      <Suspense fallback={<Skeleton className="h-8 w-48" />}>
        <InboxContent />
      </Suspense>
    </div>
  );
}

async function InboxContent() {
  // The page segment renders even when the layout's gate redirects, so the
  // page checks the session itself before showing anything.
  await requireDashboardUser();

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <InboxIcon />
        </EmptyMedia>
        <EmptyTitle>No conversations yet</EmptyTitle>
        <EmptyDescription>
          When visitors write to you through your widget, their conversations
          show up here.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

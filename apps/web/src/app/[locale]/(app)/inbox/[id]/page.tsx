import { withTenant } from "@ai-asistan/db";
import { getInboxConversation } from "@ai-asistan/engines/messaging";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Link } from "@/i18n/navigation";
import { requireOrganization } from "@/lib/session";
import { AutoRefresh } from "../auto-refresh";
import { ConversationView } from "./conversation-view";

type Params = Promise<{ id: string }>;

export default function ConversationPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <Conversation params={params} />
    </Suspense>
  );
}

async function Conversation({ params }: { params: Params }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const t = await getTranslations("Inbox");
  const { tenant } = await requireOrganization();
  // RLS returns nothing for another business or a location the member can't see
  const conversation = await withTenant(tenant, (db) => getInboxConversation(db, id));
  if (!conversation) notFound();

  return (
    <div className="grid gap-4">
      <AutoRefresh />
      <Link href="/inbox" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← {t("back")}
      </Link>
      <h1 className="text-xl font-semibold">{conversation.item.contactName ?? t("visitor")}</h1>
      <ConversationView id={id} state={conversation.item.state} messages={conversation.messages} />
    </div>
  );
}

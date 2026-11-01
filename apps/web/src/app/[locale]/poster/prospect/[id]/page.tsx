import { withSystemAccess } from "@ai-asistan/db";
import { getProspect } from "@ai-asistan/engines/founder";
import { googleReviewUrl } from "@ai-asistan/engines/growth";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ReviewPoster } from "@/components/review-poster";
import { requireFounder } from "@/lib/session";

type Params = Promise<{ id: string }>;

/** The founder's gift for a visit: the prospect's own review poster, printed before going in. */
export default function ProspectPosterPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <ProspectPoster params={params} />
    </Suspense>
  );
}

async function ProspectPoster({ params }: { params: Params }) {
  const session = await requireFounder();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const prospect = await withSystemAccess(
    "founder visit: print a review poster as a gift",
    (tx) => getProspect(tx, id),
    {
      actorUserId: session.user.id,
    },
  );
  if (!prospect?.googlePlaceId) notFound();
  return (
    <ReviewPoster
      businessName={prospect.businessName}
      reviewUrl={googleReviewUrl(prospect.googlePlaceId)}
      chatUrl={null}
      brandColor={null}
    />
  );
}

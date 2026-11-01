import { inOrder } from "../in-order";
import type { Queryable } from "@ai-asistan/db";
import {
  businessProfiles,
  channelConnections,
  knowledgeSources,
  locations,
  memberships,
  organizations,
  prospects,
  sectorGroups,
  sectorTemplates,
  subscriptions,
  users,
} from "@ai-asistan/db/schema";
import { and, asc, count, eq, isNotNull } from "drizzle-orm";
import { nextOnboardingStep, type OnboardingStep } from "../onboarding/steps";
import { SELECTABLE_ENGINE } from "../onboarding/service";
import { attackScore, priorScore, type AttackWeights, type GroupMetrics } from "./attack-score";

export interface GroupRow {
  id: string;
  slug: string;
  nameTr: string;
  nameEn: string;
  sellableTemplates: number;
  prospectsReached: number;
  /** Organizations of this group that started a trial, running or finished. */
  trials: number;
  paid: number;
  /** Paid share of finished trials; null while no trial has ended. */
  conversion: number | null;
  score: number | null;
  isPrior: boolean;
  /** Easiest, best-paying sellable idea in the group: what the founder pitches first. */
  bestTemplate: { id: string; sector: string; name: string } | null;
}

export interface OrganizationRow {
  id: string;
  name: string;
  createdAt: Date;
  trialEndsAt: Date | null;
  sector: string | null;
  nextStep: OnboardingStep | null;
  paid: boolean;
  /** The first owner, for support (e.g. a password reset link) */
  owner: { userId: string; name: string; email: string } | null;
}

export interface CommandCenter {
  /** The single recommendation shown on top; null when no group can be sold yet. */
  recommendation: GroupRow | null;
  groups: GroupRow[];
  funnel: { organizations: number } & Record<OnboardingStep, number>;
  organizations: OrganizationRow[];
}

/** Reads across all tenants: call inside withSystemAccess() only. */
export async function loadCommandCenter(
  tx: Queryable,
  weights?: AttackWeights,
  now: Date = new Date(),
): Promise<CommandCenter> {
  const [groups, templates, orgs, readyLocations, sources, channels, prospectCounts, paidOrgs, owners] =
    await inOrder([
      () => tx.select().from(sectorGroups).orderBy(asc(sectorGroups.sortOrder)),
      () =>
        tx
          .select({
            id: sectorTemplates.id,
            groupId: sectorTemplates.sectorGroupId,
            sector: sectorTemplates.sector,
            name: sectorTemplates.name,
            difficulty: sectorTemplates.difficulty,
            priceTier: sectorTemplates.priceTier,
          })
          .from(sectorTemplates)
          .where(and(eq(sectorTemplates.engine, SELECTABLE_ENGINE), eq(sectorTemplates.isActive, true))),
      () =>
        tx
          .select({
            id: organizations.id,
            name: organizations.name,
            createdAt: organizations.createdAt,
            trialEndsAt: organizations.trialEndsAt,
            templateId: businessProfiles.sectorTemplateId,
            sector: sectorTemplates.sector,
            groupId: sectorTemplates.sectorGroupId,
          })
          .from(organizations)
          .leftJoin(businessProfiles, eq(businessProfiles.organizationId, organizations.id))
          .leftJoin(sectorTemplates, eq(sectorTemplates.id, businessProfiles.sectorTemplateId))
          // Sales demos are not customers
          .where(eq(organizations.isDemo, false))
          .orderBy(asc(organizations.createdAt)),
      () =>
        tx
          .selectDistinct({ organizationId: locations.organizationId })
          .from(locations)
          .where(and(isNotNull(locations.address), isNotNull(locations.workingHours))),
      () =>
        tx
          .select({ organizationId: knowledgeSources.organizationId, n: count() })
          .from(knowledgeSources)
          .groupBy(knowledgeSources.organizationId),
      () =>
        tx
          .select({ organizationId: channelConnections.organizationId, n: count() })
          .from(channelConnections)
          .groupBy(channelConnections.organizationId),
      () =>
        tx
          .select({ groupId: prospects.sectorGroupId, n: count() })
          .from(prospects)
          .groupBy(prospects.sectorGroupId),
      () =>
        tx
          .selectDistinct({ organizationId: subscriptions.organizationId })
          .from(subscriptions)
          .where(eq(subscriptions.status, "active")),
      () =>
        tx
          .select({
            organizationId: memberships.organizationId,
            userId: users.id,
            name: users.name,
            email: users.email,
          })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(eq(memberships.role, "owner"))
          .orderBy(asc(memberships.createdAt)),
    ]);

  const detailsDone = new Set(readyLocations.map((r) => r.organizationId));
  const sourceCount = new Map(sources.map((r) => [r.organizationId, r.n]));
  const channelCount = new Map(channels.map((r) => [r.organizationId, r.n]));
  const prospectCount = new Map(prospectCounts.map((r) => [r.groupId, r.n]));
  const paid = new Set(paidOrgs.map((r) => r.organizationId));
  // First owner per organization
  const ownerOf = new Map<string, OrganizationRow["owner"]>();
  for (const o of owners) {
    if (!ownerOf.has(o.organizationId)) {
      ownerOf.set(o.organizationId, { userId: o.userId, name: o.name, email: o.email });
    }
  }

  const organizationRows: OrganizationRow[] = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    createdAt: o.createdAt,
    trialEndsAt: o.trialEndsAt,
    sector: o.sector,
    paid: paid.has(o.id),
    owner: ownerOf.get(o.id) ?? null,
    nextStep: nextOnboardingStep({
      hasSector: Boolean(o.templateId),
      hasDetails: detailsDone.has(o.id),
      knowledgeSourceCount: sourceCount.get(o.id) ?? 0,
      channelCount: channelCount.get(o.id) ?? 0,
      testChatCount: 0,
    }),
  }));

  const groupRows: GroupRow[] = groups.map((g) => {
    const groupTemplates = templates.filter((t) => t.groupId === g.id);
    const groupOrgs = orgs.filter((o) => o.groupId === g.id);
    const paidCount = groupOrgs.filter((o) => paid.has(o.id)).length;
    // A trial that is still running has not failed to convert yet; only decided trials count
    const decided = groupOrgs.filter(
      (o) => paid.has(o.id) || (o.trialEndsAt !== null && o.trialEndsAt <= now),
    );
    // Billing and the first-win metrics arrive in Sprint 3; until then they are unknown
    const metrics: GroupMetrics = {
      trials: decided.length,
      paid: paidCount,
      medianHoursToFirstWin: null,
      grossMargin: null,
      refunded: 0,
      churned30d: 0,
    };
    const { score, isPrior } = attackScore(metrics, groupTemplates, weights);
    const best = [...groupTemplates].sort(
      (a, b) => (priorScore([b]) ?? 0) - (priorScore([a]) ?? 0) || a.difficulty - b.difficulty,
    )[0];
    return {
      id: g.id,
      slug: g.slug,
      nameTr: g.nameTr,
      nameEn: g.nameEn,
      sellableTemplates: groupTemplates.length,
      prospectsReached: prospectCount.get(g.id) ?? 0,
      trials: groupOrgs.length,
      paid: paidCount,
      conversion: decided.length ? paidCount / decided.length : null,
      score,
      isPrior,
      bestTemplate: best ? { id: best.id, sector: best.sector, name: best.name } : null,
    };
  });
  groupRows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.trials - a.trials);

  const funnel = {
    organizations: organizationRows.length,
    // How many organizations have finished each step (an earlier gap counts as not finished)
    sector: 0,
    details: 0,
    knowledge: 0,
    channel: 0,
    test: 0,
  };
  const order: OnboardingStep[] = ["sector", "details", "knowledge", "channel", "test"];
  for (const o of organizationRows) {
    const reached = o.nextStep === null ? order.length : order.indexOf(o.nextStep);
    for (const step of order.slice(0, reached)) funnel[step]++;
  }

  return {
    recommendation: groupRows.find((g) => g.score !== null && g.bestTemplate) ?? null,
    groups: groupRows,
    funnel,
    organizations: organizationRows.reverse(),
  };
}

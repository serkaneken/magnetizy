/**
 * Onboarding wizard steps in order. The wizard never asks the user to choose a step:
 * it always shows the single next one ("I'm feeling lucky").
 */
// The owner tries the assistant before connecting it to customers
export const ONBOARDING_STEPS = ["sector", "details", "knowledge", "test", "channel"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** What the organization has set up so far, derived from its data rather than stored separately. */
export interface OnboardingProgress {
  hasSector: boolean;
  hasDetails: boolean;
  knowledgeSourceCount: number;
  channelCount: number;
  testChatCount: number;
}

const DONE: Record<OnboardingStep, (p: OnboardingProgress) => boolean> = {
  sector: (p) => p.hasSector,
  details: (p) => p.hasDetails,
  knowledge: (p) => p.knowledgeSourceCount > 0,
  channel: (p) => p.channelCount > 0,
  test: (p) => p.testChatCount > 0,
};

/** The first unfinished step, or null once onboarding is complete. */
export function nextOnboardingStep(progress: OnboardingProgress): OnboardingStep | null {
  return ONBOARDING_STEPS.find((step) => !DONE[step](progress)) ?? null;
}

/** Earlier steps must be done first; later ones cannot be opened ahead of time. */
export function canOpenStep(step: OnboardingStep, progress: OnboardingProgress): boolean {
  const next = nextOnboardingStep(progress);
  return next === null || ONBOARDING_STEPS.indexOf(step) <= ONBOARDING_STEPS.indexOf(next);
}

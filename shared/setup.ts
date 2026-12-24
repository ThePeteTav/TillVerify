/** The steps of the setup guide, in order. */
export const SETUP_STEPS = ["stores", "safe", "people", "holidays", "messages"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

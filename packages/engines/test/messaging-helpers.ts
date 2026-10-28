export * from "../src/messaging";

/** Fake models record the prompts they received, so tests can check what the model saw. */
export interface ReplyPromptSpy {
  prompts: { system: string; messages: { role: string; content: string }[] }[];
}

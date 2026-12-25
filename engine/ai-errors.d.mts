export type AiProblem = { kind: "missing" | "signin" | "limit" | "model" | "update" | "old" | "busy" | "offline" | "permission" | "long" | "timeout" | "barred" | "other"; name: string; message: string; model?: boolean };
export function read(message: unknown): AiProblem | null;
export function explainRoute(errors: string[], o?: { name?: string; said?: string; shared?: unknown }): AiProblem | null;

export const MAIN_ARM_SYMBOL = Symbol.for("bugcontext.armMain");
export const MAIN_STATE_SYMBOL = Symbol.for("bugcontext.mainState");

export const MAX_REQUEST_BODY_CHARS = 1024;
export const MAX_RESPONSE_BODY_CHARS = 2048;
export const MAX_TRACKED_REQUESTS = 200;

export const TEXT_CONTENT_TYPE_RE = /(?:json|text|problem\+json|xml)/i;

export type MainArmFn = (sessionId: string, channelToken: string, maskEmails?: boolean) => void;

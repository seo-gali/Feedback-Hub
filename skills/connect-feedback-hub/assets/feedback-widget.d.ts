export interface FeedbackContext { screenId?: string; appVersion?: string }
export function startFeedback(context?: FeedbackContext): Promise<boolean>;
export function updateFeedback(context: FeedbackContext): void;
export function stopFeedback(): void;

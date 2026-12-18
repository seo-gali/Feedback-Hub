import type { PoolClient } from 'pg';

interface FeedbackRecipients { id: string; project_id: string; requester_id: string; assignee_id: string | null }

export async function notifyComment(client: PoolClient, feedback: FeedbackRecipients, comment: { id: string; author_id: string; visibility: string }, mentions: string[]) {
  const recipients = new Map<string, 'mention' | 'reply' | 'comment'>();
  if (feedback.assignee_id) recipients.set(feedback.assignee_id, 'comment');
  if (comment.visibility === 'public') recipients.set(feedback.requester_id, 'reply');
  for (const userId of mentions) recipients.set(userId, 'mention');
  recipients.delete(comment.author_id);
  for (const [recipient, type] of recipients) await client.query(`INSERT INTO notifications(recipient_id,actor_id,feedback_id,comment_id,type)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(recipient_id,comment_id) WHERE comment_id IS NOT NULL DO UPDATE SET type=
    CASE WHEN notifications.type='mention' OR excluded.type='mention' THEN 'mention'
      WHEN notifications.type='reply' OR excluded.type='reply' THEN 'reply' ELSE 'comment' END`, [recipient, comment.author_id, feedback.id, comment.id, type]);
}

export async function notifyAssigned(client: PoolClient, feedbackId: string, actorId: string, assigneeId: string | null) {
  if (assigneeId && assigneeId !== actorId) await client.query("INSERT INTO notifications(recipient_id,actor_id,feedback_id,type) VALUES($1,$2,$3,'assigned')", [assigneeId, actorId, feedbackId]);
}

export async function notifyReRequested(client: PoolClient, feedback: FeedbackRecipients, actorId: string, commentId: string | null = null) {
  const recipients = feedback.assignee_id ? [feedback.assignee_id] : (await client.query("SELECT user_id FROM project_members WHERE project_id=$1 AND role='admin'", [feedback.project_id])).rows.map((row) => row.user_id as string);
  for (const recipient of new Set(recipients)) if (recipient !== actorId) await client.query("INSERT INTO notifications(recipient_id,actor_id,feedback_id,comment_id,type) VALUES($1,$2,$3,$4,'re_requested')", [recipient, actorId, feedback.id, commentId]);
}

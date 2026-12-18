ALTER TABLE feedback_comments ADD COLUMN client_submission_id UUID;
CREATE UNIQUE INDEX feedback_comment_submission_unique_idx
  ON feedback_comments(feedback_id, author_id, client_submission_id)
  WHERE client_submission_id IS NOT NULL;

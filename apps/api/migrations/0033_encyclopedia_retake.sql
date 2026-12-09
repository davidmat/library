-- Issue #142 (decision 420): until the Librarian's model calls carried an output limit, a Workers
-- AI model answered at most 256 tokens, so every compile run stopped before its first tool call and
-- still marked its material as taken in. Accounts whose Encyclopedia has no page the Librarian has
-- written get that material back; the next compile run takes it in. Accounts with written pages
-- are left alone.
UPDATE encyclopedia_pending SET taken_at = NULL
WHERE taken_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM pages p
    WHERE p.user_id = encyclopedia_pending.user_id AND p.kind <> 'source' AND p.revision > 0
  );

-- A compile run that fails or is cut off gives its material back (decision 420), at most
-- `MAX_GIVE_BACKS` times per mark; new material on the same item or page starts the count again.
ALTER TABLE encyclopedia_pending ADD COLUMN given_back INTEGER NOT NULL DEFAULT 0;

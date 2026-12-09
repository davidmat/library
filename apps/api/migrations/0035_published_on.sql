-- Milestone 17 (decision 327): the day an item says it was published, from its page's metadata,
-- so the Encyclopedia can say when what a source says was true. NULL when the page gives none, and
-- for items extracted before this column existed (their saved day stands in for it).
ALTER TABLE items ADD COLUMN published_on TEXT;

-- Migration 0021: an accept claims its Acquisition first, so two quick taps save it once (issue
-- #88, decision 308). The claim is server-only and never synced. Migrations only add (decision 237).
-- Numbered after 0019 (milestone 17) and 0020 (the model test bench), which are in flight.

ALTER TABLE acquisitions ADD COLUMN claimed_at INTEGER;

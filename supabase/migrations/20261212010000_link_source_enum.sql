-- New meeting source: a pasted link (Fathom share page, or a direct audio/video file URL).
-- Kept in its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.meeting_source add value if not exists 'link';

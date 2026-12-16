-- Existing warnings promised that text would stay. Start the full new notice period.
UPDATE users SET over_since=NULL, over_notices=0, over_noticed_at=NULL, files_deleted_at=NULL
WHERE over_since IS NOT NULL;

ALTER TABLE users ADD COLUMN cleanup_keep text[] NOT NULL DEFAULT '{}',
                  ADD COLUMN cleanup_warned text[] NOT NULL DEFAULT '{}';

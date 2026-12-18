-- Which days each person used prefill, for daily, weekly and monthly active users. One row per
-- person, day (UTC) and app; app is '' for "used any app". No times, pages, addresses or devices.
-- Rows go with the account, and are pruned after 400 days.
CREATE TABLE daily_active (
    day     DATE NOT NULL,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    app     TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (day, user_id, app)
);
CREATE INDEX daily_active_user_idx ON daily_active (user_id);

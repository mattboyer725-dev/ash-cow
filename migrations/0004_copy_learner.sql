-- Copy learner: which sales-page headline/subhead version a visitor saw, and whether
-- they bought within the window. No personal data: random trial ids only.
create table if not exists copy_trials (
  id          text primary key,
  kit_id      text not null,
  arm         text not null,
  shown_at    timestamptz not null default now(),
  outcome     smallint check (outcome in (0, 1)),
  decided_at  timestamptz,
  sale_id     text
);

create index if not exists copy_trials_kit_arm_idx on copy_trials (kit_id, arm);
create index if not exists copy_trials_open_idx on copy_trials (shown_at) where outcome is null;

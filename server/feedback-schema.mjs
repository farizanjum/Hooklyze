export const feedbackSchema = `
CREATE TABLE IF NOT EXISTS votes (
  ticket_hash TEXT PRIMARY KEY, utc_day TEXT NOT NULL,
  kind TEXT NOT NULL, choice TEXT NOT NULL,
  length_band INTEGER NOT NULL CHECK(length_band BETWEEN 0 AND 3),
  length_change INTEGER NOT NULL CHECK(length_change BETWEEN -2 AND 2),
  question_change INTEGER NOT NULL CHECK(question_change BETWEEN -1 AND 1),
  number_change INTEGER NOT NULL CHECK(number_change BETWEEN -1 AND 1),
  clarity INTEGER NOT NULL CHECK(clarity BETWEEN 1 AND 5),
  stakes INTEGER NOT NULL CHECK(stakes BETWEEN 1 AND 5),
  specificity INTEGER NOT NULL CHECK(specificity BETWEEN 1 AND 5),
  curiosity INTEGER NOT NULL CHECK(curiosity BETWEEN 1 AND 5),
  pattern INTEGER NOT NULL CHECK(pattern BETWEEN 1 AND 5),
  payoff INTEGER NOT NULL CHECK(payoff BETWEEN 1 AND 5),
  CHECK ((kind='pair' AND choice IN ('original','suggested')) OR
         (kind='keep' AND choice IN ('good','needs_work')))
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS vote_reasons (
  ticket_hash TEXT PRIMARY KEY REFERENCES votes(ticket_hash) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK(reason IN ('clarity','voice','grounding','usefulness'))
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS policy_exposures (
  ticket_hash TEXT PRIMARY KEY, utc_day TEXT NOT NULL, version TEXT NOT NULL,
  context TEXT NOT NULL, arm TEXT NOT NULL CHECK(arm IN ('subject','technique')),
  propensity REAL NOT NULL CHECK(propensity BETWEEN 0.25 AND 0.75),
  reward INTEGER CHECK(reward IN (0,1))
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS exposure_context ON policy_exposures(version,context,arm,reward);
CREATE TABLE IF NOT EXISTS community_examples (
  id TEXT PRIMARY KEY, utc_day TEXT NOT NULL, line TEXT NOT NULL, technique TEXT NOT NULL,
  origin TEXT NOT NULL CHECK(origin IN ('kept','preferred-original','preferred-suggestion')),
  consent_version INTEGER NOT NULL CHECK(consent_version=1)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS example_technique ON community_examples(technique, utc_day DESC, id);
`;

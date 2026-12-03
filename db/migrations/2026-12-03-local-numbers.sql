-- AI Caller "Forward my calls": the owner's quote and price confirmation for a LOCAL number in the
-- business's own country (so forwarding is charged at domestic rates), plus the Telnyx regulatory
-- documents and their review status. Additive: one new table. The app also creates it on first use
-- (src/local-numbers.js). Nothing is bought until status = 'confirmed' and the plan is paid.
CREATE TABLE IF NOT EXISTS local_number_requests (
 restaurant_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 country_code CHAR(2) NOT NULL,
 number_type VARCHAR(16) NOT NULL DEFAULT 'local',
 sample_number VARCHAR(20) NULL,
 provider_monthly_usd_cents INT UNSIGNED NULL,
 provider_upfront_usd_cents INT UNSIGNED NULL,
 price_monthly_usd_cents INT UNSIGNED NULL,
 price_upfront_usd_cents INT UNSIGNED NULL,
 display_currency CHAR(3) NULL,
 display_monthly_minor INT UNSIGNED NULL,
 display_upfront_minor INT UNSIGNED NULL,
 quote_expires_at DATETIME NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'quoted',
 requirements_json TEXT NULL,
 documents_json TEXT NULL,
 requirement_group_id VARCHAR(64) NULL,
 requirements_status VARCHAR(20) NOT NULL DEFAULT 'none',
 confirmed_at DATETIME NULL,
 confirmed_by BIGINT UNSIGNED NULL,
 last_error VARCHAR(255) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY ix_lnr_review (requirements_status, updated_at),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

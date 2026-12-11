-- Workstream: WhatsApp broadcasts (src/broadcasts.js). Additive: two new tables, nothing existing is
-- changed. Applied by npm run migrate; the app also creates them on first use.
CREATE TABLE IF NOT EXISTS whatsapp_broadcasts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 name VARCHAR(120) NOT NULL,
 template_name VARCHAR(512) NOT NULL,
 template_language VARCHAR(10) NOT NULL,
 template_params TEXT NOT NULL,
 status ENUM('sending','done','cancelled') NOT NULL DEFAULT 'sending',
 total INT UNSIGNED NOT NULL DEFAULT 0,
 created_by BIGINT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 finished_at TIMESTAMP NULL DEFAULT NULL,
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
 INDEX (restaurant_id, id),
 INDEX (status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS whatsapp_broadcast_recipients (
 broadcast_id BIGINT UNSIGNED NOT NULL,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 customer VARCHAR(64) NOT NULL,
 phone_number_id VARCHAR(64) NOT NULL,
 status ENUM('pending','sending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 next_attempt_at TIMESTAMP NULL DEFAULT NULL,
 claimed_at TIMESTAMP NULL DEFAULT NULL,
 message_id VARCHAR(255) NULL,
 error VARCHAR(255) NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY (broadcast_id, customer),
 FOREIGN KEY (broadcast_id) REFERENCES whatsapp_broadcasts(id) ON DELETE CASCADE,
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
 INDEX (status, next_attempt_at),
 INDEX (message_id)
) ENGINE=InnoDB;

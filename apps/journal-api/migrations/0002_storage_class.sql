-- Only the current record is stored. The class enables ordered cleanup without reading ciphertext.
ALTER TABLE records ADD COLUMN storage_class smallint NOT NULL DEFAULT 2 CHECK(storage_class BETWEEN 0 AND 2);

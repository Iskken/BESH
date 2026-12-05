-- Wishlist sections now match the gallery UI: priority, upcoming, deals, later (+ unsorted).
UPDATE "item_priorities" SET "bucket" = CASE
  WHEN "bucket" = 'urgent' THEN 'priority'
  WHEN "bucket" = 'someday' THEN 'later'
  WHEN "bucket" = 'planned' AND "deadline" IS NOT NULL THEN 'upcoming'
  WHEN "bucket" = 'planned' THEN 'deals'
  ELSE "bucket"
END;

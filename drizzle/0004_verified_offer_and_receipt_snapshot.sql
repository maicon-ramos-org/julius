ALTER TABLE "prices" ADD COLUMN "verified_offer" jsonb;--> statement-breakpoint
ALTER TABLE "receipt_items" ADD COLUMN "product_snapshot" jsonb;
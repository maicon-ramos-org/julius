CREATE TABLE "verified_offers" (
	"id" serial PRIMARY KEY NOT NULL,
	"fingerprint" varchar(64) NOT NULL,
	"product_id" integer NOT NULL,
	"market_id" integer NOT NULL,
	"product" jsonb NOT NULL,
	"market" varchar(255) NOT NULL,
	"category" varchar(100),
	"price" numeric(10, 2) NOT NULL,
	"condition" varchar(20) NOT NULL,
	"price_basis" varchar(10) NOT NULL,
	"min_quantity" integer NOT NULL,
	"reference" varchar(120) NOT NULL,
	"starts_on" date,
	"observed_on" date,
	"ends_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verified_offers_fingerprint_unique" UNIQUE("fingerprint"),
	CONSTRAINT "verified_offer_dates" CHECK (("verified_offers"."starts_on" IS NULL) <> ("verified_offers"."observed_on" IS NULL) AND coalesce("verified_offers"."starts_on", "verified_offers"."observed_on") <= "verified_offers"."ends_on"),
	CONSTRAINT "verified_offer_price_and_condition" CHECK ("verified_offers"."price" > 0 AND "verified_offers"."condition" IN ('regular', 'loyalty')),
	CONSTRAINT "verified_offer_per_unit" CHECK ("verified_offers"."price_basis" = 'per_unit' AND "verified_offers"."min_quantity" = 1)
);
--> statement-breakpoint
ALTER TABLE "receipt_items" ADD COLUMN "product_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "verified_offers" ADD CONSTRAINT "verified_offers_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verified_offers" ADD CONSTRAINT "verified_offers_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verified_offers_ends_on_idx" ON "verified_offers" USING btree ("ends_on");
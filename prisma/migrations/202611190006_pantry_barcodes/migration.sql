ALTER TABLE "households" ADD COLUMN "barcodeProducts" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "pantry_items" ADD COLUMN "barcode" TEXT;

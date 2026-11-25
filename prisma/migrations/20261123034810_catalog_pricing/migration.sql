-- AlterTable
ALTER TABLE `products` ADD COLUMN `discountPercent` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `price` DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX `products_isPublished_price_idx` ON `products`(`isPublished`, `price`);

-- CreateIndex
CREATE INDEX `products_isPublished_discountPercent_idx` ON `products`(`isPublished`, `discountPercent`);

-- CreateIndex
CREATE INDEX `products_isPublished_ratingAverage_idx` ON `products`(`isPublished`, `ratingAverage`);

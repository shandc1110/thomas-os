/**
 * Pure helpers for pushing Thomas available stock to Shopify.
 * Shopify `available` is set to the same total written to products.stock
 * (sum of inventory_balances.available). Presell is not included.
 */

export type ShopifyVariantNode = {
  sku: string | null;
  inventoryItem: { id: string; tracked: boolean } | null;
};

export type ShopifyLocationNode = {
  id: string;
  isActive: boolean;
  fulfillsOnlineOrders: boolean;
};

export type SkuInventoryMatch =
  | { status: "missing" }
  | { status: "untracked" }
  | { status: "tracked"; inventoryItemIds: string[] };

/** 2026-01 replaced ignoreCompareQuantity with changeFromQuantity. */
export function shopifyApiUsesChangeFromQuantity(apiVersion: string): boolean {
  const match = /^(\d{4})-(\d{2})/.exec(apiVersion.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year > 2026 || (year === 2026 && month >= 1);
}

export function shopifyAvailableQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 0;
  return Math.max(0, Math.round(quantity));
}

/** Quote a SKU for Shopify's product variant search. */
export function shopifySkuSearchQuery(sku: string): string {
  const escaped = sku.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `sku:"${escaped}"`;
}

export function toShopifyLocationGid(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("gid://")) return trimmed;
  return `gid://shopify/Location/${trimmed}`;
}

/**
 * Prefer an explicit location, then the first active location that fulfills
 * online orders, then any active location.
 */
export function chooseShopifyLocationId(
  locations: ShopifyLocationNode[],
  envLocation?: string | null,
): string | null {
  if (envLocation?.trim()) return toShopifyLocationGid(envLocation);
  const active = locations.filter((location) => location.isActive);
  const online = active.find((location) => location.fulfillsOnlineOrders);
  return (online ?? active[0])?.id ?? null;
}

/**
 * Shopify SKU search is fuzzy. Keep exact matches, and only fall back to a
 * case-insensitive match when nothing matches exactly.
 */
export function matchSkuInventory(
  nodes: ShopifyVariantNode[],
  sku: string,
): SkuInventoryMatch {
  const wanted = sku.trim();
  if (!wanted) return { status: "missing" };

  const exact = nodes.filter((node) => (node.sku ?? "").trim() === wanted);
  const folded = nodes.filter(
    (node) => (node.sku ?? "").trim().toLowerCase() === wanted.toLowerCase(),
  );
  const matches = exact.length > 0 ? exact : folded;
  if (!matches.length) return { status: "missing" };

  const inventoryItemIds = [
    ...new Set(
      matches
        .filter((node) => node.inventoryItem?.tracked && node.inventoryItem.id)
        .map((node) => node.inventoryItem!.id),
    ),
  ];
  if (!inventoryItemIds.length) return { status: "untracked" };
  return { status: "tracked", inventoryItemIds };
}

export function buildInventorySetQuantitiesInput(input: {
  inventoryItemId: string;
  locationId: string;
  quantity: number;
  apiVersion: string;
  productId?: string | number;
}): Record<string, unknown> {
  const quantityLine: Record<string, unknown> = {
    inventoryItemId: input.inventoryItemId,
    locationId: input.locationId,
    quantity: input.quantity,
  };
  const payload: Record<string, unknown> = {
    name: "available",
    reason: "correction",
    quantities: [quantityLine],
  };
  const productId = input.productId != null ? String(input.productId).trim() : "";
  if (productId) {
    payload.referenceDocumentUri = `gid://thomas-os/Product/${productId}`;
  }
  if (shopifyApiUsesChangeFromQuantity(input.apiVersion)) {
    quantityLine.changeFromQuantity = null;
  } else {
    payload.ignoreCompareQuantity = true;
  }
  return payload;
}

export function isItemNotStockedError(message: string, code?: string | null): boolean {
  if (code === "ITEM_NOT_STOCKED_AT_LOCATION") return true;
  return /not stocked/i.test(message);
}

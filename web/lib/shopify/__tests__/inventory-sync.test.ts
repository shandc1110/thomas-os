import { describe, expect, it } from "vitest";
import {
  buildInventorySetQuantitiesInput,
  chooseShopifyLocationId,
  isItemNotStockedError,
  matchSkuInventory,
  shopifyApiUsesChangeFromQuantity,
  shopifyAvailableQuantity,
  shopifySkuSearchQuery,
  type ShopifyVariantNode,
} from "../inventory-sync";

describe("shopify inventory sync helpers", () => {
  it("uses changeFromQuantity from API 2026-01 onward", () => {
    expect(shopifyApiUsesChangeFromQuantity("2025-01")).toBe(false);
    expect(shopifyApiUsesChangeFromQuantity("2025-10")).toBe(false);
    expect(shopifyApiUsesChangeFromQuantity("2026-01")).toBe(true);
    expect(shopifyApiUsesChangeFromQuantity("2026-04")).toBe(true);
  });

  it("clamps available quantity to a non-negative integer", () => {
    expect(shopifyAvailableQuantity(4.6)).toBe(5);
    expect(shopifyAvailableQuantity(-3)).toBe(0);
    expect(shopifyAvailableQuantity(Number.NaN)).toBe(0);
  });

  it("quotes SKUs for Shopify search", () => {
    expect(shopifySkuSearchQuery('MD "1"')).toBe('sku:"MD \\"1\\""');
  });

  it("prefers the configured location, then an online-fulfilling location", () => {
    const locations = [
      { id: "gid://shopify/Location/1", isActive: true, fulfillsOnlineOrders: false },
      { id: "gid://shopify/Location/2", isActive: true, fulfillsOnlineOrders: true },
    ];
    expect(chooseShopifyLocationId(locations, "99")).toBe("gid://shopify/Location/99");
    expect(chooseShopifyLocationId(locations, "gid://shopify/Location/7")).toBe(
      "gid://shopify/Location/7",
    );
    expect(chooseShopifyLocationId(locations, null)).toBe("gid://shopify/Location/2");
    expect(
      chooseShopifyLocationId(
        [{ id: "gid://shopify/Location/1", isActive: true, fulfillsOnlineOrders: false }],
        "",
      ),
    ).toBe("gid://shopify/Location/1");
  });

  it("keeps exact SKU matches and ignores fuzzy search hits", () => {
    const nodes: ShopifyVariantNode[] = [
      {
        sku: "MD100",
        inventoryItem: { id: "gid://shopify/InventoryItem/1", tracked: true },
      },
      {
        sku: "MD100-EXTRA",
        inventoryItem: { id: "gid://shopify/InventoryItem/2", tracked: true },
      },
    ];
    expect(matchSkuInventory(nodes, "MD100")).toEqual({
      status: "tracked",
      inventoryItemIds: ["gid://shopify/InventoryItem/1"],
    });
  });

  it("falls back to a case-insensitive SKU only when there is no exact match", () => {
    const nodes: ShopifyVariantNode[] = [
      {
        sku: "md100",
        inventoryItem: { id: "gid://shopify/InventoryItem/9", tracked: true },
      },
    ];
    expect(matchSkuInventory(nodes, "MD100").status).toBe("tracked");
  });

  it("skips variants that exist but are not inventory-tracked", () => {
    expect(
      matchSkuInventory(
        [{ sku: "MD100", inventoryItem: { id: "gid://shopify/InventoryItem/1", tracked: false } }],
        "MD100",
      ),
    ).toEqual({ status: "untracked" });
    expect(matchSkuInventory([], "MD100")).toEqual({ status: "missing" });
  });

  it("builds a 2025-01 set payload with ignoreCompareQuantity", () => {
    expect(
      buildInventorySetQuantitiesInput({
        inventoryItemId: "gid://shopify/InventoryItem/1",
        locationId: "gid://shopify/Location/2",
        quantity: 8,
        apiVersion: "2025-01",
        productId: "prod-1",
      }),
    ).toEqual({
      name: "available",
      reason: "correction",
      ignoreCompareQuantity: true,
      referenceDocumentUri: "gid://thomas-os/Product/prod-1",
      quantities: [
        {
          inventoryItemId: "gid://shopify/InventoryItem/1",
          locationId: "gid://shopify/Location/2",
          quantity: 8,
        },
      ],
    });
  });

  it("builds a 2026-01 set payload with changeFromQuantity null", () => {
    const input = buildInventorySetQuantitiesInput({
      inventoryItemId: "gid://shopify/InventoryItem/1",
      locationId: "gid://shopify/Location/2",
      quantity: 8,
      apiVersion: "2026-01",
    });
    expect(input.ignoreCompareQuantity).toBeUndefined();
    expect((input.quantities as { changeFromQuantity: null }[])[0].changeFromQuantity).toBeNull();
  });

  it("recognises an item that is not stocked at the location", () => {
    expect(isItemNotStockedError("The item is not stocked at the location.", null)).toBe(true);
    expect(isItemNotStockedError("Something else", "ITEM_NOT_STOCKED_AT_LOCATION")).toBe(true);
    expect(isItemNotStockedError("Inventory item does not exist.", "INVALID_INVENTORY_ITEM")).toBe(
      false,
    );
  });
});

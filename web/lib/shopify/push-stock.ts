import "server-only";
import { getShopifyConfig } from "./config";
import { shopifyGraphQL } from "./graphql";
import {
  buildInventorySetQuantitiesInput,
  chooseShopifyLocationId,
  isItemNotStockedError,
  matchSkuInventory,
  shopifyAvailableQuantity,
  shopifySkuSearchQuery,
  type ShopifyLocationNode,
  type ShopifyVariantNode,
} from "./inventory-sync";

export type ShopifyStockPushResult =
  | {
      status: "skipped";
      reason: "not_configured" | "missing_sku" | "not_on_shopify" | "not_tracked" | "no_location";
    }
  | {
      status: "updated";
      sku: string;
      quantity: number;
      inventoryItemIds: string[];
      locationId: string;
    }
  | { status: "error"; message: string };

const VARIANT_BY_SKU = `
  query VariantBySku($query: String!) {
    productVariants(first: 25, query: $query) {
      nodes {
        sku
        inventoryItem {
          id
          tracked
        }
      }
    }
  }
`;

const LOCATIONS = `
  query ShopifyLocations {
    locations(first: 20) {
      nodes {
        id
        isActive
        fulfillsOnlineOrders
      }
    }
  }
`;

const SET_QUANTITIES = `
  mutation InventorySet($input: InventorySetQuantitiesInput!) {
    inventorySetQuantities(input: $input) {
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const ACTIVATE = `
  mutation InventoryActivate($inventoryItemId: ID!, $locationId: ID!, $available: Int) {
    inventoryActivate(
      inventoryItemId: $inventoryItemId
      locationId: $locationId
      available: $available
    ) {
      inventoryLevel {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

type VariantQuery = { productVariants: { nodes: ShopifyVariantNode[] } };
type LocationQuery = { locations: { nodes: ShopifyLocationNode[] } };
type SetMutation = {
  inventorySetQuantities: {
    userErrors: { field: string[] | null; message: string; code?: string | null }[];
  };
};
type ActivateMutation = {
  inventoryActivate: {
    inventoryLevel: { id: string } | null;
    userErrors: { field: string[] | null; message: string }[];
  };
};

let cachedLocationId: string | null = null;

export function isShopifyConfigured(): boolean {
  const store = process.env.SHOPIFY_STORE?.trim();
  const clientCreds = Boolean(
    process.env.SHOPIFY_CLIENT_ID?.trim() && process.env.SHOPIFY_CLIENT_SECRET?.trim(),
  );
  const legacy = Boolean(process.env.SHOPIFY_ADMIN_TOKEN?.trim());
  return Boolean(store && (clientCreds || legacy));
}

async function resolveLocationId(): Promise<string | null> {
  if (cachedLocationId) return cachedLocationId;
  const data = await shopifyGraphQL<LocationQuery>(LOCATIONS);
  const locationId = chooseShopifyLocationId(
    data.locations.nodes,
    process.env.SHOPIFY_LOCATION_ID,
  );
  cachedLocationId = locationId;
  return locationId;
}

async function activateAtLocation(
  inventoryItemId: string,
  locationId: string,
  quantity: number,
): Promise<void> {
  const data = await shopifyGraphQL<ActivateMutation>(ACTIVATE, {
    inventoryItemId,
    locationId,
    available: quantity,
  });
  const errors = data.inventoryActivate.userErrors;
  if (errors.length) {
    throw new Error(errors.map((error) => error.message).join("; "));
  }
}

async function setAvailable(input: {
  inventoryItemId: string;
  locationId: string;
  quantity: number;
  apiVersion: string;
  productId?: string | number;
}): Promise<void> {
  const data = await shopifyGraphQL<SetMutation>(SET_QUANTITIES, {
    input: buildInventorySetQuantitiesInput(input),
  });
  const errors = data.inventorySetQuantities.userErrors;
  if (!errors.length) return;
  if (errors.every((error) => isItemNotStockedError(error.message, error.code))) {
    await activateAtLocation(input.inventoryItemId, input.locationId, input.quantity);
    return;
  }
  throw new Error(errors.map((error) => error.message).join("; "));
}

/**
 * Set Shopify available stock to the Thomas available total.
 * Never throws — ledger writes must succeed even when Shopify is down or the SKU is absent.
 */
export async function pushAvailableStockToShopify(input: {
  sku: string | null | undefined;
  quantity: number;
  productId?: string | number;
}): Promise<ShopifyStockPushResult> {
  const sku = input.sku?.trim() ?? "";
  if (!sku) return { status: "skipped", reason: "missing_sku" };
  if (!isShopifyConfigured()) return { status: "skipped", reason: "not_configured" };

  try {
    const quantity = shopifyAvailableQuantity(input.quantity);
    const locationId = await resolveLocationId();
    if (!locationId) {
      console.error(`[shopify] stock push skipped for ${sku}: no active location. Set SHOPIFY_LOCATION_ID.`);
      return { status: "skipped", reason: "no_location" };
    }

    const found = await shopifyGraphQL<VariantQuery>(VARIANT_BY_SKU, {
      query: shopifySkuSearchQuery(sku),
    });
    const match = matchSkuInventory(found.productVariants.nodes, sku);
    if (match.status === "missing") return { status: "skipped", reason: "not_on_shopify" };
    if (match.status === "untracked") return { status: "skipped", reason: "not_tracked" };

    const inventoryItemId = match.inventoryItemIds[0];
    if (match.inventoryItemIds.length > 1) {
      console.warn(
        `[shopify] SKU ${sku} matches ${match.inventoryItemIds.length} tracked variants; updating ${inventoryItemId} only.`,
      );
    }

    const { apiVersion } = getShopifyConfig();
    await setAvailable({
      inventoryItemId,
      locationId,
      quantity,
      apiVersion,
      productId: input.productId,
    });

    console.info(
      `[shopify] stock ${sku} available=${quantity} location=${locationId} item=${inventoryItemId}`,
    );
    return {
      status: "updated",
      sku,
      quantity,
      inventoryItemIds: [inventoryItemId],
      locationId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Shopify stock push failed.";
    console.error(`[shopify] stock push failed for ${sku}:`, message);
    return { status: "error", message };
  }
}

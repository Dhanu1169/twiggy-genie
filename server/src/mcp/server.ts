import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { DbAdapter } from '../db/database.js';
import { authenticateBearer } from '../services/auth.js';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getOrderHistoryAndPreferences,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../services/commerce.js';
import { User } from '../types.js';

const DishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  delivery_eta_minutes: z.number(),
  rating: z.number(),
});

const CartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  rating: z.number(),
});

const CartOutputSchema = z.object({
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  restaurant_is_open: z.boolean().nullable(),
  city: z.string(),
  delivery_address: z.string(),
  items: z.array(CartItemSchema),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  total: z.number(),
  estimated_eta_minutes: z.number().nullable(),
  user_budget: z.number(),
  exceeds_profile_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
});

function toolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function toolError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            error: true,
            code: err.code,
            message: err.message,
            ...(err.details || {}),
          }),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected MCP tool error';
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: true, code: 'INTERNAL_ERROR', message }),
      },
    ],
  };
}

export function createUserMcpServer(db: DbAdapter, user: User): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search restaurants in the user city with optional filters for cuisine, dish/restaurant query, max price, rating, spice level, and delivery ETA (prep_minutes + travel time). Results automatically highlight safe dishes matching the user diet and allergen profile.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        query: z.string().optional().describe('Search text for restaurant name, cuisine, or dish name'),
        cuisine: z.string().optional().describe('Cuisine filter e.g. South Indian, North Indian, Chinese, Biryani, Seafood, Street Food, Healthy, Desserts'),
        veg_only: z.boolean().optional().describe('If true, require vegetarian dishes only'),
        max_price: z.number().optional().describe('Maximum dish price in INR'),
        min_rating: z.number().optional().describe('Minimum restaurant rating (0-5)'),
        max_eta_minutes: z.number().optional().describe('Maximum delivery ETA in minutes'),
        spice_level_min: z.number().min(0).max(5).optional().describe('Minimum dish spice level (0-5)'),
        spice_level_max: z.number().min(0).max(5).optional().describe('Maximum dish spice level (0-5)'),
        include_closed: z.boolean().optional().describe('Include closed restaurants in results (default true, ranked below open ones)'),
        limit: z.number().min(1).max(30).optional().describe('Maximum restaurants to return (default 10)'),
      },
      outputSchema: {
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            rating: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            can_order: z.boolean(),
            price_band: z.number(),
            distance_km: z.number(),
            travel_minutes: z.number(),
            estimated_min_eta_minutes: z.number(),
            matching_safe_dishes_count: z.number(),
            sample_matching_dishes: z.array(DishSummarySchema),
          })
        ),
        total_found: z.number(),
        suggestion_note: z.string().nullable().optional(),
        user_context: z.object({
          city: z.string(),
          diet: z.string(),
          allergens: z.array(z.string()),
          budget: z.number(),
        }),
      },
    },
    async (args) => {
      try {
        const res = await searchRestaurants(db, user, args);
        return toolSuccess(res as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Fetch full or filtered menu for a restaurant by ID (e.g. R001) or name, including per-dish delivery ETA, diet compatibility, and allergen safety flags.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant ID (e.g. R001) or restaurant name'),
        query: z.string().optional().describe('Filter dishes by name'),
        max_price: z.number().optional().describe('Filter dishes with price <= max_price'),
        max_eta_minutes: z.number().optional().describe('Filter dishes with delivery_eta_minutes <= max_eta_minutes'),
        min_spice: z.number().min(0).max(5).optional(),
        max_spice: z.number().min(0).max(5).optional(),
        safe_only: z.boolean().optional().describe('If true, return only dishes matching user diet and allergen constraints'),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          can_order: z.boolean(),
          price_band: z.number(),
          distance_km: z.number(),
          travel_minutes: z.number(),
        }),
        dishes: z.array(
          z.object({
            id: z.string(),
            restaurant_id: z.string(),
            name: z.string(),
            veg_type: z.enum(['veg', 'egg', 'nonveg']),
            jain_friendly: z.boolean(),
            spice_level: z.number(),
            allergens: z.array(z.string()),
            price: z.number(),
            prep_minutes: z.number(),
            delivery_eta_minutes: z.number(),
            rating: z.number(),
            safe_for_user: z.boolean(),
            diet_ok: z.boolean(),
            allergen_safe: z.boolean(),
            blocked_reasons: z.array(z.string()),
          })
        ),
        safe_dish_count: z.number(),
        total_dish_count: z.number(),
      },
    },
    async (args) => {
      try {
        const res = await getMenu(db, user, args.restaurant_id, args);
        return toolSuccess(res as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish by dish_id (e.g. D0001) to the authenticated user cart. Enforces closed-restaurant, city-match, diet, and allergen guardrails in code before modifying the cart.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID (e.g. D0001)'),
        quantity: z.number().int().min(1).max(50).optional().describe('Quantity to add (default 1)'),
        replace_cart: z
          .boolean()
          .optional()
          .describe('Set true to clear items from another restaurant and start a fresh cart'),
      },
      outputSchema: {
        added_item: z.object({
          dish_id: z.string(),
          name: z.string(),
          quantity: z.number(),
          unit_price: z.number(),
          line_total: z.number(),
        }),
        cart: CartOutputSchema,
      },
    },
    async (args) => {
      try {
        const res = await addToCart(db, user, args);
        return toolSuccess(res as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'update_cart_item',
    {
      title: 'Update Cart Item Quantity',
      description:
        'Set the exact quantity of a dish already in the cart (or pass quantity=0 to remove it). Useful for multi-turn cart edits.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID in the cart'),
        quantity: z.number().int().min(0).max(50).describe('New quantity (0 removes the item)'),
      },
      outputSchema: CartOutputSchema.shape,
    },
    async (args) => {
      try {
        const cart = await updateCartItem(db, user, args);
        return toolSuccess(cart as unknown as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'Inspect the authenticated user current cart, itemized total, ETA, and budget flags.',
      inputSchema: {},
      outputSchema: CartOutputSchema.shape,
    },
    async () => {
      try {
        const cart = await viewCart(db, user);
        return toolSuccess(cart as unknown as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'clear_cart',
    {
      title: 'Clear Cart',
      description: 'Remove all items from the authenticated user current cart.',
      inputSchema: {},
      outputSchema: CartOutputSchema.shape,
    },
    async () => {
      try {
        const cart = await clearCart(db, user);
        return toolSuccess(cart as unknown as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate cart safety and generate a short-lived confirmation_id required before place_order can execute. Flags high-value orders above ₹2,000.',
      inputSchema: {
        notes: z.string().optional().describe('Optional delivery or cooking note'),
      },
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        city: z.string(),
        delivery_address: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        total: z.number(),
        estimated_eta_minutes: z.number().nullable(),
        user_budget: z.number(),
        exceeds_profile_budget: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        confirmation_message: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await previewOrder(db, user, args);
        return toolSuccess(res as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmation_id from preview_order. Orders above ₹2,000 additionally require confirm_high_value=true after explicit user re-confirmation.',
      inputSchema: {
        confirmation_id: z.string().describe('Confirmation ID returned by preview_order'),
        confirm_high_value: z
          .boolean()
          .optional()
          .describe('Must be true when order total exceeds ₹2,000 after asking user again'),
      },
      outputSchema: {
        id: z.string(),
        user_id: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        city: z.string(),
        delivery_address: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        total: z.number(),
        estimated_eta_minutes: z.number(),
        status: z.string(),
        notes: z.string().nullable(),
        placed_at: z.string(),
        updated_at: z.string(),
        timeline: z.array(
          z.object({
            status: z.string(),
            timestamp: z.string(),
            note: z.string(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const order = await placeOrder(db, user, args);
        return toolSuccess(order as unknown as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description:
        'Track live status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) and remaining ETA for an order or the latest active order.',
      inputSchema: {
        order_id: z.string().optional().describe('Order ID (defaults to most recent order if omitted)'),
      },
      outputSchema: {
        id: z.string(),
        user_id: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        city: z.string(),
        delivery_address: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        total: z.number(),
        estimated_eta_minutes: z.number(),
        eta_remaining_minutes: z.number(),
        cancellable: z.boolean(),
        status: z.string(),
        notes: z.string().nullable(),
        placed_at: z.string(),
        updated_at: z.string(),
        timeline: z.array(
          z.object({
            status: z.string(),
            timestamp: z.string(),
            note: z.string(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const tracked = await trackOrder(db, user, args.order_id);
        return toolSuccess(tracked as unknown as Record<string, unknown>);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description:
        'Cancel an active order owned by the user (permitted during PLACED, ACCEPTED, or PREPARING stages).',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
      outputSchema: {
        id: z.string(),
        status: z.string(),
        restaurant_name: z.string(),
        total: z.number(),
        updated_at: z.string(),
        timeline: z.array(
          z.object({
            status: z.string(),
            timestamp: z.string(),
            note: z.string(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const cancelled = await cancelOrder(db, user, args.order_id, args.reason);
        return toolSuccess({
          id: cancelled.id,
          status: cancelled.status,
          restaurant_name: cancelled.restaurant_name,
          total: cancelled.total,
          updated_at: cancelled.updated_at,
          timeline: cancelled.timeline,
        });
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'get_order_history',
    {
      title: 'Get Order History and Preferences',
      description:
        'Retrieve the user past orders, favorite restaurants, and usual dishes to personalize recommendations.',
      inputSchema: {},
      outputSchema: {
        usual_summary: z.string().nullable(),
        favorite_dishes: z.array(
          z.object({
            dish_id: z.string(),
            name: z.string(),
            restaurant_id: z.string(),
            restaurant_name: z.string(),
            count: z.number(),
            last_price: z.number(),
          })
        ),
        favorite_restaurants: z.array(
          z.object({
            restaurant_id: z.string(),
            restaurant_name: z.string(),
            count: z.number(),
          })
        ),
        recent_orders: z.array(
          z.object({
            id: z.string(),
            restaurant_id: z.string(),
            restaurant_name: z.string(),
            total: z.number(),
            status: z.string(),
            placed_at: z.string(),
          })
        ),
      },
    },
    async () => {
      try {
        const hist = await getOrderHistoryAndPreferences(db, user);
        return toolSuccess({
          usual_summary: hist.usual_summary,
          favorite_dishes: hist.favorite_dishes,
          favorite_restaurants: hist.favorite_restaurants,
          recent_orders: hist.recent_orders.map((o) => ({
            id: o.id,
            restaurant_id: o.restaurant_id,
            restaurant_name: o.restaurant_name,
            total: o.total,
            status: o.status,
            placed_at: o.placed_at,
          })),
        });
      } catch (err) {
        return toolError(err);
      }
    }
  );

  return server;
}

export function mountMcpEndpoint(app: Express, db: DbAdapter): void {
  const handleMcp = async (req: Request, res: Response) => {
    const user = await authenticateBearer(db, req.headers.authorization);
    if (!user) {
      res
        .status(401)
        .setHeader('WWW-Authenticate', 'Bearer realm="twiggy-mcp"')
        .json({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message:
              'Unauthorized: Provide a valid Authorization: Bearer <token> header (obtainable via POST /api/eval/token or /api/auth/login).',
          },
          id: null,
        });
      return;
    }

    if (req.method === 'GET') {
      res.status(405).setHeader('Allow', 'POST').json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Stateless Streamable HTTP MCP endpoint expects POST requests.',
        },
        id: null,
      });
      return;
    }

    // Ensure raw HTTP JSON-RPC clients that only send Accept: application/json or */*
    // do not get 406 rejected when enableJsonResponse is true.
    const accept = String(req.headers.accept || '');
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    const mcpServer = createUserMcpServer(db, user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      mcpServer.close().catch(() => {});
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  };

  app.post('/mcp', handleMcp);
  app.get('/mcp', handleMcp);
  app.delete('/mcp', handleMcp);
}

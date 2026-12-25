import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { runGenieTurn } from '../agent/genie.js';
import { resolveLlmConfig } from '../agent/llm.js';
import { DbAdapter } from '../db/database.js';
import {
  authenticateBearer,
  createEvalUserAndToken,
  loginUser,
  registerUser,
  toPublicUser,
  updateUserProfile,
} from '../services/auth.js';
import {
  CommerceError,
  addGroupOrderItem,
  addToCart,
  cancelOrder,
  clearCart,
  createGroupOrder,
  getContextualSuggestions,
  getGroupOrder,
  getMenu,
  importGroupOrderToHostCart,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../services/commerce.js';
import { getCityAnchor } from '../services/geo.js';
import { advanceOrderManually, orderEvents } from '../services/simulator.js';
import { User } from '../types.js';

interface AuthedRequest extends Request {
  user?: User;
  bearerToken?: string;
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({
      error: true,
      code: err.code,
      message: err.message,
      ...(err.details || {}),
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: true,
      code: 'VALIDATION_ERROR',
      message: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; '),
    });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Internal server error';
  if (msg === 'EMAIL_EXISTS') {
    res.status(409).json({ error: true, code: 'EMAIL_EXISTS', message: 'Email already registered.' });
    return;
  }
  if (msg === 'INVALID_CREDENTIALS') {
    res.status(401).json({ error: true, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    return;
  }
  if (msg === 'ORDER_NOT_FOUND') {
    res.status(404).json({ error: true, code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    return;
  }
  res.status(500).json({ error: true, code: 'INTERNAL_ERROR', message: msg });
}

export function mountApiRoutes(
  app: Express,
  db: DbAdapter,
  getBaseUrl: () => string
): void {
  const requireAuth = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const tokenHeader =
      req.headers.authorization ||
      (typeof req.query.token === 'string' ? `Bearer ${req.query.token}` : undefined);
    const user = await authenticateBearer(db, tokenHeader);
    if (!user) {
      res.status(401).json({
        error: true,
        code: 'UNAUTHORIZED',
        message: 'Authentication required. Pass Authorization: Bearer <token>.',
      });
      return;
    }
    req.user = user;
    req.bearerToken = tokenHeader!.replace(/^Bearer\s+/i, '').trim();
    next();
  };

  app.get('/api/health', async (_req, res) => {
    try {
      const rCount = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM restaurants');
      const dCount = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM dishes');
      const llm = resolveLlmConfig();
      res.json({
        ok: true,
        restaurants: Number(rCount?.cnt || 0),
        dishes: Number(dCount?.cnt || 0),
        llmConfigured: Boolean(llm),
        llmProvider: llm?.provider || null,
        llmModel: llm?.model || null,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Contract endpoint for automated evaluator tests
  app.post('/api/eval/token', async (req, res) => {
    try {
      const schema = z.object({
        diet: z.string().nullable().optional(),
        allergens: z.union([z.array(z.string()), z.string()]).nullable().optional(),
        city: z.string().nullable().optional(),
        budget: z.coerce.number().nullable().optional(),
        address: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
      });
      const parsed = schema.parse(req.body || {});
      const normalizedAllergens = Array.isArray(parsed.allergens)
        ? parsed.allergens
        : typeof parsed.allergens === 'string' && parsed.allergens.trim()
          ? parsed.allergens.split(',').map((s) => s.trim())
          : undefined;
      const result = await createEvalUserAndToken(db, {
        diet: parsed.diet ?? undefined,
        allergens: normalizedAllergens,
        city: parsed.city ?? undefined,
        budget: parsed.budget ?? undefined,
        address: parsed.address ?? undefined,
        name: parsed.name ?? undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(4),
        city: z.string().optional(),
        address: z.string().optional(),
        diet: z.string().optional(),
        allergens: z.array(z.string()).optional(),
        default_budget: z.number().optional(),
      });
      const data = schema.parse(req.body);
      const out = await registerUser(db, data);
      res.status(201).json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
      });
      const data = schema.parse(req.body);
      const out = await loginUser(db, data.email, data.password);
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    try {
      if (req.bearerToken) {
        await db.run('DELETE FROM auth_tokens WHERE token = ?', [req.bearerToken]);
      }
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.user!) });
  });

  app.patch('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1).optional(),
        city: z.string().optional(),
        address: z.string().min(2).optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
        diet: z.string().optional(),
        allergens: z.array(z.string()).optional(),
        default_budget: z.number().min(50).max(50000).optional(),
      });
      const updates = schema.parse(req.body || {});
      const user = await updateUserProfile(db, req.user!, updates);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Restaurants & Menus (works authenticated; also supports guest browsing by city)
  app.get('/api/restaurants', async (req: AuthedRequest, res) => {
    try {
      let user = await authenticateBearer(db, req.headers.authorization);
      if (!user) {
        const anchor = getCityAnchor(typeof req.query.city === 'string' ? req.query.city : 'Bengaluru');
        user = {
          id: 'guest',
          name: 'Guest',
          email: 'guest@twiggy.local',
          password_hash: null,
          city: anchor.city,
          address: anchor.defaultAddress,
          lat: anchor.lat,
          lng: anchor.lng,
          diet: 'nonveg',
          allergens: [],
          default_budget: 1000,
          is_eval: false,
          created_at: new Date().toISOString(),
        };
      }
      const result = await searchRestaurants(db, user, {
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
        veg_only: req.query.veg_only === 'true',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
        max_eta_minutes: req.query.max_eta ? Number(req.query.max_eta) : undefined,
        spice_level_min: req.query.spice_min ? Number(req.query.spice_min) : undefined,
        include_closed: req.query.include_closed !== 'false',
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/restaurants/:id/menu', async (req, res) => {
    try {
      let user = await authenticateBearer(db, req.headers.authorization);
      if (!user) {
        const anchor = getCityAnchor('Bengaluru');
        user = {
          id: 'guest',
          name: 'Guest',
          email: 'guest@twiggy.local',
          password_hash: null,
          city: anchor.city,
          address: anchor.defaultAddress,
          lat: anchor.lat,
          lng: anchor.lng,
          diet: 'nonveg',
          allergens: [],
          default_budget: 1000,
          is_eval: false,
          created_at: new Date().toISOString(),
        };
      }
      const result = await getMenu(db, user, String(req.params.id), {
        safe_only: req.query.safe_only === 'true',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Cart endpoints
  app.get('/api/cart', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await viewCart(db, req.user!));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/cart/items', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const schema = z.object({
        dish_id: z.string(),
        quantity: z.number().int().min(1).max(50).optional(),
        replace_cart: z.boolean().optional(),
      });
      const body = schema.parse(req.body);
      res.json(await addToCart(db, req.user!, body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/cart/items/:dishId', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const schema = z.object({ quantity: z.number().int().min(0).max(50) });
      const body = schema.parse(req.body);
      res.json(await updateCartItem(db, req.user!, { dish_id: String(req.params.dishId), quantity: body.quantity }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/cart', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await clearCart(db, req.user!));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Orders & Simulator endpoints
  app.post('/api/orders/preview', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;
      res.json(await previewOrder(db, req.user!, { notes }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/orders', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const schema = z.object({
        confirmation_id: z.string().min(1),
        confirm_high_value: z.boolean().optional(),
      });
      const body = schema.parse(req.body || {});
      res.status(201).json(await placeOrder(db, req.user!, body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/orders', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orders = await listUserOrders(db, req.user!);
      res.json({ orders });
    } catch (err) {
      handleError(res, err);
    }
  });

  // G3: Live order tracking pushed over SSE
  app.get('/api/orders/stream', requireAuth, (req: AuthedRequest, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const userId = req.user!.id;
    res.write(`data: ${JSON.stringify({ type: 'connected', userId })}\n\n`);

    const handler = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    orderEvents.on(`user:${userId}`, handler);

    const ping = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(ping);
      orderEvents.off(`user:${userId}`, handler);
    });
  });

  app.get('/api/orders/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await trackOrder(db, req.user!, String(req.params.id)));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/orders/:id/advance', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await advanceOrderManually(db, req.user!.id, String(req.params.id)));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      res.json(await cancelOrder(db, req.user!, String(req.params.id), reason));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Context & Preference Memory (G2 + Time/Weather bonus)
  app.get('/api/context', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await getContextualSuggestions(db, req.user!));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Chat sessions & Genie streaming endpoint
  app.get('/api/chat/sessions', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const rows = await db.all<{
        id: string;
        title: string;
        messages_json: string;
        updated_at: string;
      }>(
        'SELECT id, title, messages_json, updated_at FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20',
        [req.user!.id]
      );
      res.json({
        sessions: rows.map((r) => ({
          id: r.id,
          title: r.title,
          messages: JSON.parse(r.messages_json || '[]'),
          updated_at: r.updated_at,
        })),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/chat', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      message: z.string().min(1),
      sessionId: z.string().optional(),
      history: z
        .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
        .optional(),
      stream: z.boolean().optional(),
      llm: z
        .object({
          provider: z.string().optional(),
          apiKey: z.string().optional(),
          model: z.string().optional(),
        })
        .optional(),
    });

    let body: z.infer<typeof schema>;
    try {
      body = schema.parse(req.body || {});
    } catch (err) {
      handleError(res, err);
      return;
    }

    const wantStream = body.stream !== false && req.query.stream !== 'false';
    const sessionId = body.sessionId || `chat_${crypto.randomUUID()}`;
    const mcpUrl = `${getBaseUrl()}/mcp`;

    if (!wantStream) {
      try {
        const result = await runGenieTurn({
          db,
          user: req.user!,
          bearerToken: req.bearerToken!,
          mcpUrl,
          sessionId,
          userMessage: body.message,
          history: body.history,
          llmOverride: body.llm,
        });
        res.json({ sessionId, ...result });
      } catch (err) {
        handleError(res, err);
      }
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        ac.abort();
      }
    });

    const sendEvent = (event: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    sendEvent({ type: 'session', sessionId });

    try {
      await runGenieTurn({
        db,
        user: req.user!,
        bearerToken: req.bearerToken!,
        mcpUrl,
        sessionId,
        userMessage: body.message,
        history: body.history,
        llmOverride: body.llm,
        signal: ac.signal,
        interactive: true,
        onEvent: (ev) => sendEvent(ev),
      });
    } catch (err) {
      if (!ac.signal.aborted) {
        sendEvent({
          type: 'error',
          message: err instanceof Error ? err.message : 'Genie encountered an error',
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Bonus: Group Orders via Shared Link
  app.post('/api/group-orders', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const schema = z.object({ restaurant_id: z.string().min(1) });
      const body = schema.parse(req.body);
      const group = await createGroupOrder(db, req.user!, body.restaurant_id);
      res.status(201).json(group);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/group-orders/:code', async (req, res) => {
    try {
      const group = await getGroupOrder(db, String(req.params.code));
      const guestUser: User = {
        id: 'group_guest',
        name: 'Friend',
        email: 'friend@twiggy.local',
        password_hash: null,
        city: group.city,
        address: group.city,
        lat: getCityAnchor(group.city).lat,
        lng: getCityAnchor(group.city).lng,
        diet: 'nonveg',
        allergens: [],
        default_budget: 2000,
        is_eval: false,
        created_at: new Date().toISOString(),
      };
      const menu = await getMenu(db, guestUser, group.restaurant_id);
      res.json({ group, menu: menu.dishes, restaurant: menu.restaurant });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/group-orders/:code/items', async (req, res) => {
    try {
      const schema = z.object({
        participant_name: z.string().min(1),
        participant_allergens: z.array(z.string()).optional(),
        dish_id: z.string().min(1),
        quantity: z.number().int().min(1).max(20).optional(),
      });
      const body = schema.parse(req.body);
      const group = await addGroupOrderItem(db, String(req.params.code), body);
      res.status(201).json(group);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/group-orders/:code/import', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const out = await importGroupOrderToHostCart(db, req.user!, String(req.params.code));
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });
}

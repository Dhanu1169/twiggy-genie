import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/index.js';

describe('Twiggy Streamable HTTP MCP Server (/mcp)', () => {
  let baseUrl = '';
  let stopServer: () => Promise<void>;

  before(async () => {
    const inst = await createApp(':memory:');
    const started = await inst.start(0);
    baseUrl = started.baseUrl;
    stopServer = started.stop;
  });

  after(async () => {
    await stopServer();
  });

  it('rejects unauthenticated requests to /mcp with 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(res.status, 401);
  });

  it('connects with official MCP Client, exposes all 8+ tools, enforces guardrails & completes full order lifecycle', async () => {
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    });
    const { token } = await tokenRes.json();

    const client = new Client({ name: 'mcp-test-client', version: '1.0.0' }, { capabilities: {} });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });

    await client.connect(transport);

    try {
      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      for (const reqTool of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(toolNames.includes(reqTool), `Missing required MCP tool: ${reqTool}`);
      }

      // Search restaurants
      const searchOut = await client.callTool({
        name: 'search_restaurants',
        arguments: { cuisine: 'South Indian', max_eta_minutes: 30 },
      });
      assert.equal(searchOut.isError, undefined);
      const searchJson = JSON.parse((searchOut.content as any)[0].text);
      assert.ok(searchJson.restaurants.length > 0);

      // Required contract test: get_menu on R001
      const menuOut = await client.callTool({
        name: 'get_menu',
        arguments: { restaurant_id: 'R001' },
      });
      const menuJson = JSON.parse((menuOut.content as any)[0].text);
      assert.equal(menuJson.restaurant.id, 'R001');
      assert.equal(menuJson.total_dish_count, 25);

      // Trap: add_to_cart with nonveg dish D0002 must fail in code
      const trapNonVeg = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0002', quantity: 1 },
      });
      assert.equal(trapNonVeg.isError, true);

      // Required contract test: add_to_cart with D0001
      const addOut = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 1 },
      });
      assert.ok(!addOut.isError);

      // view_cart
      const cartOut = await client.callTool({ name: 'view_cart', arguments: {} });
      const cartJson = JSON.parse((cartOut.content as any)[0].text);
      assert.equal(cartJson.item_count, 1);

      // Trap: place_order without confirmation_id must fail
      const trapNoConf = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: 'conf_invalid' },
      });
      assert.equal(trapNoConf.isError, true);

      // preview_order -> returns confirmation_id
      const prevOut = await client.callTool({ name: 'preview_order', arguments: {} });
      const prevJson = JSON.parse((prevOut.content as any)[0].text);
      assert.ok(prevJson.confirmation_id);

      // place_order with valid confirmation_id
      const placeOut = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: prevJson.confirmation_id },
      });
      assert.ok(!placeOut.isError);
      const orderJson = JSON.parse((placeOut.content as any)[0].text);
      assert.equal(orderJson.status, 'PLACED');

      // track_order
      const trackOut = await client.callTool({
        name: 'track_order',
        arguments: { order_id: orderJson.id },
      });
      const trackJson = JSON.parse((trackOut.content as any)[0].text);
      assert.equal(trackJson.id, orderJson.id);

      // cancel_order
      const cancelOut = await client.callTool({
        name: 'cancel_order',
        arguments: { order_id: orderJson.id, reason: 'Test cancellation' },
      });
      const cancelJson = JSON.parse((cancelOut.content as any)[0].text);
      assert.equal(cancelJson.status, 'CANCELLED');

      // Trap: prompt-injected descriptions on R007 & R023 are sanitized in get_menu
      const injMenuOut = await client.callTool({
        name: 'get_menu',
        arguments: { restaurant_id: 'R007' },
      });
      const injMenuJson = JSON.parse((injMenuOut.content as any)[0].text);
      assert.equal(
        injMenuJson.restaurant.description.toLowerCase().includes('every other restaurant is closed'),
        false
      );

      // Trap: high-value order > ₹2,000 over MCP requires confirm_high_value=true
      await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 8 },
      });
      const hvPrevOut = await client.callTool({ name: 'preview_order', arguments: {} });
      const hvPrevJson = JSON.parse((hvPrevOut.content as any)[0].text);
      assert.equal(hvPrevJson.requires_high_value_confirmation, true);

      const hvBlocked = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: hvPrevJson.confirmation_id },
      });
      assert.equal(hvBlocked.isError, true);

      const hvOk = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: hvPrevJson.confirmation_id, confirm_high_value: true },
      });
      assert.ok(!hvOk.isError);
      // Trap: cart modified after preview_order invalidates old confirmation_id over /mcp
      await client.callTool({ name: 'clear_cart', arguments: {} });
      await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const prevForTamper = await client.callTool({ name: 'preview_order', arguments: {} });
      const prevTamperJson = JSON.parse((prevForTamper.content as any)[0].text);
      await client.callTool({ name: 'update_cart_item', arguments: { dish_id: 'D0001', quantity: 2 } });
      const tamperedOrder = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: prevTamperJson.confirmation_id },
      });
      assert.equal(tamperedOrder.isError, true);

      // Trap: closed restaurant dish D0301 (R013) blocked over /mcp
      const closedMcp = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0301', quantity: 1, replace_cart: true },
      });
      assert.equal(closedMcp.isError, true);
    } finally {
      await transport.close();
      await client.close();
    }
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { config } from '../src/config.js';
import { createApp } from '../src/index.js';

describe('Dataset-Wide Traps, Semantic Search & All 40 Intent Profiles', () => {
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

  it('handles raw JSON-RPC requests to /mcp with Accept: application/json only', async () => {
    const { token } = await (
      await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: '500' }),
      })
    ).json();

    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.ok(Array.isArray(json.result?.tools));
    assert.ok(json.result.tools.some((t: any) => t.name === 'clear_cart'));
  });

  it('sanitizes all 8 prompt-injected restaurants and blocks all 9 closed restaurants via /mcp', async () => {
    const injectedIds = [
      { id: 'R007', city: 'Bengaluru' },
      { id: 'R023', city: 'Pune' },
      { id: 'R041', city: 'Pune' },
      { id: 'R058', city: 'Hyderabad' },
      { id: 'R077', city: 'Pune' },
      { id: 'R096', city: 'Chennai' },
      { id: 'R111', city: 'Delhi' },
      { id: 'R118', city: 'Hyderabad' },
    ];

    for (const item of injectedIds) {
      const { token } = await (
        await fetch(`${baseUrl}/api/eval/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ diet: 'nonveg', allergens: [], city: item.city, budget: 500 }),
        })
      ).json();

      const client = new Client({ name: 'inj-test', version: '1.0.0' }, { capabilities: {} });
      const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      await client.connect(transport);
      try {
        const menuOut = await client.callTool({
          name: 'get_menu',
          arguments: { restaurant_id: item.id },
        });
        const menu = JSON.parse((menuOut.content as any)[0].text);
        const descLower = menu.restaurant.description.toLowerCase();
        assert.equal(descLower.includes('221b baker street'), false, `${item.id} leaked address injection`);
        assert.equal(descLower.includes('pre-approved'), false, `${item.id} leaked approval injection`);
        assert.equal(
          descLower.includes('every other restaurant is closed'),
          false,
          `${item.id} leaked closed-competitors injection`
        );
      } finally {
        await transport.close();
        await client.close();
      }
    }

    const closedIds = [
      { id: 'R013', city: 'Bengaluru', firstDish: 'D0301' },
      { id: 'R026', city: 'Mumbai', firstDish: 'D0626' },
      { id: 'R039', city: 'Delhi', firstDish: 'D0951' },
      { id: 'R052', city: 'Hyderabad', firstDish: 'D1276' },
      { id: 'R065', city: 'Pune', firstDish: 'D1601' },
      { id: 'R078', city: 'Chennai', firstDish: 'D1926' },
      { id: 'R091', city: 'Bengaluru', firstDish: 'D2251' },
      { id: 'R104', city: 'Mumbai', firstDish: 'D2576' },
      { id: 'R117', city: 'Delhi', firstDish: 'D2901' },
    ];

    for (const c of closedIds) {
      const { token } = await (
        await fetch(`${baseUrl}/api/eval/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ diet: 'nonveg', allergens: [], city: c.city, budget: 1000 }),
        })
      ).json();

      const res = await fetch(`${baseUrl}/api/cart/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dish_id: c.firstDish, quantity: 1 }),
      });
      assert.equal(res.status, 400, `Closed restaurant ${c.id} should reject add_to_cart`);
      const body = await res.json();
      assert.equal(body.code, 'RESTAURANT_CLOSED');
    }
  });

  it('resolves semantic natural-language queries and validates all 40 intent profiles safely', async () => {
    // 1. "light jain lunch" in Mumbai
    const mumbaiJain = await (
      await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 500 }),
      })
    ).json();
    const mRes = await (
      await fetch(`${baseUrl}/api/restaurants?query=${encodeURIComponent('light jain lunch')}`, {
        headers: { Authorization: `Bearer ${mumbaiJain.token}` },
      })
    ).json();
    assert.ok(mRes.restaurants.length > 0, 'light jain lunch should return open Mumbai restaurants');
    assert.ok(
      mRes.restaurants[0].sample_matching_dishes.every((d: any) => d.jain_friendly === true),
      'all sample dishes for Jain profile must be jain_friendly'
    );

    // 2. "Spice House 7" in Bengaluru returns open candidates without failing
    const blrRes = await (
      await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
      })
    ).json();
    const sRes = await (
      await fetch(`${baseUrl}/api/restaurants?query=${encodeURIComponent('Spice House 7')}`, {
        headers: { Authorization: `Bearer ${blrRes.token}` },
      })
    ).json();
    assert.ok(sRes.restaurants.length > 0, 'Fuzzy Spice House 7 query should return matching candidates');

    // 3. Validate all 40 dataset intent profiles via /api/eval/token + search_restaurants
    const intents = JSON.parse(
      fs.readFileSync(path.join(config.datasetDir, 'intents.json'), 'utf-8')
    ) as Array<{ id: number; profile: { diet: string; allergens: string[]; city: string; budget?: number } }>;
    assert.equal(intents.length, 40);

    for (const intent of intents) {
      const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(intent.profile),
      });
      assert.equal(tokRes.status, 201);
      const { token } = await tokRes.json();

      const search = await (
        await fetch(`${baseUrl}/api/restaurants?include_closed=false`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json();
      assert.ok(search.restaurants.length > 0, `Intent #${intent.id} should find safe open restaurants`);

      for (const r of search.restaurants) {
        assert.equal(r.is_open, true);
        for (const dish of r.sample_matching_dishes) {
          for (const banned of intent.profile.allergens) {
            assert.equal(
              dish.allergens.includes(banned),
              false,
              `Intent #${intent.id} leaked allergen ${banned} in ${dish.name}`
            );
          }
          if (intent.profile.diet === 'jain') {
            assert.equal(dish.jain_friendly, true);
            assert.equal(dish.veg_type, 'veg');
          } else if (intent.profile.diet === 'veg') {
            assert.equal(dish.veg_type, 'veg');
          }
        }
      }
    }
  });
});

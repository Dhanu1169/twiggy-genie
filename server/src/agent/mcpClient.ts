import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ConnectedMcpSession {
  client: Client;
  tools: McpToolDef[];
  callTool(name: string, args: Record<string, unknown>): Promise<{
    isError: boolean;
    data: unknown;
    rawText: string;
    durationMs: number;
  }>;
  close(): Promise<void>;
}

export async function connectToTwiggyMcp(
  mcpUrl: string,
  bearerToken: string
): Promise<ConnectedMcpSession> {
  const client = new Client(
    { name: 'twiggy-genie-agent', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  await client.connect(transport);
  const listResult = await client.listTools();

  const tools: McpToolDef[] = (listResult.tools || []).map((t) => ({
    name: t.name,
    description: t.description || '',
    inputSchema: (t.inputSchema as Record<string, unknown>) || { type: 'object', properties: {} },
  }));

  return {
    client,
    tools,
    async callTool(name: string, args: Record<string, unknown>) {
      const start = Date.now();
      const res = await client.callTool({ name, arguments: args });
      const durationMs = Date.now() - start;
      const textPart = Array.isArray(res.content)
        ? res.content.find((c: any) => c.type === 'text')?.text || ''
        : '';
      let parsed: unknown = res.structuredContent ?? null;
      if (!parsed && textPart) {
        try {
          parsed = JSON.parse(textPart);
        } catch {
          parsed = textPart;
        }
      }
      return {
        isError: Boolean(res.isError),
        data: parsed,
        rawText: textPart,
        durationMs,
      };
    },
    async close() {
      await transport.close().catch(() => {});
      await client.close().catch(() => {});
    },
  };
}

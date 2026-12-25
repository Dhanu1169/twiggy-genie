import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });
dotenv.config({ path: path.join(PROJECT_ROOT, 'server', '.env') });

export const config = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  authSecret: (process.env.AUTH_SECRET || 'twiggy-genie-dev-secret-2026').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  openrouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
  llmProvider: (process.env.LLM_PROVIDER || 'auto').trim().toLowerCase(),
  llmModel: (process.env.LLM_MODEL || '').trim(),
  orderSimFast: process.env.ORDER_SIM_FAST !== 'false',
  projectRoot: PROJECT_ROOT,
  datasetDir: path.join(PROJECT_ROOT, 'dataset', 'twiggy_genie_v1'),
  dataDir: path.join(PROJECT_ROOT, 'data'),
  clientDistDir: path.join(PROJECT_ROOT, 'client', 'dist'),
};

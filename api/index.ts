import 'dotenv/config';
import { createExpressApp } from '../src/server/app.ts';

/**
 * Vercel Serverless Function entry point for all /api/* routes.
 * Configured in vercel.json via rewrite: /api/(.*) -> /api/index
 */
const app = createExpressApp();

export default app;

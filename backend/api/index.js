// Vercel entry: the whole Express app as one serverless function.
// Permanent free address (https://<project>.vercel.app), redeploys itself on every push.
// Socket.IO live updates don't run on serverless; the app refreshes reports every 30 s instead.
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';

let ready;

export default async function handler(req, res) {
  ready ??= createApp(loadConfig()).catch((e) => {
    ready = undefined;
    throw e;
  });
  const { app } = await ready;
  return app(req, res);
}

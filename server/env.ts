// Loads .env when present. It is optional: with no .env, Statecraft uses the player's Claude Code sign-in.
try { process.loadEnvFile('.env'); } catch { /* no .env: fine */ }

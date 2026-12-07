import app from './app.js';
import { config } from './config.js';
import { ensureSeed } from './seed.js';

ensureSeed();

const server = app.listen(config.port, () => {
  console.log(`DigitFlow Pro API listening on http://localhost:${config.port}`);
  console.log(`Mode: ${config.nodeEnv} | Live execution: ${config.liveTradingEnabled ? 'enabled' : 'paper only'}`);
});

function shutdown(signal) {
  console.log(`\n${signal} received, closing server...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

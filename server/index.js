import 'dotenv/config';
import { createApplication } from './app.js';

const service = await createApplication();
let address;
try { address = await service.listen(Number(process.env.PORT) || 3001, process.env.HOST || '127.0.0.1'); }
catch (error) {
  await service.close();
  console.error(error.code === 'EADDRINUSE' ? 'The configured port is already in use. Stop the other server or choose another PORT.' : 'The server could not start. Check HOST, PORT and storage access.');
  process.exit(1);
}
console.log(`Krikbuzz Live listening on http://${address.address}:${address.port} — demo simulator is always live`);
console.log(`Match intelligence: ${service.ai.mode === 'llm' ? 'LLM configured' : 'local fallback (set LLM_API_KEY to enable AI)'}`);
let stopping = false;
async function stop() { if (stopping) return; stopping = true; await service.close(); process.exit(0); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

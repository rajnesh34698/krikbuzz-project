import 'dotenv/config';
import { createApplication } from './app.js';

const service = await createApplication();
const address = await service.listen(Number(process.env.PORT) || 3001, process.env.HOST || '127.0.0.1');
console.log(`Krikbuzz Live listening on http://${address.address}:${address.port} — demo simulator is always live`);
console.log(`Match intelligence: ${service.ai.mode === 'llm' ? 'LLM configured' : 'local fallback (set LLM_API_KEY to enable AI)'}`);
let stopping = false;
async function stop() { if (stopping) return; stopping = true; await service.close(); process.exit(0); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

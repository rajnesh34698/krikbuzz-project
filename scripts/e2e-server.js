import { createApplication } from '../server/app.js';
import { AIService } from '../server/ai.js';

const service = await createApplication({ databasePath: ':memory:', simulatorEnabled: true, ballIntervalMs: 500,
  origins: ['http://127.0.0.1:3101'], ai: new AIService() });
await service.listen(3101);
console.log('Isolated browser test server ready on :3101');
process.on('SIGTERM', async () => { await service.close(); process.exit(0); });
process.on('SIGINT', async () => { await service.close(); process.exit(0); });

import { main } from './workflow.mjs';

process.exitCode = await main(['verify']);

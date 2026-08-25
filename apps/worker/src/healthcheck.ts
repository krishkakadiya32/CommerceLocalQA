import { stat } from 'node:fs/promises';

const readinessFile = process.env.WORKER_READINESS_FILE ?? '/tmp/accesspulse-worker-ready';

async function check(): Promise<void> {
  try {
    const details = await stat(readinessFile);
    if (Date.now() - details.mtimeMs > 30_000) process.exitCode = 1;
  } catch {
    process.exitCode = 1;
  }
}

void check();

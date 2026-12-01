import { EventEmitter } from 'node:events';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { fileStore } from '../storage/fileStore.js';
import { runAgentLoop } from '../agent/agentLoop.js';

/**
 * Manages background video-generation jobs using BullMQ + ioredis when Redis is enabled/reachable,
 * with a zero-configuration In-Memory fallback queue so local development works even without Redis running.
 */
export class VideoQueueManager extends EventEmitter {
  constructor({ skillLoader, projectsRootDir }) {
    super();
    this.skillLoader = skillLoader;
    this.projectsRootDir = projectsRootDir;
    this.useRedis = process.env.USE_REDIS_QUEUE === 'true';
    this.redisQueue = null;
    this.redisWorker = null;

    if (this.useRedis) {
      this._initBullMQ();
    }
  }

  _initBullMQ() {
    try {
      const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
      const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      connection.on('error', (err) => {
        console.warn('[VideoQueue] Redis connection warning (falling back to in-memory queue):', err.message);
        this.useRedis = false;
      });

      this.redisQueue = new Queue('faceless-shorts-jobs', { connection });
      this.redisWorker = new Worker(
        'faceless-shorts-jobs',
        async (bullJob) => {
          return this._processJobPayload(bullJob.data);
        },
        { connection, concurrency: 1 }
      );
      console.log('[VideoQueue] BullMQ + ioredis initialized.');
    } catch (err) {
      console.warn('[VideoQueue] Using in-memory job runner:', err.message);
      this.useRedis = false;
    }
  }

  async enqueueJob(payload) {
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const jobRecord = fileStore.saveJob({
      id: jobId,
      projectId: payload.projectId,
      mode: payload.mode,
      status: 'queued',
      progressEvents: []
    });

    const fullPayload = { ...payload, jobId };

    if (this.useRedis && this.redisQueue) {
      await this.redisQueue.add('run-agent', fullPayload, { jobId });
    } else {
      // Run asynchronously in background via local event loop
      setImmediate(() => {
        this._processJobPayload(fullPayload).catch((err) => {
          console.error('[VideoQueue] Background job failed:', err);
        });
      });
    }

    return jobRecord;
  }

  async _processJobPayload(payload) {
    const { jobId, projectId, userPrompt, initialState, mode, apiKey, model, provider } = payload;
    const events = [];

    fileStore.saveJob({
      id: jobId,
      projectId,
      status: 'active',
      startedAt: Date.now()
    });

    const onProgress = (evt) => {
      events.push({ time: Date.now(), ...evt });
      fileStore.saveJob({
        id: jobId,
        projectId,
        status: 'active',
        lastEvent: evt,
        progressEvents: events.slice(-40)
      });
      this.emit('progress', { jobId, projectId, event: evt });
    };

    try {
      const result = await runAgentLoop({
        projectId,
        userPrompt,
        initialState,
        mode,
        skillLoader: this.skillLoader,
        projectsRootDir: this.projectsRootDir,
        apiKey,
        model,
        provider,
        onProgress
      });

      fileStore.saveJob({
        id: jobId,
        projectId,
        status: 'completed',
        completedAt: Date.now(),
        resultStage: result.state.stage,
        progressEvents: events.slice(-40)
      });

      this.emit('completed', { jobId, projectId, result });
      return result;
    } catch (err) {
      fileStore.saveJob({
        id: jobId,
        projectId,
        status: 'failed',
        error: err.message,
        progressEvents: events.slice(-40)
      });
      fileStore.saveProject({
        id: projectId,
        stage: 'failed',
        error: err.message
      });
      this.emit('failed', { jobId, projectId, error: err.message });
      throw err;
    }
  }
}

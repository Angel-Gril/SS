import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { recordClientTelemetryEvents } from '../services/ops-metrics.js';

const telemetryEventSchema = z.object({
  type: z.enum(['page_view', 'feature_use', 'client_error', 'api_error']),
  route: z.string().min(1).max(120),
  action: z.string().max(64).optional(),
  code: z.string().max(48).optional(),
  message: z.string().max(240).optional(),
  durationMs: z.number().finite().min(0).max(600000).optional(),
});

const telemetryBatchSchema = z.object({
  events: z.array(telemetryEventSchema).min(1).max(20),
});

export async function telemetryRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.post('/events', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = telemetryBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: 0,
        msg: parsed.error.issues[0]?.message || '埋点数据格式无效',
      });
    }
    const accepted = recordClientTelemetryEvents(parsed.data.events);
    return reply.send({ code: 1, msg: 'ok', data: { accepted } });
  });
}

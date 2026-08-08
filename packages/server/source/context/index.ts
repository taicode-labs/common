import type { FastifyBaseLogger, FastifyRequest } from 'fastify'

export interface RequestContext {
  log: FastifyBaseLogger
}

const fallbackLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => fallbackLogger,
  level: 'info',
  silent: () => {},
} as unknown as FastifyBaseLogger

export function createContext(request: FastifyRequest): RequestContext {
  return { log: request.log || fallbackLogger }
}

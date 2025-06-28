// 基础 Logger 实现，支持简单的日志输出和扩展能力
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LoggerOptions {
  level?: LogLevel;
  handler?: (level: LogLevel, ...args: any[]) => void;
}

export class Logger {
  private level: LogLevel;
  private handler: (level: LogLevel, ...args: any[]) => void;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level || 'info';
    this.handler = options.handler || this.defaultHandler;
  }

  private defaultHandler(level: LogLevel, ...args: any[]) {
    const prefix = `[${level.toUpperCase()}]`;
    // eslint-disable-next-line no-console
    (console[level] || console.log)(prefix, ...args);
  }

  private shouldLog(level: LogLevel): boolean {
    const order: LogLevel[] = ['debug', 'info', 'warn', 'error'];
    return order.indexOf(level) >= order.indexOf(this.level);
  }

  debug(...args: any[]) {
    if (this.shouldLog('debug')) this.handler('debug', ...args);
  }
  info(...args: any[]) {
    if (this.shouldLog('info')) this.handler('info', ...args);
  }
  warn(...args: any[]) {
    if (this.shouldLog('warn')) this.handler('warn', ...args);
  }
  error(...args: any[]) {
    if (this.shouldLog('error')) this.handler('error', ...args);
  }
}

export const logger = new Logger();

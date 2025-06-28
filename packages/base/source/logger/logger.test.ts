import { describe, it, expect, vi } from 'vitest';
import { Logger } from './index';

describe('Logger', () => {
  it('应该默认记录 info 及以上级别', () => {
    const handler = vi.fn();
    const logger = new Logger({ handler });
    logger.debug('debug');
    logger.info('info');
    logger.warn('warn');
    logger.error('error');
    expect(handler).not.toHaveBeenCalledWith('debug', 'debug');
    expect(handler).toHaveBeenCalledWith('info', 'info');
    expect(handler).toHaveBeenCalledWith('warn', 'warn');
    expect(handler).toHaveBeenCalledWith('error', 'error');
  });

  it('应该遵守日志级别', () => {
    const handler = vi.fn();
    const logger = new Logger({ level: 'warn', handler });
    logger.info('info');
    logger.warn('warn');
    logger.error('error');
    expect(handler).not.toHaveBeenCalledWith('info', 'info');
    expect(handler).toHaveBeenCalledWith('warn', 'warn');
    expect(handler).toHaveBeenCalledWith('error', 'error');
  });

  it('应该允许自定义处理器', () => {
    const logs: any[] = [];
    const handler = (level: string, ...args: any[]) => logs.push([level, ...args]);
    const logger = new Logger({ handler });
    logger.error('err', 123);
    expect(logs).toContainEqual(['error', 'err', 123]);
  });
});

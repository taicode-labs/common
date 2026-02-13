import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryTransport, type LogRecord, type LogTransport } from './transport.js';
import type { LogLevel } from './logger.js';

// 创建一个测试用的 Transport 实现
class TestTransport implements LogTransport {
  public readonly name: string;
  public level?: LogLevel;
  public enabled: boolean = true;
  public loggedRecords: LogRecord[] = [];

  private static readonly LOG_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error'];

  constructor(name: string = 'test', options: { level?: LogLevel; enabled?: boolean } = {}) {
    this.name = name;
    this.level = options.level;
    this.enabled = options.enabled ?? true;
  }

  private shouldLog(level: LogLevel): boolean {
    if (!this.enabled) {
      return false;
    }
    
    if (!this.level) {
      return true;
    }
    
    const currentIndex = TestTransport.LOG_LEVELS.indexOf(level);
    const minIndex = TestTransport.LOG_LEVELS.indexOf(this.level);
    
    return currentIndex >= minIndex;
  }

  public log(record: LogRecord): void {
    if (!this.shouldLog(record.level)) {
      return;
    }
    
    this.loggedRecords.push(record);
  }

  public clear(): void {
    this.loggedRecords = [];
  }
}

describe('TestTransport', () => {
  let transport: TestTransport;

  beforeEach(() => {
    transport = new TestTransport();
  });

  describe('基本功能', () => {
    it('应该有正确的名称', () => {
      expect(transport.name).toBe('test');
    });

    it('应该默认启用', () => {
      expect(transport.enabled).toBe(true);
    });

    it('应该记录日志', () => {
      const record: LogRecord = {
        level: 'info',
        timestamp: new Date(),
        args: ['测试消息']
      };

      transport.log(record);
      expect(transport.loggedRecords).toHaveLength(1);
      expect(transport.loggedRecords[0]).toEqual(record);
    });
  });

  describe('日志级别控制', () => {
    it('应该遵守最低日志级别', () => {
      transport = new TestTransport('test', { level: 'warn' });

      const debugRecord: LogRecord = {
        level: 'debug',
        timestamp: new Date(),
        args: ['debug消息']
      };

      const warnRecord: LogRecord = {
        level: 'warn',
        timestamp: new Date(),
        args: ['warn消息']
      };

      transport.log(debugRecord);
      transport.log(warnRecord);

      expect(transport.loggedRecords).toHaveLength(1);
      expect(transport.loggedRecords[0].level).toBe('warn');
    });

    it('应该记录等于或高于最低级别的日志', () => {
      transport = new TestTransport('test', { level: 'info' });

      const levels: LogLevel[] = ['debug', 'info', 'warn', 'error'];
      levels.forEach(level => {
        transport.log({
          level,
          timestamp: new Date(),
          args: [`${level}消息`]
        });
      });

      expect(transport.loggedRecords).toHaveLength(3); // info, warn, error
      expect(transport.loggedRecords.map(r => r.level)).toEqual(['info', 'warn', 'error']);
    });
  });

  describe('启用状态控制', () => {
    it('应该在禁用时不记录日志', () => {
      transport = new TestTransport('test', { enabled: false });

      transport.log({
        level: 'error',
        timestamp: new Date(),
        args: ['错误消息']
      });

      expect(transport.loggedRecords).toHaveLength(0);
    });

    it('应该支持动态启用/禁用', () => {
      const record: LogRecord = {
        level: 'info',
        timestamp: new Date(),
        args: ['测试消息']
      };

      transport.enabled = false;
      transport.log(record);
      expect(transport.loggedRecords).toHaveLength(0);

      transport.enabled = true;
      transport.log(record);
      expect(transport.loggedRecords).toHaveLength(1);
    });
  });
});

describe('MemoryTransport', () => {
  let memoryTransport: MemoryTransport;

  beforeEach(() => {
    memoryTransport = new MemoryTransport();
  });

  describe('基本功能', () => {
    it('应该有正确的名称', () => {
      expect(memoryTransport.name).toBe('memory');
    });

    it('应该存储日志记录', () => {
      const record: LogRecord = {
        level: 'info',
        timestamp: new Date(),
        args: ['测试消息', { data: 'value' }],
        metadata: { source: 'test' }
      };

      memoryTransport.log(record);
      const records = memoryTransport.getRecords();

      expect(records).toHaveLength(1);
      expect(records[0].level).toBe('info');
      expect(records[0].args).toEqual(['测试消息', { data: 'value' }]);
      expect(records[0].metadata).toEqual({ source: 'test' });
      expect(records[0].id).toBeDefined();
    });

    it('应该生成唯一ID', () => {
      const record1: LogRecord = {
        level: 'info',
        timestamp: new Date(),
        args: ['消息1']
      };

      const record2: LogRecord = {
        level: 'info',
        timestamp: new Date(),
        args: ['消息2']
      };

      memoryTransport.log(record1);
      memoryTransport.log(record2);

      const records = memoryTransport.getRecords();
      expect(records[0].id).not.toBe(records[1].id);
    });
  });

  describe('容量管理', () => {
    it('应该遵守最大记录数限制', () => {
      memoryTransport = new MemoryTransport({ maxRecords: 3 });

      // 添加4条记录
      for (let i = 0; i < 4; i++) {
        memoryTransport.log({
          level: 'info',
          timestamp: new Date(),
          args: [`消息${i}`]
        });
      }

      const records = memoryTransport.getRecords();
      expect(records).toHaveLength(3);
      // 应该保留最新的3条记录
      expect(records.map(r => r.args[0])).toEqual(['消息1', '消息2', '消息3']);
    });

    it('应该支持自定义最大记录数', () => {
      memoryTransport = new MemoryTransport({ maxRecords: 1 });

      memoryTransport.log({
        level: 'info',
        timestamp: new Date(),
        args: ['第一条']
      });

      memoryTransport.log({
        level: 'info',
        timestamp: new Date(),
        args: ['第二条']
      });

      const records = memoryTransport.getRecords();
      expect(records).toHaveLength(1);
      expect(records[0].args[0]).toBe('第二条');
    });
  });

  describe('查询功能', () => {
    beforeEach(() => {
      // 添加测试数据
      const testData = [
        { level: 'debug' as LogLevel, args: ['调试消息'] },
        { level: 'info' as LogLevel, args: ['信息消息', { type: 'user' }] },
        { level: 'warn' as LogLevel, args: ['警告消息'] },
        { level: 'error' as LogLevel, args: ['错误消息', new Error('测试错误')] },
        { level: 'info' as LogLevel, args: ['另一条信息'] }
      ];

      testData.forEach(data => {
        memoryTransport.log({
          level: data.level,
          timestamp: new Date(),
          args: data.args
        });
      });
    });

    it('应该根据级别筛选记录', () => {
      const infoRecords = memoryTransport.getRecordsByLevel('info');
      expect(infoRecords).toHaveLength(2);
      expect(infoRecords.every(r => r.level === 'info')).toBe(true);

      const errorRecords = memoryTransport.getRecordsByLevel('error');
      expect(errorRecords).toHaveLength(1);
      expect(errorRecords[0].level).toBe('error');
    });

    it('应该根据时间范围筛选记录', () => {
      const now = new Date();
      const oneMinuteAgo = new Date(now.getTime() - 60000);
      const oneMinuteLater = new Date(now.getTime() + 60000);

      const records = memoryTransport.getRecordsByTimeRange(oneMinuteAgo, oneMinuteLater);
      expect(records.length).toBeGreaterThan(0);
    });

    it('应该支持内容搜索', () => {
      const results = memoryTransport.searchByContent('调试');
      expect(results).toHaveLength(1);
      expect(results[0].args[0]).toContain('调试');

      const typeResults = memoryTransport.searchByContent('user');
      expect(typeResults).toHaveLength(1);
      expect(typeResults[0].args[1]).toEqual({ type: 'user' });
    });

    it('应该支持自定义搜索条件', () => {
      const errorResults = memoryTransport.searchRecords(record => 
        record.args.some(arg => arg instanceof Error)
      );
      
      expect(errorResults).toHaveLength(1);
      expect(errorResults[0].level).toBe('error');
    });

    it('应该获取最近的记录', () => {
      const recent = memoryTransport.getRecentRecords(2);
      expect(recent).toHaveLength(2);
      expect(recent[0].args[0]).toContain('错误消息');
      expect(recent[1].args[0]).toContain('另一条信息');
    });
  });

  describe('统计功能', () => {
    beforeEach(() => {
      // 添加不同级别的日志
      memoryTransport.log({ level: 'debug', timestamp: new Date(), args: ['debug1'] });
      memoryTransport.log({ level: 'debug', timestamp: new Date(), args: ['debug2'] });
      memoryTransport.log({ level: 'info', timestamp: new Date(), args: ['info1'] });
      memoryTransport.log({ level: 'warn', timestamp: new Date(), args: ['warn1'] });
      memoryTransport.log({ level: 'error', timestamp: new Date(), args: ['error1'] });
    });

    it('应该提供正确的统计信息', () => {
      const stats = memoryTransport.getStats();
      
      expect(stats.total).toBe(5);
      expect(stats.byLevel.debug).toBe(2);
      expect(stats.byLevel.info).toBe(1);
      expect(stats.byLevel.warn).toBe(1);
      expect(stats.byLevel.error).toBe(1);
      expect(stats.oldestTimestamp).toBeDefined();
      expect(stats.newestTimestamp).toBeDefined();
    });

    it('应该处理空记录的统计', () => {
      memoryTransport.clear();
      const stats = memoryTransport.getStats();
      
      expect(stats.total).toBe(0);
      expect(stats.byLevel.debug).toBe(0);
      expect(stats.oldestTimestamp).toBeUndefined();
      expect(stats.newestTimestamp).toBeUndefined();
    });
  });

  describe('导出功能', () => {
    beforeEach(() => {
      memoryTransport.log({
        level: 'info',
        timestamp: new Date('2023-01-01T00:00:00.000Z'),
        args: ['测试消息', { data: 'value' }]
      });
    });

    it('应该导出为 JSON 格式', () => {
      const json = memoryTransport.exportToJSON();
      const parsed = JSON.parse(json);
      
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].level).toBe('info');
      expect(parsed[0].args).toEqual(['测试消息', { data: 'value' }]);
    });
  });

  describe('清理功能', () => {
    it('应该清空所有记录', () => {
      memoryTransport.log({
        level: 'info',
        timestamp: new Date(),
        args: ['测试消息']
      });

      expect(memoryTransport.getRecords()).toHaveLength(1);
      
      memoryTransport.clear();
      expect(memoryTransport.getRecords()).toHaveLength(0);
    });

    it('应该在关闭时清理资源', () => {
      memoryTransport.log({
        level: 'info',
        timestamp: new Date(),
        args: ['测试消息']
      });

      memoryTransport.close();
      expect(memoryTransport.getRecords()).toHaveLength(0);
    });
  });
});

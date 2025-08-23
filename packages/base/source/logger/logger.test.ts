import { describe, it, expect, vi } from 'vitest';
import { Logger } from './logger';
import { DefaultLogFormatter } from './formatter';
import { UserError, SystemError, UnknownError } from '../error';
import { MemoryTransport, LogTransport } from './transport'; // 测试向后兼容性

// 为测试声明特定的错误类型
declare module '../error' {
  interface UserErrorTypes {
    'validation-failed': { field?: string; value?: unknown; rule?: string }
    'test-error': { field?: string }
  }
  
  interface SystemErrorTypes {
    'database-error': { query?: string; table?: string; operation?: string }
  }
}

describe('Logger', () => {
  it('应该默认记录 info 及以上级别', () => {
    const print = vi.fn();
    const logger = new Logger({ print });
    logger.trace('trace');
    logger.debug('debug');
    logger.info('info');
    logger.warn('warn');
    logger.error('error');
    logger.fatal('fatal');
    expect(print).not.toHaveBeenCalledWith('trace', 'trace');
    expect(print).not.toHaveBeenCalledWith('debug', 'debug');
    expect(print).toHaveBeenCalledWith('info', 'info');
    expect(print).toHaveBeenCalledWith('warn', 'warn');
    expect(print).toHaveBeenCalledWith('error', 'error');
    expect(print).toHaveBeenCalledWith('fatal', 'fatal');
  });

  it('应该遵守日志级别', () => {
    const print = vi.fn();
    const logger = new Logger({ level: 'warn', print });
    logger.trace('trace');
    logger.debug('debug');
    logger.info('info');
    logger.warn('warn');
    logger.error('error');
    logger.fatal('fatal');
    expect(print).not.toHaveBeenCalledWith('trace', 'trace');
    expect(print).not.toHaveBeenCalledWith('debug', 'debug');
    expect(print).not.toHaveBeenCalledWith('info', 'info');
    expect(print).toHaveBeenCalledWith('warn', 'warn');
    expect(print).toHaveBeenCalledWith('error', 'error');
    expect(print).toHaveBeenCalledWith('fatal', 'fatal');
  });

  it('应该支持 trace 级别日志', () => {
    const print = vi.fn();
    const logger = new Logger({ level: 'trace', print });
    logger.trace('trace message');
    expect(print).toHaveBeenCalledWith('trace', 'trace message');
  });

  it('应该支持 fatal 级别日志', () => {
    const print = vi.fn();
    const logger = new Logger({ level: 'fatal', print });
    logger.fatal('fatal error');
    expect(print).toHaveBeenCalledWith('fatal', 'fatal error');
  });

  it('silent 方法应该是无操作函数', () => {
    const print = vi.fn();
    const logger = new Logger({ print });
    logger.silent();
    expect(print).not.toHaveBeenCalled();
  });

  it('应该允许自定义处理器', () => {
    const logs: any[] = [];
    const print = (level: string, ...args: any[]) => logs.push([level, ...args]);
    const logger = new Logger({ print });
    logger.error('err', 123);
    expect(logs).toContainEqual(['error', 'err', "123"]);
  });
});

describe('Logger 错误处理', () => {
  it('应该正确格式化 UserError', () => {
    const mockPrint = vi.fn();
    const logger = new Logger({ print: mockPrint });

    const userError = new UserError('validation-failed', '邮箱格式无效', {
      field: 'email',
      value: 'invalid-email',
      rule: 'email-format'
    });

    logger.error('测试用户错误:', userError);

    expect(mockPrint).toHaveBeenCalledWith('error', '测试用户错误:', expect.stringContaining('🚫 User Error [validation-failed]'));
    expect(mockPrint).toHaveBeenCalledWith('error', '测试用户错误:', expect.stringContaining('邮箱格式无效'));
  });

  it('应该正确格式化 SystemError', () => {
    const mockPrint = vi.fn();
    const logger = new Logger({ print: mockPrint });

    const systemError = new SystemError('database-error', '数据库连接失败', {
      table: 'users',
      query: 'SELECT * FROM users',
      operation: 'select'
    });

    logger.error('测试系统错误:', systemError);

    expect(mockPrint).toHaveBeenCalledWith('error', '测试系统错误:', expect.stringContaining('⚠️ System Error [database-error]'));
    expect(mockPrint).toHaveBeenCalledWith('error', '测试系统错误:', expect.stringContaining('数据库连接失败'));
  });

  it('应该正确格式化 UnknownError', () => {
    const mockPrint = vi.fn();
    const logger = new Logger({ print: mockPrint });

    const unknownError = new UnknownError('未知错误', {
      cause: 'something went wrong'
    });

    logger.error('测试未知错误:', unknownError);

    expect(mockPrint).toHaveBeenCalledWith('error', '测试未知错误:', expect.stringContaining('❓ Unknown Error'));
    expect(mockPrint).toHaveBeenCalledWith('error', '测试未知错误:', expect.stringContaining('未知错误'));
  });

  it('应该正确格式化普通 Error', () => {
    const mockPrint = vi.fn();
    const logger = new Logger({ print: mockPrint });

    const genericError = new Error('普通错误');

    logger.error('测试普通错误:', genericError);

    expect(mockPrint).toHaveBeenCalledWith('error', '测试普通错误:', expect.stringContaining('💥 Error'));
    expect(mockPrint).toHaveBeenCalledWith('error', '测试普通错误:', expect.stringContaining('普通错误'));
  });

  it('应该支持自定义 LogFormatter 实例', () => {
    const customFormatter = new DefaultLogFormatter({}, {
      showStack: false,
      useColors: false
    });
    
    const mockPrint = vi.fn();
    const logger = new Logger({ 
      print: mockPrint,
      formatter: customFormatter
    });

    const error = new Error('测试错误');
    logger.error(error);

    const formattedError = mockPrint.mock.calls[0][1];
    expect(formattedError).not.toContain('Stack:');
    expect(formattedError).not.toContain('\x1b['); // ANSI color codes
  });

  it('应该支持自定义格式化选项', () => {
    const customFormatter = new DefaultLogFormatter({}, {
      showStack: false,
      showContext: false,
      useColors: false
    });

    const mockPrint = vi.fn();
    const logger = new Logger({ 
      print: mockPrint,
      formatter: customFormatter
    });

    const userError = new UserError('test-error', '测试错误', { field: 'test' });

    logger.error(userError);

    const formattedError = mockPrint.mock.calls[0][1];
    expect(formattedError).not.toContain('Stack:');
    expect(formattedError).not.toContain('Context:');
    expect(formattedError).not.toContain('\x1b['); // ANSI color codes
  });
});

describe('Logger Transport 集成', () => {
  it('应该支持 Transport 记录日志', () => {
    const transport = new MemoryTransport();
    const logger = new Logger({ transports: [transport] });

    logger.info('测试消息', { data: 'value' });

    const records = transport.getRecords();
    expect(records).toHaveLength(1);
    expect(records[0].level).toBe('info');
    expect(records[0].args).toEqual(['测试消息', { data: 'value' }]);
    expect(records[0].timestamp).toBeInstanceOf(Date);
  });

  it('应该支持多个 Transport', () => {
    const transport1 = new MemoryTransport({ maxRecords: 10 });
    const transport2 = new MemoryTransport({ maxRecords: 10 });
    const logger = new Logger({ transports: [transport1, transport2] });

    logger.error('错误消息');

    expect(transport1.getRecords()).toHaveLength(1);
    expect(transport2.getRecords()).toHaveLength(1);
    expect(transport1.getRecords()[0].args).toEqual(['错误消息']);
    expect(transport2.getRecords()[0].args).toEqual(['错误消息']);
  });

  it('应该支持动态添加和移除 Transport', () => {
    const logger = new Logger();
    const transport = new MemoryTransport();

    // 添加 transport
    logger.addTransport(transport);
    logger.info('消息1');

    expect(transport.getRecords()).toHaveLength(1);

    // 移除 transport
    logger.removeTransport('memory');
    logger.info('消息2');

    expect(transport.getRecords()).toHaveLength(1); // 应该还是1条
  });

  it('应该获取所有 Transport', () => {
    const transport1 = new MemoryTransport();
    const transport2 = new MemoryTransport();
    const logger = new Logger({ transports: [transport1, transport2] });

    const transports = logger.getTransports();
    expect(transports).toHaveLength(2);
    expect(transports[0].name).toBe('memory');
    expect(transports[1].name).toBe('memory');
  });

  it('应该同时支持 Transport 和 print', () => {
    const transport = new MemoryTransport();
    const mockPrint = vi.fn();
    const logger = new Logger({ 
      transports: [transport],
      print: mockPrint
    });

    logger.warn('警告消息');

    // Transport 应该收到结构化数据
    const records = transport.getRecords();
    expect(records).toHaveLength(1);
    expect(records[0].args).toEqual(['警告消息']);

    // print 应该收到格式化的数据
    expect(mockPrint).toHaveBeenCalledWith('warn', '警告消息');
  });

  it('应该处理 Transport 错误而不影响主程序', () => {
    const faultyTransport: LogTransport = {
      name: 'faulty',
      log: () => { throw new Error('Transport 错误') }
    };

    const logger = new Logger({ transports: [faultyTransport] });

    // 不应该抛出错误
    expect(() => {
      logger.error('测试消息');
    }).not.toThrow();
  });

  it('应该在没有 Transport 和 print 时使用默认输出', () => {
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    
    const logger = new Logger();
    logger.info('默认输出测试');

    expect(consoleSpy).toHaveBeenCalledWith('[INFO]', '默认输出测试');
    
    consoleSpy.mockRestore();
  });

  it('应该关闭所有 Transport', async () => {
    const mockClose1 = vi.fn();
    const mockClose2 = vi.fn();
    
    const transport1: LogTransport = {
      name: 'test1',
      log: () => {},
      close: mockClose1
    };
    
    const transport2: LogTransport = {
      name: 'test2', 
      log: () => {},
      close: mockClose2
    };

    const logger = new Logger({ transports: [transport1, transport2] });
    await logger.closeTransports();

    expect(mockClose1).toHaveBeenCalled();
    expect(mockClose2).toHaveBeenCalled();
  });
});

describe('向后兼容性测试', () => {
  it('Transport 类型别名应该正常工作', () => {
    // 测试 Transport 类型别名是否可以正常使用
    const transport: LogTransport = new MemoryTransport();
    const logger = new Logger({ transports: [transport] });
    
    logger.info('测试向后兼容性');
    
    const records = (transport as MemoryTransport).getRecords();
    expect(records).toHaveLength(1);
    expect(records[0].args).toEqual(['测试向后兼容性']);
  });
});

describe('Pino 兼容性测试', () => {
  it('应该支持 child 方法创建子 logger', () => {
    const print = vi.fn();
    const logger = new Logger({ print });
    
    const child = logger.child({ requestId: '123' });
    
    expect(child).toBeInstanceOf(Logger);
    expect(child.level).toBe(logger.level);
    
    child.info('child log');
    expect(print).toHaveBeenCalledWith('info', 'child log');
  });

  it('child logger 应该继承父 logger 的配置', () => {
    const print = vi.fn();
    const parent = new Logger({ level: 'warn', print });
    
    const child = parent.child();
    
    expect(child.level).toBe('warn');
    
    child.info('info message');
    child.warn('warn message');
    
    expect(print).not.toHaveBeenCalledWith('info', 'info message');
    expect(print).toHaveBeenCalledWith('warn', 'warn message');
  });

  it('child logger 可以有自己的配置选项', () => {
    const parentPrint = vi.fn();
    const childPrint = vi.fn();
    
    const parent = new Logger({ level: 'info', print: parentPrint });
    const child = parent.child({}, { level: 'debug', print: childPrint });
    
    expect(child.level).toBe('debug');
    
    child.debug('debug message');
    
    expect(parentPrint).not.toHaveBeenCalled();
    expect(childPrint).toHaveBeenCalledWith('debug', 'debug message');
  });

  it('应该支持 level 属性的 getter 和 setter', () => {
    const logger = new Logger();
    
    expect(logger.level).toBe('info'); // 默认级别
    
    logger.level = 'debug';
    expect(logger.level).toBe('debug');
    
    logger.level = 'error';
    expect(logger.level).toBe('error');
  });

  it('level 变更应该影响日志输出', () => {
    const print = vi.fn();
    const logger = new Logger({ print });
    
    logger.level = 'error';
    
    logger.info('info message');
    logger.error('error message');
    
    expect(print).not.toHaveBeenCalledWith('info', 'info message');
    expect(print).toHaveBeenCalledWith('error', 'error message');
  });

  it('应该包含所有 Pino 兼容的方法', () => {
    const logger = new Logger();
    
    // 检查所有必需的方法是否存在
    expect(typeof logger.trace).toBe('function');
    expect(typeof logger.debug).toBe('function');
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
    expect(typeof logger.fatal).toBe('function');
    expect(typeof logger.silent).toBe('function');
    expect(typeof logger.child).toBe('function');
    
    // 检查 level 属性
    expect(typeof logger.level).toBe('string');
  });
});

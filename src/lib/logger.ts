/**
 * Structured, level-gated logger utility.
 * Replaces all raw console.log/warn/error calls across the codebase.
 * Only "error" level logs are emitted in production; "debug" and "info" are gated by NODE_ENV.
 */

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogContext {
  readonly [key: string]: unknown;
}

interface LoggerConfig {
  readonly minLevel: LogLevel;
  readonly enableConsole: boolean;
}

const LEVEL_ORDER: readonly LogLevel[] = ["debug", "info", "warn", "error"];

/**
 * Determines if a given log level should be emitted based on configuration.
 */
function shouldLog(level: LogLevel, minLevel: LogLevel): boolean {
  return LEVEL_ORDER.indexOf(level) >= LEVEL_ORDER.indexOf(minLevel);
}

/**
 * Formats a log entry as structured JSON for production observability.
 */
function formatEntry(
  level: LogLevel,
  message: string,
  context?: LogContext,
): string {
  return JSON.stringify({
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    message,
    ...(context ? { context } : {}),
  });
}

/**
 * Creates a namespaced logger with consistent configuration.
 */
export function createLogger(
  namespace: string,
  config: Partial<LoggerConfig> = {},
): {
  debug: (message: string, context?: LogContext) => void;
  info: (message: string, context?: LogContext) => void;
  warn: (message: string, context?: LogContext) => void;
  error: (message: string, context?: LogContext) => void;
} {
  const isProduction = process.env.NODE_ENV === "production";
  const minLevel: LogLevel = isProduction ? "warn" : "debug";
  const enableConsole = config.enableConsole ?? true;

  const log = (level: LogLevel, message: string, context?: LogContext): void => {
    if (!shouldLog(level, minLevel)) return;

    const enrichedContext: LogContext = {
      namespace,
      ...context,
    };

    const output = formatEntry(level, message, enrichedContext);

    if (enableConsole) {
      if (level === "error") {
        console.error(output);
      } else if (level === "warn") {
        console.warn(output);
      } else {
        console.log(output);
      }
    }
  };

  return {
    debug: (message: string, context?: LogContext) => log("debug", message, context),
    info: (message: string, context?: LogContext) => log("info", message, context),
    warn: (message: string, context?: LogContext) => log("warn", message, context),
    error: (message: string, context?: LogContext) => log("error", message, context),
  };
}

/**
 * Default application logger instance.
 * Use createLogger("my-module") for module-specific loggers.
 */
export const logger = createLogger("app");

/**
 * Specialized logger for API routes with request context.
 */
export function createApiLogger(route: string): ReturnType<typeof createLogger> {
  return createLogger(`api:${route}`);
}

/**
 * Specialized logger for agent operations.
 */
export function createAgentLogger(agentName: string): ReturnType<typeof createLogger> {
  return createLogger(`agent:${agentName}`);
}

/**
 * Specialized logger for simulation events.
 */
export const simulationLogger = createLogger("simulation");

/**
 * Specialized logger for audit operations.
 */
export const auditLogger = createLogger("audit");

/**
 * Specialized logger for security/RBAC operations.
 */
export const securityLogger = createLogger("security");

/**
 * Specialized logger for map operations.
 */
export const mapLogger = createLogger("maps");
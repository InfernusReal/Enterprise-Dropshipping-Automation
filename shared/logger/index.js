const winston = require('winston');
const path = require('path');

/**
 * Shared Logger Factory
 * 
 * Creates configured winston loggers with standardized formatting
 * and output destinations for all services in the dropshipping automation system.
 */

/**
 * Create a logger for a specific service
 * @param {string} serviceName - Name of the service (e.g., 'compliance-guard', 'analytics-api')
 * @param {object} options - Logger configuration options
 * @returns {winston.Logger} Configured winston logger instance
 */
function createLogger(serviceName = 'unknown', options = {}) {
    const {
        level = process.env.LOG_LEVEL || 'info',
        logToFile = true,
        logToConsole = true,
        logDirectory = '../../../logs'
    } = options;

    const transports = [];

    // Console transport with enhanced formatting
    if (logToConsole) {
        transports.push(new winston.transports.Console({
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.colorize(),
                winston.format.printf(({ timestamp, level, message, ...meta }) => {
                    const metaString = Object.keys(meta).length ? JSON.stringify(meta, null, 2) : '';
                    return `${timestamp} [${level}] [${serviceName}] ${message} ${metaString}`;
                })
            )
        }));
    }

    // File transport for persistent logging
    if (logToFile) {
        const logFilePath = path.resolve(__dirname, logDirectory, `${serviceName}.log`);
        transports.push(new winston.transports.File({
            filename: logFilePath,
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            )
        }));
    }

    return winston.createLogger({
        level,
        transports,
        // Handle uncaught exceptions and unhandled rejections
        exceptionHandlers: logToFile ? [
            new winston.transports.File({
                filename: path.resolve(__dirname, logDirectory, `${serviceName}-exceptions.log`)
            })
        ] : [],
        rejectionHandlers: logToFile ? [
            new winston.transports.File({
                filename: path.resolve(__dirname, logDirectory, `${serviceName}-rejections.log`)
            })
        ] : []
    });
}

/**
 * Default logger instance for general use
 */
const defaultLogger = createLogger('shared');

module.exports = {
    createLogger,
    logger: defaultLogger,
    // Export default logger as well for backward compatibility
    ...defaultLogger
};
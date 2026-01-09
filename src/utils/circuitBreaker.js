/**
 * Circuit Breaker Pattern Implementation
 * Provides resilience for external dependency calls
 */

const EventEmitter = require('events');

/**
 * Circuit Breaker states
 */
const CIRCUIT_STATE = {
  CLOSED: 'CLOSED', // Normal operation
  OPEN: 'OPEN', // Failing, reject all requests
  HALF_OPEN: 'HALF_OPEN' // Testing if service recovered
};

/**
 * Circuit Breaker events
 */
const CIRCUIT_EVENTS = {
  STATE_CHANGE: 'state_change',
  SUCCESS: 'success',
  FAILURE: 'failure',
  TIMEOUT: 'timeout'
};

/**
 * Circuit Breaker configuration defaults
 */
const DEFAULT_CONFIG = {
  failureThreshold: 5, // Number of failures before opening circuit
  successThreshold: 2, // Number of successes in HALF_OPEN to close circuit
  timeout: 10000, // Time to wait before trying again (ms)
  windowSize: 30000, // Time window for tracking failures (ms)
  halfOpenMaxCalls: 3, // Max concurrent calls in HALF_OPEN state
  monitoring: true // Enable performance monitoring
};

/**
 * Circuit Breaker class
 */
class CircuitBreaker extends EventEmitter {
  /**
   * Create a new Circuit Breaker
   * @param {Function} targetFunction - The function to wrap with circuit breaker
   * @param {Object} config - Configuration options
   */
  constructor(targetFunction, config = {}) {
    super();
    this.targetFunction = targetFunction;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.state = CIRCUIT_STATE.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = null;
    this.nextAttempt = null;
    this.activeCalls = new Map();
    this.callHistory = [];
    
    this.setupMonitoring();
  }

  /**
   * Setup performance monitoring
   */
  setupMonitoring() {
    if (!this.config.monitoring) return;
    
    setInterval(() => {
      this.cleanupCallHistory();
    }, this.config.windowSize);
  }

  /**
   * Clean up old call history
   */
  cleanupCallHistory() {
    const cutoff = Date.now() - this.config.windowSize;
    this.callHistory = this.callHistory.filter(call => call.timestamp > cutoff);
    
    // Recalculate failure rate
    if (this.callHistory.length > 0) {
      const failures = this.callHistory.filter(call => call.status === 'failure').length;
      this.failureCount = failures;
      
      if (this.state === CIRCUIT_STATE.CLOSED && this.failureCount >= this.config.failureThreshold) {
        this.openCircuit();
      }
    }
  }

  /**
   * Get current circuit state
   * @returns {string} Current state
   */
  getState() {
    return this.state;
  }

  /**
   * Get circuit statistics
   * @returns {Object} Statistics object
   */
  getStats() {
    return {
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureTime: this.lastFailureTime,
      nextAttempt: this.nextAttempt,
      activeCalls: this.activeCalls.size,
      totalCalls: this.callHistory.length,
      failureRate: this.callHistory.length > 0 
        ? (this.callHistory.filter(c => c.status === 'failure').length / this.callHistory.length * 100).toFixed(2) + '%'
        : '0%'
    };
  }

  /**
   * Open the circuit
   */
  openCircuit() {
    const previousState = this.state;
    this.state = CIRCUIT_STATE.OPEN;
    this.nextAttempt = Date.now() + this.config.timeout;
    
    this.emit(CIRCUIT_EVENTS.STATE_CHANGE, {
      from: previousState,
      to: this.state,
      reason: `Exceeded failure threshold (${this.config.failureThreshold})`
    });
  }

  /**
   * Close the circuit
   */
  closeCircuit() {
    const previousState = this.state;
    this.state = CIRCUIT_STATE.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.nextAttempt = null;
    
    this.emit(CIRCUIT_EVENTS.STATE_CHANGE, {
      from: previousState,
      to: this.state
    });
  }

  /**
   * Transition to half-open state
   */
  halfOpenCircuit() {
    const previousState = this.state;
    this.state = CIRCUIT_STATE.HALF_OPEN;
    this.successCount = 0;
    
    this.emit(CIRCUIT_EVENTS.STATE_CHANGE, {
      from: previousState,
      to: this.state
    });
  }

  /**
   * Execute the wrapped function
   * @param {...any} args - Arguments to pass to the function
   * @returns {Promise<any>} Result of the function
   * @throws {Error} If circuit is open or function fails
   */
  async execute(...args) {
    const callId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
    
    // Check if circuit is open
    if (this.state === CIRCUIT_STATE.OPEN) {
      if (Date.now() >= this.nextAttempt) {
        this.halfOpenCircuit();
      } else {
        const error = new Error(`Circuit breaker is OPEN. Retry after ${new Date(this.nextAttempt).toISOString()}`);
        error.code = 'CIRCUIT_OPEN';
        error.retryAfter = this.nextAttempt - Date.now();
        throw error;
      }
    }
    
    // Check concurrent calls in HALF_OPEN state
    if (this.state === CIRCUIT_STATE.HALF_OPEN && this.activeCalls.size >= this.config.halfOpenMaxCalls) {
      const error = new Error('Circuit breaker HALF_OPEN - max concurrent calls reached');
      error.code = 'CIRCUIT_HALF_OPEN_BUSY';
      throw error;
    }
    
    // Track the call
    this.activeCalls.set(callId, { startTime: Date.now(), args });
    
    try {
      const result = await Promise.race([
        this.targetFunction(...args),
        new Promise((_, reject) => {
          setTimeout(() => {
            reject(new Error('Circuit breaker timeout'));
          }, this.config.timeout);
        })
      ]);
      
      this.handleSuccess(callId, result);
      return result;
    } catch (error) {
      this.handleFailure(callId, error);
      throw error;
    }
  }

  /**
   * Handle successful execution
   * @param {string} callId - Call identifier
   * @param {any} result - Execution result
   */
  handleSuccess(callId, result) {
    this.activeCalls.delete(callId);
    this.callHistory.push({ timestamp: Date.now(), status: 'success', duration: Date.now() - this.activeCalls.get(callId)?.startTime || 0 });
    
    this.emit(CIRCUIT_EVENTS.SUCCESS, { callId, result });
    
    if (this.state === CIRCUIT_STATE.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= this.config.successThreshold) {
        this.closeCircuit();
      }
    }
  }

  /**
   * Handle failed execution
   * @param {string} callId - Call identifier
   * @param {Error} error - Error that occurred
   */
  handleFailure(callId, error) {
    this.activeCalls.delete(callId);
    this.failureCount++;
    this.lastFailureTime = Date.now();
    this.callHistory.push({ timestamp: Date.now(), status: 'failure', error: error.message });
    
    this.emit(CIRCUIT_EVENTS.FAILURE, { callId, error });
    
    if (this.state === CIRCUIT_STATE.CLOSED && this.failureCount >= this.config.failureThreshold) {
      this.openCircuit();
    } else if (this.state === CIRCUIT_STATE.HALF_OPEN) {
      this.openCircuit();
    }
  }

  /**
   * Reset the circuit breaker to initial state
   */
  reset() {
    this.state = CIRCUIT_STATE.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = null;
    this.nextAttempt = null;
    this.activeCalls.clear();
    this.callHistory = [];
  }

  /**
   * Force open the circuit (for manual intervention)
   */
  forceOpen() {
    this.openCircuit();
  }

  /**
   * Force close the circuit (for manual intervention)
   */
  forceClose() {
    this.closeCircuit();
  }
}

/**
 * Circuit Breaker Registry
 * Manages multiple circuit breakers for different dependencies
 */
class CircuitBreakerRegistry extends EventEmitter {
  constructor() {
    super();
    this.breakers = new Map();
    this.defaultConfig = { ...DEFAULT_CONFIG };
  }

  /**
   * Register a circuit breaker for a dependency
   * @param {string} name - Dependency name/identifier
   * @param {Function} targetFunction - Function to wrap
   * @param {Object} config - Configuration options
   * @returns {CircuitBreaker} The created circuit breaker
   */
  register(name, targetFunction, config = {}) {
    const breaker = new CircuitBreaker(targetFunction, { ...this.defaultConfig, ...config });
    
    breaker.on(CIRCUIT_EVENTS.STATE_CHANGE, (data) => {
      this.emit(CIRCUIT_EVENTS.STATE_CHANGE, { name, ...data });
    });
    
    breaker.on(CIRCUIT_EVENTS.FAILURE, (data) => {
      this.emit(CIRCUIT_EVENTS.FAILURE, { name, ...data });
    });
    
    this.breakers.set(name, breaker);
    return breaker;
  }

  /**
   * Get a circuit breaker by name
   * @param {string} name - Dependency name
   * @returns {CircuitBreaker|null} The circuit breaker or null if not found
   */
  get(name) {
    return this.breakers.get(name) || null;
  }

  /**
   * Execute a function on a registered circuit breaker
   * @param {string} name - Dependency name
   * @param {...any} args - Arguments to pass
   * @returns {Promise<any>} Result of the function
   */
  async execute(name, ...args) {
    const breaker = this.breakers.get(name);
    if (!breaker) {
      throw new Error(`No circuit breaker registered for: ${name}`);
    }
    return await breaker.execute(...args);
  }

  /**
   * Get status of all circuit breakers
   * @returns {Object} Status of all registered breakers
   */
  getAllStats() {
    const stats = {};
    for (const [name, breaker] of this.breakers) {
      stats[name] = breaker.getStats();
    }
    return stats;
  }

  /**
   * Reset all circuit breakers
   */
  resetAll() {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
  }

  /**
   * Remove a circuit breaker from the registry
   * @param {string} name - Dependency name
   */
  remove(name) {
    const breaker = this.breakers.get(name);
    if (breaker) {
      breaker.removeAllListeners();
      this.breakers.delete(name);
    }
  }

  /**
   * Clear all circuit breakers
   */
  clear() {
    for (const breaker of this.breakers.values()) {
      breaker.removeAllListeners();
    }
    this.breakers.clear();
  }
}

// Singleton instance for global use
let globalRegistry = null;

const getGlobalRegistry = () => {
  if (!globalRegistry) {
    globalRegistry = new CircuitBreakerRegistry();
  }
  return globalRegistry;
};

module.exports = {
  CircuitBreaker,
  CircuitBreakerRegistry,
  getGlobalRegistry,
  CIRCUIT_STATE,
  CIRCUIT_EVENTS,
  DEFAULT_CONFIG
};

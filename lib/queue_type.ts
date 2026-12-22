/**
 * The RabbitMQ queue type a service declares its durable queues with.
 *
 * RabbitMQ fixes a queue's type at declare time, and a redeclare whose
 * `x-queue-type` differs from the existing queue's is a 406
 * PRECONDITION_FAILED ("inequivalent arg 'x-queue-type'"). A declare WITHOUT
 * the argument is compared against the vhost's default queue type, so a
 * service that never names a type cannot start against a quorum queue on a
 * vhost whose default is classic. Naming the type removes that dependency on
 * the vhost.
 *
 * Applies to every durable NAMED queue protobus declares for a service: the
 * request queue `<Svc>`, the event queue `<Svc>.Events`, and the retry ladder
 * of each (`.Retry`, `.DLQ`). Anonymous queues (RPC replies, stream cancels)
 * are exclusive and auto-delete, which a quorum queue cannot be, so they never
 * carry it.
 *
 * Left unset (the default), no `x-queue-type` argument is sent at all, which
 * is byte-identical to every version before 2.7.0.
 */
export type QueueType = 'quorum' | 'classic';

const QUEUE_TYPES: readonly QueueType[] = ['quorum', 'classic'];

export class InvalidQueueTypeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InvalidQueueTypeError';
    }
}

/** Validate an explicitly configured `queueType` option. */
export function validateQueueType(value: unknown, label = 'queueType'): QueueType | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'string' && (QUEUE_TYPES as readonly string[]).includes(value)) {
        return value as QueueType;
    }
    throw new InvalidQueueTypeError(
        `${label} must be one of ${QUEUE_TYPES.map(t => `'${t}'`).join(', ')} or unset, got ${JSON.stringify(value)}`,
    );
}

/**
 * Parse PROTOBUS_QUEUE_TYPE. Unset, empty and `off` mean "no x-queue-type";
 * `quorum` / `classic` (any case) name the type; anything else is refused, so
 * a typo fails the service at startup instead of quietly declaring the
 * vhost's default type.
 */
export function parseQueueTypeEnv(raw: string | undefined): QueueType | undefined {
    if (raw === undefined) return undefined;
    const v = raw.trim().toLowerCase();
    if (v === '' || v === 'off') return undefined;
    return validateQueueType(v, 'PROTOBUS_QUEUE_TYPE');
}

/**
 * Quorum queues have no `x-max-priority`: they carry two built-in levels
 * (a message `priority` of 5 or more is high, anything else normal). Asking
 * for both is refused rather than resolved silently either way: dropping the
 * priority changes ordering the service asked for, and sending it fails the
 * declare.
 */
export function assertQueueTypeAllowsMaxPriority(queueType: QueueType | undefined, maxPriority: number | undefined): void {
    if (queueType === 'quorum' && maxPriority !== undefined) {
        throw new InvalidQueueTypeError(
            `queueType 'quorum' cannot be combined with maxPriority (${maxPriority}): ` +
            'a quorum queue does not accept x-max-priority. Quorum queues have two built-in ' +
            'priority levels (message priority >= 5 is high). Drop maxPriority, or use queueType \'classic\'.',
        );
    }
}

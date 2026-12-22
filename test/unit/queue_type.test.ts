import { EventEmitter } from 'events';

import MessageListener from '../../lib/message_listener';
import EventListener from '../../lib/event_listener';
import CancelListener from '../../lib/cancel_listener';
import MessageService from '../../lib/message_service';
import MessageFactory from '../../lib/message_factory';
import Config from '../../lib/config';
import { InvalidQueueTypeError } from '../../lib/queue_type';
import { InvalidQueueTypeError as ExportedInvalidQueueTypeError } from '../../index';

/**
 * `queueType` decides the `x-queue-type` argument of every DURABLE NAMED queue
 * a service declares: the request queue, `<Svc>.Events`, and the retry ladder
 * of each (`.Retry`, `.DLQ`).
 *
 * The guarantees under test:
 *  - unset, every declaration is byte-identical to 2.6.0 (no `x-queue-type`
 *    key at all), so an upgrade alone never meets a 406 on an existing queue;
 *  - set, EVERY durable named queue carries it — a service whose main queue is
 *    quorum but whose `.Retry` is still declared without a type restarts into
 *    exactly the 406 this option exists to prevent;
 *  - anonymous queues never carry it: they are exclusive, and a quorum queue
 *    cannot be exclusive.
 */
class RecordingConnection extends EventEmitter {
    public isConnected = true;
    public isReconnecting = false;
    public declaredQueues: Array<{ name: string; options: any }> = [];

    async openChannel(): Promise<any> {
        return {
            prefetch: async () => undefined,
            consume: async () => ({ consumerTag: 'tag' }),
            close: async () => undefined,
            publish: () => true,
        };
    }
    async closeChannel() { return undefined; }
    async declareExchange() { return undefined; }
    async declareQueue(_ch: any, name: string, options: any) {
        this.declaredQueues.push({ name, options });
        return name || 'amq.gen-anonymous';
    }
    async bindQueue() { return undefined; }
    async unbindQueue() { return undefined; }
    async deleteQueue() { return undefined; }
    async ack() { return undefined; }
    async reject() { return undefined; }
    async consume() { return { consumerTag: 'tag' }; }
    async cancel() { return undefined; }
    async purgeQueue() { return undefined; }
    async publish() { return undefined; }
    async connect() { return {} as any; }
    async disconnect() { return undefined; }

    argsFor(name: string): Record<string, unknown> | undefined {
        const hits = this.declaredQueues.filter(q => q.name === name);
        return hits.length ? hits[hits.length - 1].options.arguments : undefined;
    }
}

class Svc extends MessageService {
    public get ServiceName() { return 'Test.Svc'; }
    public get ProtoFileName() { return 'unused.proto'; }
}

const SERVICE_PROTO = `
syntax = "proto3";
package Test;
message Req { string a = 1; }
message Res { string b = 1; }
service Svc { rpc ping(Req) returns (Res); }
`;

function context(conn: RecordingConnection): any {
    const factory = new MessageFactory();
    factory.init([]);
    factory.parse(SERVICE_PROTO, 'Test.Svc');
    return { connection: conn, factory };
}

const DURABLE = ['Test.Svc', 'Test.Svc.Retry', 'Test.Svc.DLQ',
    'Test.Svc.Events', 'Test.Svc.Events.Retry', 'Test.Svc.Events.DLQ'];

/** A service with every durable queue protobus can declare: request + event retry on. */
async function startService(options: any): Promise<RecordingConnection> {
    const conn = new RecordingConnection();
    const svc = new Svc(context(conn), { eventRetry: { maxRetries: 2 }, ...options });
    await svc.init();
    return conn;
}

describe('queueType', () => {
    const saved = process.env.PROTOBUS_QUEUE_TYPE;
    beforeEach(() => { delete process.env.PROTOBUS_QUEUE_TYPE; });
    afterEach(() => {
        if (saved === undefined) { delete process.env.PROTOBUS_QUEUE_TYPE; } else { process.env.PROTOBUS_QUEUE_TYPE = saved; }
    });

    describe('unset: declarations are byte-identical to 2.6.0', () => {
        it('declares every durable queue without an x-queue-type key', async () => {
            const conn = await startService({});
            expect(conn.argsFor('Test.Svc')).toEqual({});
            expect(conn.argsFor('Test.Svc.DLQ')).toEqual({});
            expect(conn.argsFor('Test.Svc.Events')).toEqual({});
            expect(conn.argsFor('Test.Svc.Events.DLQ')).toEqual({});
            expect(conn.argsFor('Test.Svc.Retry')).toEqual({
                'x-message-ttl': 5000,
                'x-dead-letter-exchange': Config.busExchangeName,
            });
            expect(Object.keys(conn.argsFor('Test.Svc.Events.Retry') as object).sort())
                .toEqual(['x-dead-letter-exchange', 'x-message-ttl']);
        });

        it('treats an empty or "off" PROTOBUS_QUEUE_TYPE as unset', async () => {
            for (const raw of ['', '  ', 'off', 'OFF']) {
                process.env.PROTOBUS_QUEUE_TYPE = raw;
                const conn = await startService({});
                for (const name of DURABLE) {
                    expect(conn.argsFor(name)).not.toHaveProperty('x-queue-type');
                }
            }
        });
    });

    describe.each(['quorum', 'classic'] as const)('%s', (queueType) => {
        it('stamps x-queue-type on every durable named queue (service option)', async () => {
            const conn = await startService({ queueType });
            for (const name of DURABLE) {
                expect([name, conn.argsFor(name)?.['x-queue-type']]).toEqual([name, queueType]);
            }
        });

        it('keeps the other arguments of each queue', async () => {
            const conn = await startService({ queueType, retry: { messageTtlMs: 60000 } });
            expect(conn.argsFor('Test.Svc')).toEqual({ 'x-message-ttl': 60000, 'x-queue-type': queueType });
            expect(conn.argsFor('Test.Svc.Retry')).toEqual({
                'x-message-ttl': 5000,
                'x-dead-letter-exchange': Config.busExchangeName,
                'x-queue-type': queueType,
            });
        });

        it('takes the process-wide default from PROTOBUS_QUEUE_TYPE', async () => {
            process.env.PROTOBUS_QUEUE_TYPE = queueType.toUpperCase();
            const conn = await startService({});
            for (const name of DURABLE) {
                expect([name, conn.argsFor(name)?.['x-queue-type']]).toEqual([name, queueType]);
            }
        });

        it('redeclares the request queue with the same type after a reconnection', async () => {
            const conn = new RecordingConnection();
            const listener = new MessageListener(conn as any, true, 1, { maxRetries: 0, retryDelayMs: 5000 },
                undefined, undefined, queueType);
            await listener.init(async () => undefined, 'Svc');
            await (listener as any)._reinitialize();
            const declares = conn.declaredQueues.filter(q => q.name === 'Svc');
            expect(declares).toHaveLength(2);
            expect(declares[1].options.arguments).toEqual({ 'x-queue-type': queueType });
        });

        it('never stamps an anonymous (exclusive) queue', async () => {
            const conn = new RecordingConnection();
            const events = new EventListener(conn as any, new MessageFactory(), {}, queueType);
            await events.init(undefined); // no queue name: anonymous
            const cancel = new CancelListener(conn as any);
            await cancel.start();
            const anonymous = conn.declaredQueues.filter(q => !q.name);
            expect(anonymous.length).toBeGreaterThanOrEqual(2);
            for (const q of anonymous) {
                expect(q.options.arguments ?? {}).not.toHaveProperty('x-queue-type');
            }
        });
    });

    it('lets the service option override the environment default', async () => {
        process.env.PROTOBUS_QUEUE_TYPE = 'quorum';
        const conn = await startService({ queueType: 'classic' });
        expect(conn.argsFor('Test.Svc')?.['x-queue-type']).toBe('classic');
    });

    describe('refusals, before any broker I/O', () => {
        it('refuses quorum together with maxPriority', () => {
            const conn = new RecordingConnection();
            let caught: unknown;
            try { new Svc(context(conn), { queueType: 'quorum', maxPriority: 2 }); } catch (e) { caught = e; }
            expect(caught).toBeInstanceOf(InvalidQueueTypeError);
            expect(String((caught as Error).message)).toMatch(/quorum.*maxPriority|maxPriority.*quorum/);
            expect(conn.declaredQueues).toHaveLength(0);
        });

        it('refuses quorum from the environment together with maxPriority', () => {
            process.env.PROTOBUS_QUEUE_TYPE = 'quorum';
            const conn = new RecordingConnection();
            expect(() => new Svc(context(conn), { maxPriority: 2 })).toThrow(InvalidQueueTypeError);
        });

        it('allows classic together with maxPriority', () => {
            const conn = new RecordingConnection();
            const svc = new Svc(context(conn), { queueType: 'classic', maxPriority: 2 });
            expect((svc as any).listener.maxPriority).toBe(2);
        });

        it('refuses an unknown queueType option', () => {
            const conn = new RecordingConnection();
            expect(() => new Svc(context(conn), { queueType: 'stream' as any })).toThrow(InvalidQueueTypeError);
        });

        it('refuses an unknown PROTOBUS_QUEUE_TYPE', () => {
            process.env.PROTOBUS_QUEUE_TYPE = 'quorom';
            const conn = new RecordingConnection();
            expect(() => new Svc(context(conn), {})).toThrow(/PROTOBUS_QUEUE_TYPE/);
        });

        it('exports the error from the package root', () => {
            expect(ExportedInvalidQueueTypeError).toBe(InvalidQueueTypeError);
        });
    });
});

import Context from '../../lib/context';
import MessageService from '../../lib/message_service';
import ServiceProxy from '../../lib/service_proxy';
import { IContext } from '../../lib/context';
import { QueueType } from '../../lib/queue_type';
import { MGMT_URL, amqpUrlForVhost } from './helpers/broker';

/**
 * `queueType` against a real broker, on a vhost of this test's own whose
 * default queue type is classic (the RabbitMQ default).
 *
 * The regression this pins is the 2026-12-22 outage: queues created quorum,
 * services declaring without `x-queue-type`, and RabbitMQ refusing every
 * restart with 406 "inequivalent arg 'x-queue-type'". With `queueType:
 * 'quorum'` the same restart redeclares cleanly, and RPC, retry and events
 * keep working on quorum queues.
 */
const VHOST = `protobus-queue-type-${process.pid}`;
const base = new URL(MGMT_URL);
const auth = 'Basic ' + Buffer.from(`${decodeURIComponent(base.username)}:${decodeURIComponent(base.password)}`).toString('base64');
const origin = `${base.protocol}//${base.host}`;
const api = (path: string, init: RequestInit = {}) =>
    fetch(`${origin}${path}`, { ...init, headers: { Authorization: auth, ...(init.headers || {}) } });

const proto = `
syntax = "proto3";
package QT;
message Req { string action = 1; }
message Res { string result = 1; }
message Ping { string note = 1; }
service Svc { rpc run(QT.Req) returns (QT.Res); }
`;

class Svc extends MessageService {
    public failuresLeft = 0;
    public events: string[] = [];
    public eventFailuresLeft = 0;
    public get ServiceName(): string { return 'QT.Svc'; }
    public get ProtoFileName(): string { return ''; }
    public get Proto(): string { return proto; }
    public async run(req: any): Promise<any> {
        if (req.action === 'flaky' && this.failuresLeft > 0) {
            this.failuresLeft--;
            throw new Error('transient');
        }
        return { result: `ok:${req.action}` };
    }
}

interface Started { context: Context; svc: Svc; }
const open: Context[] = [];

async function start(queueType?: QueueType): Promise<Started> {
    const context = new Context();
    await context.init(amqpUrlForVhost(VHOST), []);
    open.push(context);
    const svc = new Svc(context as IContext, {
        queueType,
        retry: { maxRetries: 3, retryDelayMs: 200 },
        eventRetry: { maxRetries: 2, retryDelayMs: 200 },
    });
    await svc.init();
    await svc.subscribeEvent('QT.Ping', async (ev: any) => {
        if (svc.eventFailuresLeft > 0) { svc.eventFailuresLeft--; throw new Error('event transient'); }
        svc.events.push(ev.note);
    });
    return { context, svc };
}

async function stop(s: Started): Promise<void> {
    await s.svc.stopConsuming();
    await s.context.connection.disconnect();
    open.splice(open.indexOf(s.context), 1);
}

async function queue(name: string): Promise<any> {
    const res = await api(`/api/queues/${encodeURIComponent(VHOST)}/${encodeURIComponent(name)}`);
    return res.ok ? res.json() : undefined;
}

async function deleteQueues(): Promise<void> {
    for (const n of DURABLE) {
        await api(`/api/queues/${encodeURIComponent(VHOST)}/${encodeURIComponent(n)}`, { method: 'DELETE' });
    }
}

const DURABLE = ['QT.Svc', 'QT.Svc.Retry', 'QT.Svc.DLQ', 'QT.Svc.Events', 'QT.Svc.Events.Retry', 'QT.Svc.Events.DLQ'];

async function waitFor(check: () => boolean, ms = 5000): Promise<void> {
    const deadline = Date.now() + ms;
    while (!check()) {
        if (Date.now() > deadline) throw new Error('timed out');
        await new Promise(r => setTimeout(r, 50));
    }
}

let available = false;

beforeAll(async () => {
    try { available = (await api('/api/overview')).ok; } catch { available = false; }
    if (!available) return;
    await api(`/api/vhosts/${encodeURIComponent(VHOST)}`, { method: 'PUT' });
    await api(`/api/permissions/${encodeURIComponent(VHOST)}/${encodeURIComponent(decodeURIComponent(base.username))}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
    });
});

afterEach(async () => {
    for (const c of [...open]) { await c.connection.disconnect().catch(() => undefined); }
    open.length = 0;
    if (available) await deleteQueues();
});

afterAll(async () => {
    if (available) await api(`/api/vhosts/${encodeURIComponent(VHOST)}`, { method: 'DELETE' }).catch(() => undefined);
});

describe('queueType on a real broker', () => {
    it('quorum: every durable queue is quorum; RPC, request retry and event retry work', async () => {
        if (!available) return;
        const s = await start('quorum');
        for (const name of DURABLE) {
            const q = await queue(name);
            expect([name, q?.type]).toEqual([name, 'quorum']);
            expect(q.arguments['x-queue-type']).toBe('quorum');
        }

        const client = new ServiceProxy(s.context, 'QT.Svc');
        await client.init();
        expect(await (client as any).run({ action: 'plain' })).toEqual({ result: 'ok:plain' });

        // Two failures climb the .Retry ladder (TTL + dead-letter on a quorum queue) and succeed.
        s.svc.failuresLeft = 2;
        expect(await (client as any).run({ action: 'flaky' })).toEqual({ result: 'ok:flaky' });
        expect(s.svc.failuresLeft).toBe(0);

        s.svc.eventFailuresLeft = 1;
        await s.context.publishEvent('QT.Ping', { note: 'hello' }, 'EVENT.QT.Ping');
        await waitFor(() => s.svc.events.includes('hello'));
        expect(s.svc.eventFailuresLeft).toBe(0);

        // A restart redeclares every queue without a 406.
        await stop(s);
        const again = await start('quorum');
        expect((await queue('QT.Svc'))?.type).toBe('quorum');
        await stop(again);
    });

    it('reproduces the outage without queueType, and quorum fixes it', async () => {
        if (!available) return;
        await stop(await start('quorum'));
        // The vhost default is classic: a declare without x-queue-type is refused.
        await expect(start(undefined)).rejects.toThrow(/inequivalent arg 'x-queue-type'/);
        const ok = await start('quorum');
        await stop(ok);
    });

    it('unset: the queues are the vhost default (classic) with the pre-2.7.0 arguments', async () => {
        if (!available) return;
        const s = await start(undefined);
        const main = await queue('QT.Svc');
        expect(main.type).toBe('classic');
        // RabbitMQ 4.x records the vhost default it applied as x-queue-type on
        // the queue; everything else must be what 2.6.0 sent (nothing). What
        // the client SENDS is pinned byte for byte in test/unit/queue_type.test.ts.
        const { 'x-queue-type': _recorded, ...sent } = main.arguments;
        expect(sent).toEqual({});
        const { 'x-queue-type': _dlqRecorded, ...dlqSent } = (await queue('QT.Svc.DLQ')).arguments;
        expect(dlqSent).toEqual({});
        await stop(s);
    });
});

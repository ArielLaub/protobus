# Changelog

All notable changes to **protobus** are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.7.0] - 2026-12-22

### Security

- **protobufjs 8.8.1** (was ^8.7.2), protobufjs-cli 2.7.1. Fixes the three
  advisories on protobufjs 8.0.0–8.7.2: GHSA-vr58-973w-rrxh (unbounded
  recursion in `Any.fromObject`), GHSA-85hq-9rm8-3w8q (malformed input decoded
  across field and message boundaries) and GHSA-v773-3wx6-qc35 (oversized
  integer literals in ProtoJSON and Text Format).

### Added

- **`queueType: 'quorum' | 'classic'` for a service's queues.** On
  `IMessageServiceOptions`, or process-wide through `PROTOBUS_QUEUE_TYPE`
  (the option wins). Set, every durable named queue the service declares —
  `<Service>`, `<Service>.Events`, and the `.Retry` / `.DLQ` of each — is
  declared with that `x-queue-type`. Without it, a service could not restart
  against quorum queues on a vhost whose default type is classic: RabbitMQ
  compares a type-less declare with the vhost default and refuses it with
  406 "inequivalent arg 'x-queue-type'". Anonymous (exclusive) queues never
  carry it. Unset, the declarations are byte-identical to 2.6.0.
  `queueType: 'quorum'` together with `maxPriority` throws the new
  `InvalidQueueTypeError` at construction (quorum queues have no
  `x-max-priority`; their built-in high level is priority >= 5), as does an
  unknown value in the option or the environment. See
  [Queue Type](docs/guide/queue-type.md).
- **`CallOptions.mandatory` for fire-and-forget publishes.** A call made with
  `rpc === false` can pass `{ mandatory: true }` to be published with AMQP's
  `mandatory` flag: a message that reaches no queue is returned by the broker
  and the call rejects with `UnroutableError` instead of resolving. Without it
  (the default, unchanged) a fire-and-forget command to a missing queue is
  dropped behind a positive confirm, which is right for an event and wrong for
  a command whose loss must be retried. RPC requests stay mandatory regardless.

## [2.6.0] - 2026-10-13

A documentation and runtime-support release. The library code is unchanged
from 2.5.0.

A minor rather than a patch because the supported Node.js range moves: Node 20
is no longer accepted by `engines`.

### Changed

- **Node.js 22 or later.** `engines` now declares `>=22`, and CI tests Node 22
  and 24. Node 20 reached end of life in April 2026 and is no longer tested.

### Added

- **Bun is a supported consumer runtime.** CI runs the combat-game sample on
  Bun as well as Node, against a real broker. The library is still built and
  tested with Node; Bun runs the published package unchanged.

### Documentation

- **Every port in one place.** The README and the docs carry one list of the
  seven ports (TypeScript, Python, Go, C++, Java, C#, Rust), or a single
  pointer to it, instead of a different subset in each document.
  [protobus-java](https://github.com/ArielLaub/protobus-java) and
  [protobus-rs](https://github.com/ArielLaub/protobus-rs) are listed for the
  first time. Statements about what a cross-language test suite covers name
  the languages that suite actually runs.
- **Stale claims corrected.** The `ServiceProxy` instance-name and
  failed-event descriptions now match the code.
- **README restructured** to the outline shared across the ports, with a
  banner image.

## [2.5.0] - 2026-10-04

Five fixes, every open issue resolved, and documentation repositioned around
what protobus is for.

A minor rather than a patch, because two fixes change behaviour that code may
have relied on, even though the old behaviour was wrong:

- **Values that were silently mis-encoded now throw.** An invalid `timestamp`
  went out as 1970, and a `bigint` given as an unsafe `number` went out as the
  wrong amount. Both now raise a `RangeError` at the call site.
- **Generated names change for services not called `Service`.**
  `generate:types` declared every service as `Service`, with a `ServiceName`
  the bus does not use. Each service now keeps its own name and gets
  `<Name>ServiceName`. A package with one service still has `ServiceName` and
  `Service`, now with the right value. Regenerate, and update any skeleton
  that `implements <package>.Service`: that never compiled under `strict`.

protobus-go 2.0.0 is now stable and at parity with this port, and its CI runs
Go, TypeScript and Python against each other in both directions.

### Fixed

- **An enum given by name is encoded as that value, not as 0.** Decoding
  returns enums as value names (`enums: String`), but `buildRequest`,
  `buildResponse` and `buildEvent` encoded through protobufjs `create()`,
  which copies a name as-is; the encoder then wrote `0`. Every enum set by
  name silently became its first value, and a service relaying or echoing a
  decoded message corrupted every enum in it, TypeScript to TypeScript as
  much as across languages. Encoding now goes through `fromObject()`, which
  accepts a value name or number, in singular, repeated and map fields.
  Found by the protobus-go cross-language suite
  ([#40](https://github.com/ArielLaub/protobus/issues/40)).
- **The built-in scalars refuse input they cannot represent.** `timestamp`
  encoded an invalid `Date`, an unparseable string, `NaN` or `Infinity` as `0`
  (1970) and truncated a fractional millisecond; `bigint` accepted a `number`
  above 2^53 - 1, whose precision is already gone, and encoded the wrong
  value. All of these now throw a `RangeError` saying what to pass instead
  ([#25](https://github.com/ArielLaub/protobus/issues/25)).
- **A streaming handler that throws before returning its iterable answers the
  caller.** Argument validation or an eager `HandledError` in a handler that is
  a plain function, not a generator, escaped dispatch without the reply the
  connection layer sends, so the caller heard nothing and waited out its whole
  idle timeout for a stream that never started. The throw is now answered as
  the unary path answers one: a `HandledError` at once, anything else through
  the retry ladder with the error reply on its terminal path
  ([#29](https://github.com/ArielLaub/protobus/issues/29)).
- **`exportTS` keeps a dotted package whole.** It split a service's full name
  at its first dot, so `com.example.billing.Invoice` came out as
  `namespace com { interface example }`, losing both the package and the
  service. Every name is now resolved where protobuf puts it: the service in
  its package's namespace, and a referenced type in its own package's
  namespace, qualified from wherever it is used
  ([#26](https://github.com/ArielLaub/protobus/issues/26)).
- **`generate:service` and `generate:types` handle ordinary schemas.**
  `generate:service` read the schema with regular expressions: an rpc's
  empty `{}` body ended the service there, silently dropping every later
  method, and qualified or dotted names were missed. It now loads the schema
  with the library's own loader and writes a class per service, with an
  `async *` generator for each server-streaming rpc. `generate:types` renamed
  every service to `Service` and set `ServiceName` to `'<package>.Service'`,
  a name the bus does not use for, say, `service Math`; each service now keeps
  its name and gets a correct `<Name>ServiceName`. A package with one service
  still gets `ServiceName` and `Service`, now with the right value. The
  skeleton also stops declaring `implements <package>.Service`: that is the
  caller's proxy shape, which no server class satisfies, so the generated
  file never compiled under `strict`. It follows the documented pattern, a
  `ServiceName` getter, instead
  ([#27](https://github.com/ArielLaub/protobus/issues/27)).

## [2.4.0] - 2026-09-08

The first release to carry 2.3.0's contents as well: 2.3.0 was tagged in this
file but never published, so anyone upgrading from 2.2.0 gets both sets of
changes at once.

Eight findings from an external audit of 2.3.0. Four were reproduced defects,
one was a documented design limitation now given an opt-in remedy, and three
were documentation that had drifted away from, or overstated, what the code
does.

A minor rather than a patch: `eventRetry` is new API, and 64-bit scalars now
decode to a different type.

### Added

- **`eventRetry`: opt-in retry and dead-lettering for event handlers.** A
  failing event handler dropped its event, with no retry and no DLQ. The
  rationale for that was real (an unacknowledged delivery holds the prefetch
  and stalls the subscriber behind the first permanently-failing event), but it
  was presented as the only alternative to loss, and bounded retry with durable
  dead-lettering is a third option. Setting `eventRetry` on a service gives its
  event subscriptions the ladder its RPC queue already has: park on
  `<Service>.Events.Retry` for `retryDelayMs`, come back, and land on
  `<Service>.Events.DLQ` once the hops are spent. Off by default, because
  enabling it declares topology a running deployment does not have.

  The redelivery path is not the request path. A request's retry dead-letters
  back to `proto.bus`, which routes to one service queue; events fan out, so
  returning them through `proto.bus.events` would redeliver to every subscriber
  bound to the topic, including the ones that succeeded. The expired event goes
  to a per-subscriber topic exchange bound only to that listener's own queue.

  What it does not fix: handlers sharing a topic share one delivery, so a retry
  re-runs the ones that already succeeded. The event's `messageId` is preserved
  across every hop, which is what makes an idempotent handler possible.

### Fixed

- **An RPC deadline expiring during a publish confirm no longer kills the
  process.** The reply promise is created and its timeout armed before
  `publish()` is awaited, so a slow broker confirm let the timeout reject a
  promise nobody was holding yet. Under Node's default unhandled-rejection
  handling that terminates the caller, whether or not it catches `publish()`.
  The promise is now observed at creation and still returned intact, so every
  outcome reaches the caller. Arming the callback after the confirm instead
  would have reintroduced the fast-reply race it exists to prevent. The
  deadline's reach over the confirm, and the precedence between a publish
  failure, a disconnect and an expired deadline, are now documented on
  `publish()`.

- **Generated types describe what the runtime returns.** Three separate
  contradictions, all in code nothing had ever compiled:
  - `type Long = number` collapsed every 64-bit scalar to a number while
    decoding produced a protobufjs `Long` object.
  - A server-streaming method was declared `Promise<T>`, so
    `await proxy.watch()` type-checked and then returned an async iterator.
    Signatures now follow the schema's `responseStream` flag and carry the
    optional arguments `ServiceProxy` actually accepts.
  - The per-method type aliases were never exported, so the `Service` interface
    referred to members TypeScript could not see and the file did not compile
    at all. A consumer is now type-checked against generated output, including
    two cases that must fail.

- **`exportTS()` no longer throws on a schema containing an enum**, and carries
  the same corrections: enums as the string union the decoder produces, maps as
  records, server-streaming methods as iterables.

- **Custom types held as map values encode.** A map field's declared type is its
  *value* type, so `map<string, bigint>` looked like a plain bigint field and
  the whole map object went to the codec: `Cannot convert [object Object] to a
  BigInt`, and the request never left. Maps now convert per value, recursing
  into messages held in one. Keys are untouched and an empty map stays empty.

### Changed

- **BREAKING: 64-bit scalars decode to a decimal string.** `int64`, `uint64`,
  `sint64`, `fixed64` and `sfixed64` previously decoded to a protobufjs `Long`
  object, which no generated type described honestly and which compares and
  serialises unlike a number. Converting to `number` instead would corrupt
  anything past `Number.MAX_SAFE_INTEGER`. A decimal string is exact across the
  whole range, and is the answer protobuf's canonical JSON mapping reaches for
  the same reason. The wire bytes do not change; this is a JavaScript
  constraint, and a peer still decodes into its own native 64-bit type.
  Encoding still accepts a number or a string.

  Migration: `Number(value)` where the range is safe, `BigInt(value)` where it
  is not, and regenerate with `npx protobus generate`.

### Documentation

- **Comparative and performance claims that could not be backed are gone.** The
  framework comparison asserted "Message delivery: Guaranteed" for protobus and
  "Best effort" for three other projects, in configurations nobody had run,
  and it was not true of protobus either, which drops failed events by default
  and has one unconfirmed hop in its retry ladder. "Transport-agnostic
  frameworks can't use most of these" is contradicted by Nest's own RabbitMQ
  documentation. "3-10x smaller", "50+ packages" and "days, not months" had no
  measurement behind them. These are deleted rather than restated: replacing a
  wrong claim about someone else's library means owning a claim that ages every
  time they ship. Each alternative now links to its own documentation.

- **"No app-level protocol beyond serialize protobuf, publish to queue" was
  false by this repository's own source**, and was the most damaging line on
  the page: a reader porting to another language would have found the
  envelopes, the routing-key rule, the error encoding and the streaming headers
  the hard way. The porting argument is restated as what actually supports it:
  a small dependency surface and messaging behaviour that lives in RabbitMQ
  rather than in the library. The protocol is named and linked, and the fact
  that the cross-language test is excluded from the CI integration job is now
  disclosed where the interoperability claim is made.

- **The one hop protobus does not confirm is named.** A retried message crosses
  the broker twice; the second crossing is RabbitMQ's own dead-letter
  republish, which runs without internal publisher confirms and removes the
  message from the retry queue whether or not the target accepts it. Adds the
  transfer-by-transfer failure matrix, and records what RabbitMQ's at-least-once
  dead-lettering would require and why a classic retry queue does not have it.
  Not reproduced against a cluster; the section says so.

- **The streaming guide matches the implementation again.** The gRPC comparison
  listed server cancellation as roadmap while `CancelListener` ships; the
  backpressure section called client memory unreachable while the dispatcher
  enforces three bounds and fails a stream that crosses one; and the advice to
  use several proxy instances for independent reply queues does nothing,
  because the callback listener belongs to the Context's dispatcher.

- **64-bit decoding, map support for custom types, and `eventRetry`** are
  documented where each is used, with the generated-output example in the CLI
  reference regenerated from the generator rather than transcribed.

## [2.3.0] - 2026-09-02 (never published; shipped in 2.4.0)

Twelve findings from the documentation audit in
[#34](https://github.com/ArielLaub/protobus/pull/34), each of which came out of
executing a documented example against a real broker rather than reading the
code. Two of them turned out to be wrong about the library and are recorded
below as assessed and rejected; one was right but describes a deliberate design
decision, so it is documented rather than changed.

A minor rather than a patch: `CallOptions.messageId` is new API, and five types
that appear in public signatures are now exported.

### Added

- **`messageId` on `CallOptions`.** The package root and the 2.0 changelog both
  tell a caller to deduplicate on `messageId` after an ambiguous publish
  outcome, but there was no public way to set one: a republish minted a fresh
  UUID, so the second copy was unrecognisable as the same logical message and
  the documented recovery could not be carried out. The connection layer had
  always honoured a caller-supplied `properties.messageId`; only the public
  route was missing. Accepted as a trailing `options` argument by proxy
  methods, `Context.publishMessage()` and `MessageDispatcher.publish()`, and
  carried unchanged across every redelivery and every retry and DLQ hop. A
  blank id is refused with the new `InvalidMessageIdError` rather than falling
  back to a generated one, because an id derived from a field that turned out
  to be empty would give every attempt a different identity and no
  deduplication at all, silently.
- **`ServiceProxy` can address an instance-named service.** `MessageService`
  has always resolved `Combat.Player.player6` to the contract `Combat.Player`
  by trimming trailing segments; the proxy looked the name up verbatim and
  failed at `init()`, so the only way to reach one instance was to build the
  routing key by hand and give up the typed proxy entirely. It now resolves the
  same way. The routing key carries the **runtime** name, so the broker reaches
  that instance's queue, while the request envelope carries the **contract**
  method name, which is what the receiving service validates the body against.
  The two cannot be one string, which is why this was not a one-line change.
- **`MessageHandlerContext`, `MessageHandler`, `MessageHandlerResult`,
  `EventHandler` and `MissingProto` are exported from the package root.** All
  five appear in public signatures (`MessageHandlerContext` is the fourth
  argument of every service method, `EventHandler` the second argument of
  `subscribeEvent`), so every user was re-declaring them by hand against types
  the library was free to change underneath them. `MissingProto` is the first
  error a new service hits and could not be caught by type at all.
- **`registerType()` is idempotent.** Re-registering a name a factory already
  holds returns the message class it already generated and refreshes the
  codec, so the last definition of a name still wins. It previously failed with
  protobufjs's `duplicate name '<name>' in Root`, which meant
  `factory.registerType(BigIntType)` (the "to be safe" line, and the shape the
  README showed) broke startup instead of being the no-op it looks like. The
  one re-registration still refused is one that changes `wireType`, now with
  the new `CustomTypeConflictError`: the generated protobuf message is fixed at
  first registration, so accepting it would go on encoding in the original wire
  format while the caller believed it had changed.

### Fixed

- **A streaming call that times out idle returns its bytes to the process-wide
  allowance.** The idle-timeout handler set `stream.bufferedBytes = 0` and then
  called `cancel()`, but `cancel()` is what performs the release, so it
  subtracted zero. The memory itself was freed, so nothing leaked in the heap;
  what leaked was the *accounting*. `totalBufferedBytes` kept counting every
  abandoned stream forever, and once enough had timed out, healthy streams
  started failing with `StreamBackpressureError` against a process-wide bound
  they were nowhere near. Measured against a real broker in
  [#28](https://github.com/ArielLaub/protobus/issues/28): `0 → 2076 → 2076`,
  the count never dropping after the timeout. A reconnection resets the counter,
  which is what made this look intermittent and environment-dependent rather
  than monotonic. One function now owns the release. The other four release
  sites were checked and were already correct.
- **`stopConsuming()` cannot be undone by a reconnection.** It opened with
  `if (!this.consumerTag) return;`, and only past that guard cleared
  `_wasStarted` and detached the restorer. But `_onDisconnected()` deliberately
  clears `consumerTag` while preserving `_wasStarted`, so that a listener comes
  back when the broker does, which meant a SIGTERM arriving while RabbitMQ was
  disconnected returned immediately, leaving the listener still enrolled in
  restoration. A reconnection inside the drain window then saw
  `_wasStarted === true` and started consuming again, in a process that was
  shutting down, violating the first step of `RunnableService`'s shutdown
  contract, "stop taking new work". The shutdown state is now recorded
  unconditionally and first; only the broker-side `cancel()` is conditional on
  there being a tag and a channel to use. Still safe to call more than once and
  safe when already disconnected, as its contract promises.
- **Every error class sets its own `name`.** Twenty-four did not: declared as
  `class Foo extends Error {}`, they inherited `name` from `Error.prototype`
  and reported the literal string `'Error'`. That is the first thing
  `safeErrorSummary()` reads, so `x-last-error` on every retried and
  dead-lettered message reported `Error` for a whole family of distinct
  failures. The header exists to classify, and an unnamed class silently
  defeated it. Verified on the wire: a dead-lettered message now carries
  `x-last-error: TimeoutError`. `InvalidMethodError` had the subtler version of
  the same bug, inheriting `'ProtocolError'` from its base.
- **Retry and DLQ republishes keep `contentType`**, and `contentEncoding`,
  `timestamp`, `type` and `appId`, all lost the same way. Protobus does not let
  the broker move a failed message; it re-publishes it, building a fresh
  properties object by hand, so anything not copied is dropped on a path only
  reachable after something else has already gone wrong. 2.2.0 restored
  `priority` here; the sites were never audited as a set, and five more
  properties had gone the same way. They are now one named list,
  `CARRIED_PROPERTIES`, with `deliveryMode`, `expiration` and `userId`
  deliberately excluded for reasons recorded beside it.
- **A second `MessageFactory` no longer steals the built-in custom types from
  the first.** `BigIntMessage.$type` and `TimestampMessage.$type` are
  module-level singletons and protobufjs's `Namespace.add` *reparents*, so the
  second `init()` in a process took `bigint` and `timestamp` out of the first
  factory's root. Schemas that factory had already parsed kept working, because
  protobufjs resolves fields eagerly, so nothing failed until it parsed a new
  one, which then died at encode time with `no such Type or Enum 'bigint'`, in
  a factory that had done nothing wrong. Two `Context`s in one process is all
  it takes: a gateway bridging two vhosts, a test harness, a service rebuilding
  its context. Each root now gets its own copy of the built-ins, so there is
  nothing shared left to reparent. Found reviewing the `registerType` change
  above, which had removed the accidental repair the old code performed.
- **`registerType` verifies the root, not just its own bookkeeping.** Its
  return value is the caller's only signal that a type is usable, and the docs
  now point people here to make sure one is registered, so it must not report
  success while the root lacks the type.
- **`CallOptions.messageId` is bounded at 255 bytes**, which is what AMQP's
  `shortstr` holds. A longer id (easy to produce by concatenating request
  fields) was refused by amqplib from deep inside the publish path as a bare
  `TypeError` naming neither the call nor the id.
- **A failed error reply can no longer strand a message short of the DLQ.**
  Every terminal path answered the caller and then settled the message (reply,
  DLQ, ack; or reply, reject) on one `await` chain, so a reply publish that
  rejected took the settlement with it. The message was then neither
  dead-lettered nor rejected: it stayed unacknowledged holding a prefetch slot,
  and came back on the next channel to fail in the same place with its retry
  budget already spent, so it could never reach the DLQ, the one place an
  operator would look for it. The reply is now best-effort and logged; of the
  two, it is the one that may be lost, because the caller has a timeout while
  the DLQ is the only durable record.
- **`factory.parse()` before `factory.init()` fails loudly.** `init()` is what
  creates the root; before it, protobufjs was handed an undefined root, quietly
  made one of its own, parsed into it and dropped it on return. The call
  returned normally and the schema was not there, surfacing much later
  as a `no such Service` or a `MissingProto` in code that had plainly
  registered it. It now throws `NotInitializedError` naming the ordering.
- **`ServiceProxy.init()` raises `InvalidServiceNameError` for an unknown
  service.** protobufjs's `lookupService` throws its own `no such Service`
  before the guard meant to raise it could run, so the documented error was
  unreachable.

### Removed

- **`PublishMessageError`.** Never a root export, and nothing had constructed it
  since 2.1.0 stopped `ServiceProxy` collapsing every publish failure into it.
  A `catch` on it could not match anything. Match `PublishError` or a specific
  subclass.

### Deprecated

- **`StreamClosedError`**: never thrown, and scheduled for removal in 3.0. It
  is a root export, so it stays until a major. It was not revived because every
  ending it was meant to describe already has a defined outcome and none of them
  is this one: a disconnect raises `DisconnectedError`, a stall raises
  `StreamTimeoutError`, an `AbortSignal` cancellation deliberately ends the loop
  rather than raising, and iterating after `return()` reports `done` because the
  async-iterator protocol requires it. Repurposing any of those would change
  behaviour callers already depend on.

### Also worth knowing

Small consequences of the above that are unlikely to affect anyone, listed
because they are the kind of thing that is annoying to discover from a
stack trace.

- **A dead-lettered message now carries the original publish `timestamp`**, not
  the time it was dead-lettered, since `timestamp` is one of the properties now
  carried across the hop. `x-dlq-time` in the headers is the dead-letter time
  and always was.
- **On the no-retry branch** (retries disabled, or a `HandledError`), a failed
  error reply no longer leaves the message unacknowledged, so there is no
  longer a redelivery that gets a second chance to publish that reply. The
  caller learns of the failure by RPC timeout instead. The redelivery would
  also have re-run the handler's side effects, which is why this is the right
  way round.
- **`resolveContract` and `contractServiceName` are now reserved names** on
  `ServiceProxy`, so a `.proto` declaring an `rpc` with either name fails at
  `init()` with the existing collision error rather than silently clobbering a
  proxy member.
- **The rewritten error constructors declare `(message?: string)`.** Previously
  they were bare `class Foo extends Error {}`, whose implicit constructor
  forwarded every argument, so a consumer compiling against `lib: ES2022`
  could pass `{ cause }` as a second argument and have it stick. That argument
  is now dropped. Forwarding it is not expressible while this package compiles
  against `lib: ES2020`, where `Error` takes one argument and `ErrorOptions`
  does not exist; it will come back with the lib bump.

### Documentation

- **The security guide no longer claims that ordinary RabbitMQ permissions
  restrict routing keys.** `set_permissions`'s configure/write/read regexes
  match **resource names** (exchanges and queues), and every RPC publisher
  writes to the one shared `proto.bus` exchange, so write access to that
  exchange authorises any `REQUEST.*` key for any service. Restricting routing
  keys needs `set_topic_permissions`, a separate mechanism that must be
  configured explicitly; with none defined, publishing to a topic exchange is
  always authorised once resource access passes
  ([RabbitMQ access control](https://www.rabbitmq.com/docs/access-control)).
  The guide had been recommending per-service users as though isolation
  followed automatically. It now names both controls, with an example, and says
  how they compose with the routing-key/method binding added in 2.1.0, which
  is real defence in depth, but only once the broker side is actually
  configured. Five other places in the repo already said "topic permissions"
  correctly; the security guide was the lone dissenter.
- **Known Issues records that a failing event handler loses the event.** Event
  listeners ack late but register no retry options, so a throw takes the
  no-retry branch and the delivery is rejected without requeue: no retry ladder,
  no DLQ. This is deliberate (rejecting is what keeps the consumer alive
  instead of stalling the whole listener behind one permanently-failing event)
  and was already set out under delivery guarantees, but Known Issues listed
  only cooperative cancellation and missing tracing, and this is more
  consequential than either. Recorded as a limitation, with a pointer to the
  full treatment.

### Assessed and rejected

Recorded here because a rejected finding that travels onward as a "known issue"
is how a false claim ends up in two codebases.

- **`PROTOBUS_EXPOSE_INTERNAL_ERRORS` defaulting to `true` is not a defect.**
  The rationale is written above the setting in `lib/config.ts`. A protobus
  caller is another of your own services, inside the trust boundary and already
  holding the broker credentials; an error crossing service to service is an
  internal detail moving between components that already trust each other, not
  a disclosure. The genuinely leaky surfaces (headers, retention, dashboards,
  queue browsers) are redacted unconditionally through `safeErrorSummary`,
  independent of this flag, and the escape hatch exists for the one case that
  matters. Flipping it would make errors opaque in every existing deployment to
  defend a boundary that is not crossed.
- **A failing event handler is not "dropped silently" through an oversight.**
  It is discarded deliberately, and the docs have said so since #34. Measured
  against a real broker in `test/integration/event_failure_semantics.test.ts`:
  five events whose handler throws are each delivered exactly once, the
  `.Events` queue is empty afterwards, no `.Events.DLQ` exists, and a healthy
  event published after all five is still processed. The reject is what keeps
  the consumer alive: leaving the message unacknowledged instead would hold
  the prefetch (`DEFAULT_PREFETCH`, **1** unless `maxConcurrent` is set) and
  stall the listener completely behind the first permanent failure. Losing the
  event is the deliberate trade for not deadlocking the subscriber. It remains
  a real gap (a durable queue and a persistent message, and a transient
  failure still loses the event), but giving events a retry ladder would
  declare new queues in every existing deployment and change delivery semantics
  for every consumer running against the current behaviour. That belongs in an
  opt-in or a major, not in a minor. The behaviour is now pinned by that test,
  so the day it changes, it changes deliberately.

## [2.2.0] - 2026-09-01

Opt-in RabbitMQ message priority, so a control message can overtake bulk traffic
on a service's single request queue.

Protobus binds one queue per service to `REQUEST.<ServiceName>.*`, so every
method a service serves shares that queue and RabbitMQ delivers it FIFO. A
service whose "start the job" RPC fans out one message per user onto its own
queue therefore puts the *next* control message behind the entire fan-out: with
a 5,232-message backlog, three subsequent control calls were accepted and all
three failed at exactly their deadline while every replica was healthy. The
alternative fix (a second service to own a second queue) adds a deployment
unit to solve an ordering problem. Priority solves it on the queue that exists.

Added in lockstep with [protobus-py](https://github.com/ArielLaub/protobus-py);
the option names, validation ranges and constants are identical in both, and the
two were checked against a live broker running both ports at once: a TS
publisher's priority is honoured by a Python consumer's queue, and each port
redeclares the other's priority queue without a 406.

One byte-level difference between the ports pre-dates this change and is left
alone: protobus-py always sets `priority: 0` on an unprioritised message
(aio-pika normalizes it), while this port omits the property. RabbitMQ treats
absent and 0 identically, so the behaviour matches even though the bytes do not.

### Added

- **`maxPriority` on `IMessageServiceOptions`.** Declares the service's request
  queue with `x-max-priority`. An integer 1-255, validated at construction so a
  bad value fails before any broker I/O rather than as a 406 that closes the
  shared channel.
- **`priority` on the new `CallOptions`**, accepted as a trailing `options`
  argument by proxy methods, `Context.publishMessage()` and
  `MessageDispatcher.publish()`. An integer 0-255.
- **`Config.PRIORITY_NORMAL` (0), `PRIORITY_HIGH` (1), `PRIORITY_CONTROL` (2)
  and `RECOMMENDED_MAX_PRIORITY` (2)**, with `Config` itself now exported from
  the package root. The recommended range is deliberately tiny: RabbitMQ builds
  internal structures per priority level, so a large range costs memory and
  throughput and buys nothing.
- **`InvalidPriorityError`**, exported from the package root. Raised for a
  non-integer or out-of-range priority. amqplib encodes the priority in one byte
  and silently truncates (`1.5` reaches the broker as `1` with no error), so
  this is validated rather than delegated to the driver.

### Backward compatibility

Priority is **off unless asked for**, and each of these is pinned by a test:

- With `maxPriority` unset, `x-max-priority` is absent from the queue arguments
  entirely, not present-and-undefined. An existing service declares `{}` (or
  `{'x-message-ttl': …}`) exactly as before and its queue redeclares cleanly.
- With no `priority` given, no `priority` property is set on the message.
- A `priority` published to a non-priority queue is ignored by the broker, not
  rejected (verified against RabbitMQ 3), which is what lets a new publisher run
  against an old consumer. The reverse direction works because an unset priority
  is 0, which is `PRIORITY_NORMAL`.
- No existing signature changed; `maxPriority` and `options` are additive.

The `<Service>.Retry` and `<Service>.DLQ` queues are deliberately untouched.
Dead-lettering preserves a message's priority property, so a retried message
re-sorts correctly on its way back into the main queue, which keeps enabling
this a one-queue migration rather than a three-queue one.

**⚠️ Enabling `maxPriority` on a service that has already run against a broker
requires an operator to drain and delete its main queue first.** RabbitMQ fixes
queue arguments at declare time; adding `x-max-priority` to an existing queue is
a 406 `PRECONDITION_FAILED` that closes the channel, and protobus shares one
connection across every listener in a process. The service fails loudly on
startup rather than silently ignoring the setting. See
[Message Priority](docs/advanced/priority.md) and Procedure A in
[Queue Migration](docs/advanced/queue-migration.md).

### Fixed

- **A re-published message keeps its priority.** Protobus does not let the
  broker move a failed message; it re-publishes it onto the retry exchange (and
  onto the DLQ once retries are exhausted) building a fresh properties object by
  hand. `priority` was not among the properties copied, so a control message that
  failed once came back at priority 0 and queued behind the whole bulk backlog:
  the exact failure this feature exists to prevent, reachable only after
  something else had already gone wrong. All three re-publish sites now carry it,
  and a message that had no priority still gains none. Found by the protobus-py
  port hitting the same bug in its own retry path.
- **`maxPriority` with `lateAck: false` is now refused** instead of silently
  doing nothing. RabbitMQ applies no QoS prefetch to an auto-ack consumer, so the
  broker hands it the entire backlog and priority has nothing left to reorder.
  The default (`lateAck: true`, prefetch ≥ 1) is unaffected.

### Known limitation

Priority reorders messages **still in the queue**; it cannot reach one the
broker has already prefetched into a consumer. With prefetch `N` across `R`
replicas, up to `N × R` bulk messages can still sit ahead of a control message,
and while the consumer is saturated that bound is an equality, not just a limit:
measured against a 50-message backlog, the control message is handled at index
1, 5 and 20 for a prefetch of 1, 5 and 20 respectively. `maxConcurrent` is
therefore the width of the window priority cannot see into. The integration test
demonstrates the limit rather than hiding it: with prefetch 1, a control message
published after 20 bulk messages is handled second, not first. This is a change
of scale (thousands down to single digits), not a guarantee.

### Documentation

- New [Message Priority](docs/advanced/priority.md) guide: usage, the four
  backward-compatibility guarantees, the prefetch limitation stated plainly, and
  the migration procedure for an existing queue.
- [Queue Migration](docs/advanced/queue-migration.md) now covers three options
  rather than two, and notes that `maxPriority` is the one most likely to be
  added to a service already in production.
- `maxPriority` documented on [MessageService](docs/api/message-service.md); the
  [ServiceProxy](docs/api/service-proxy.md) method signature now documents all
  five parameters, `rpc` and `timeoutMs` included, which were undocumented.

## [2.1.0] - 2026-08-22

A second security and performance audit, and its remediation. Two independent
reviews of 2.0.0 were run and reconciled; every finding below was reproduced
with a failing test before it was fixed, and the tests are in the suite.

**Versioning.** Five of these changes are breaking under a strict reading of
semver, and are marked as such below. This is a minor release because 2.0.0 has
no adopters: the upgrade path is 1.4.1 → 2.1.0, and **Breaking changes** is
the migration list for it.

### Fixed: security

- **A `bigint` field wider than its wire format is rejected instead of
  decoded.** `BigIntType.decode()` accumulated with one bigint shift per byte,
  making it quadratic in the input length while the encoder only ever produces
  32 bytes. Decoding runs inside `decodeRequest()`, ahead of the routing-key
  check and any handler, so a peer holding nothing more than the ordinary right
  to call a service could stall the whole process with a single message: 256
  KiB blocked the event loop for 5.4 seconds, 1 MiB for 84. **Breaking:** a
  bigint carrying more than 32 bytes now raises `RangeError`. Nothing this
  library encodes can produce one.
- **Request dispatch is bound to the service's own contract.** The handler was
  chosen with `this[lastSegment(request.method)]` while the schema was resolved
  positionally from the same name. The two disagreed, and neither was checked
  against the methods the service declares, so a publisher could append a
  segment to reach an inherited framework member, name another loaded service's
  method to have its payload parsed under a foreign schema, or reach a
  framework member through a declared-but-unimplemented rpc. The envelope is
  now validated before the payload is interpreted, and dispatch resolves only
  against what the subclass itself implements. **Breaking:** a body method that
  is not a declared method of the receiving contract is answered with
  `InvalidMethodError` rather than dispatched.

### Fixed: delivery contract

- **`ServiceProxy` raises delivery errors as they stand.** Every failure was
  replaced with a generic `PublishMessageError`, discarding the distinction the
  publish path exists to report: `UnroutableError` and `PublishNackedError`
  are definite and safe to retry, `PublishConfirmTimeoutError` and
  `ChannelClosedError` are ambiguous and retrying either can duplicate. The
  catch covered the reply wait too, so `RpcTimeoutError` and
  `DisconnectedError` went the same way, along with the `messageId` that makes
  deduplication possible. Since `ServiceProxy` is the API most callers use, the
  typed errors and the retry guidance in `docs/advanced/security.md` were both
  unreachable in practice. **Breaking:** match on `PublishError` or a specific
  subclass instead of `PublishMessageError`.
- **`messageId` survives retry and DLQ hops.** 2.0.0 told consumers to
  deduplicate on it, but the retry and DLQ publishes passed none, so a fresh
  UUID was minted at every hop, absent from precisely the path that produces
  the duplicates it was meant to resolve. It is also now on
  `MessageHandlerContext`, alongside `redelivered`, so a handler can read it.

### Fixed: resource lifetime

- **A streaming call has one deadline that owns its cleanup.** The pending
  entry was created by `publishStreaming()` but the idle timer was only armed
  inside `next()`, so a call that was never iterated held its entry and
  everything the server sent into it for the life of the process. The abort
  listener was attached with `once` and never removed, so a signal reused
  across calls (a per-session `AbortController`) accumulated one listener per
  completed call, each keeping its buffer reachable. And the idle path cleared
  local state without sending a cancel, unlike `return()` and `throw()`,
  leaving the producer generating for a caller that had stopped listening. A
  signal already aborted when the call is made now publishes nothing at all.
- **`STREAM_MAX_TOTAL_BUFFERED_BYTES`** (default 256 MiB) bounds buffered bytes
  across all streaming calls on a dispatcher. The per-call limit said nothing
  about a process holding many at once, where five streams inside their own
  limits are 320 MiB into the heap.

### Fixed: reliability

- **Reconnection announces itself only once the topology is back.**
  `reconnected` fired the moment the socket returned while every component
  restored itself in an async listener nobody awaited, so `isConnected` read
  true with channels gone and queues neither re-declared nor re-bound. A
  restore that failed reported through an `error` event with no subscriber,
  producing an unhandled rejection and a half-restored listener beside a
  connection that believed it was fine. Components now register a `Restorer`;
  the connection runs them in order and announces itself only once they all
  resolve, and discards a generation it cannot restore. **Breaking:**
  `reconnected` now fires after restoration, and a publish issued during a
  reconnection waits for it (bounded by `CONNECTION_READY_TIMEOUT_MS`) rather
  than throwing `NotConnectedError`, and may reject with `NotReadyError`.
- **An AMQP heartbeat is set rather than left to the broker.** `connect()`
  passed no options, so the interval was whatever RabbitMQ proposed: 60
  seconds, and amqplib closes after two missed ones, putting worst-case
  detection of a peer that vanished without closing its socket at about two
  minutes. **Breaking:** connections negotiate a 30-second heartbeat unless the
  URL already carries one; `?heartbeat=0` opts out.
- **The event router keeps every pattern registered on it.** A trie node held a
  single value that was never overwritten, so a second subscriber to the same
  topic was silently discarded; the same slot was written along the whole path,
  so "is this a registered pattern" was approximated as "has no children",
  meaning subscribing to `EVENT.Order.Shipped` silently stopped `EVENT.Order`
  matching anything. Both were silent, with the binding still in place and the
  broker still delivering.

- **A drain waits for handlers, not just deliveries.** The processing timeout
  settles a delivery while leaving its handler running, because JavaScript
  cannot preempt one. Shutdown therefore reported "in-flight messages drained"
  and went on to run the cleanup hook and close the connection while user code
  was still mid-transaction against the resources being torn down.
- **`stopConsuming()` survives a reconnection.** It cleared the consumer tag
  but not the started flag, so a reconnection landing mid-drain restored the
  consumer and the shutdown began taking new work again.
- **A message that cannot be understood is answered, not retried.**
  `decodeRequest()` ran outside any try, so an undecodable body threw, was
  classified as infrastructure failure, and went through three redeliveries and
  a DLQ publish: five broker operations and a DLQ entry for bytes that fail
  identically every time, while the caller waited out its RPC timeout. New
  `ProtocolError` (a `HandledError`) is raised instead and answered
  immediately; `InvalidMethodError` is now one too.

### Fixed: correctness

- **Fully-qualified method names are parsed from the right.** The service was
  taken from the first two dot-separated segments, which assumes a
  single-segment package: `package com.example.billing` made every call resolve
  the service as `com.example`. Leaving the trailing segments unexamined is
  also what let a name carry extra ones unnoticed.
- **Timestamps before 1970 round-trip.** The `Long` high word was read as
  unsigned, so every pre-epoch instant reconstructed far enough out of range to
  produce an `Invalid Date`, which then propagated silently into application
  data.
- **`buildResponse()` no longer resolves the method when encoding an error.**
  The lookup was unnecessary on that path (the method is only a label), and it
  made a failure that is *about* an unknown method impossible to report,
  leaving the caller to wait out its full RPC timeout.
- **A channel teardown no longer drives the outstanding-confirm counter
  negative.** Closing zeroed it while each publish still ran its own
  decrement, leaving the count negative by however many were in flight and the
  bound ineffective afterwards.
- **A stale `basic.return` cannot fail a later publish.** A return arriving
  after its own publish gave up stayed in the returned set forever and was then
  read as the verdict on the next publish reusing that `messageId`, which
  carrying a stable id across retries makes routine rather than rare.
- **A confirmed publish waiting on a full write buffer is not reported as
  unconfirmed.** The confirm deadline kept running through the drain wait, so a
  publish the broker demonstrably accepted could surface as
  `PublishConfirmTimeoutError`, an ambiguous outcome, inviting the retry that
  duplicates it.

### Added

- `AMQP_HEARTBEAT_SECONDS` (default 30), `CONNECTION_READY_TIMEOUT_MS`
  (default 30000) and `STREAM_MAX_TOTAL_BUFFERED_BYTES` (default 256 MiB).
- `ProtocolError`, exported from the package root, along with
  `InternalServiceError` and `StreamSequenceError`, the latter thrown since
  streaming shipped but never reachable for an `instanceof` check.
- `NotReadyError`, and the `Restorer` hook a custom `IConnection` implements to
  take part in restoration. `registerRestorer`, `isReady` and `whenReady()` are
  optional on `IConnection`, as `cancelStream()` already was, so an
  implementation predating them still satisfies the interface and falls back to
  the event.
- `messageId` and `redelivered` on `MessageHandlerContext`.
- `MessageFactory.splitMethodName()`, `getServiceMethodNames()`,
  `decodeRequestEnvelope()` and `decodeRequestPayload()`.

### Documentation and tooling

- The environment-variable reference listed 4 of the 21 settings actually read.
  All of them are now documented, grouped, with the distinction between the
  server-side `MESSAGE_PROCESSING_TIMEOUT` and the caller-side
  `RPC_CALL_TIMEOUT_MS` spelled out: both default to 10 minutes, but a server
  can keep retrying a request for roughly 40 while its caller has long given up.
- `maxConcurrent` was documented in four places as an overridable getter
  defaulting to "unlimited". It is a constructor option, it defaults to 1, and
  unlimited is not available. The streaming implication is called out, and the
  token-stream sample no longer ships on the default.
- `registerType()` is documented as process-wide, which it has always been:
  the codec goes into protobufjs's module-level wrapper table, shared by
  everything in the process.
- `known-issues.md` still described graceful shutdown as missing, two releases
  after it shipped. The streaming notes still claimed no chunk deduplication.
- `npm run test:integration` reported the exit status of `docker compose down`,
  so a failing suite exited 0.
- The publishing job no longer fetches an unpinned `npx semver` while holding
  the OIDC identity, the one thing that workflow otherwise takes care never
  to do.

### Notes

- Review of this branch found one regression it had introduced and two latent
  faults, all fixed here: a socket dropping *during* reconnection could fork
  into two live connections, because the re-entrancy guard was stood down when
  the socket came up rather than when restoration finished, leaving the loser
  orphaned open with live consumers on it, and announcing `reconnected` twice.
  A non-async handler throwing synchronously leaked the new handler count, so
  every later drain waited out its full timeout. And a listener stayed
  available for restoration between `stopConsuming()` and `close()`; the fix
  for which then had to be made symmetric, since `stopConsuming()` followed by
  `start()` is legal and left the listener out of restoration for good.
- An aborted stream ends its loop rather than raising, matching `break`. That
  is deliberate, and now documented along with how to tell an early stop from a
  clean finish.
- 293 unit tests and 48 integration tests, from 213 and 46. The two new
  integration tests exercise recovery against a real broker: the connection is
  severed from the broker side, and the reconnection is verified to be
  announced only once the topology is back, with a publish issued mid-outage
  completing rather than failing.
- CI publishes the RabbitMQ management port, which the recovery test needs to
  produce a disconnect the client actually observes. Stopping the container is
  not usable for this: Docker's port forwarder keeps the port accepting behind
  a dead container, so the client socket never breaks.

## [2.0.0] - 2026-08-11

Remediation of the 2026-08-11 security and stability audit. The theme is making
each asynchronous boundary **truthful**: a publish completes on a broker
confirm, routing failures are observable, and acknowledgements happen only
after a durable handoff.

**Upgrading from 1.4.1.** Versions 1.4.2 and 1.5.0 were never published to npm;
their fixes are included here, so the real upgrade path is 1.4.1 → 2.0.0.

This is a major release because the delivery contract changed. Most source-level
APIs are unchanged, but four things are breaking: protobufjs 8, proto3
zero values decoding as `0` rather than `undefined`, the new cancellation
exchange, and Node >= 20. Read **Breaking changes** and **Changed behaviour**
before upgrading; the proto3 one can alter which branch your code takes without
raising an error.

### Changed behaviour: delivery semantics

- **`publish()` now resolves on a broker confirm, not a local buffer write.**
  Channels are opened with `createConfirmChannel()`. Previously `await
  publish(...)` resolved as soon as amqplib accepted the bytes into its own
  write buffer, so it could report success for a message RabbitMQ never
  received. A resolved publish now means the broker confirmed it, routing
  succeeded where `mandatory` was requested, and the write buffer drained.
- **Publishes take a broker round-trip.** Anything that assumed `publish()`
  returned before the message could be delivered is now racy; that was an
  artifact of unconfirmed publishing, never a guarantee.
- **RPC requests are published `mandatory`.** A request that routes nowhere
  (no service bound to the key) now fails immediately with `UnroutableError`
  instead of waiting out the full RPC timeout. Events are deliberately *not*
  mandatory: an event with no subscribers is normal.
- **The reply is published before the request is acknowledged.** The previous
  order acked first, so a crash in between lost the response with the request
  already settled and unable to be redelivered.
- **Retry and DLQ handoffs are confirmed before the original is acked.** These
  bypassed the publish path entirely via `channel.sendToQueue`, so the only
  remaining copy of a failing message could be dropped.

### Added

- `PublishError` and subclasses `PublishNackedError`, `UnroutableError`,
  `PublishConfirmTimeoutError`, `ChannelClosedError`, all exported from the
  package root. **`PublishConfirmTimeoutError` and `ChannelClosedError` are
  ambiguous outcomes** (the broker may or may not have stored the message), so
  retrying either can duplicate. Every publish carries a stable `messageId`
  (preserved if the caller supplies one) for consumers to deduplicate on.
- `PUBLISH_CONFIRM_TIMEOUT_MS` (default 30000) and `MAX_OUTSTANDING_CONFIRMS`
  (default 256) bound how long a confirm is awaited and how much unconfirmed
  work may be in flight per channel.
- `STREAM_MAX_BUFFERED_CHUNKS` (default 1024) and `STREAM_MAX_BUFFERED_BYTES`
  (default 64 MiB) bound a streaming call's buffer. `StreamBackpressureError`
  has been exported since streaming shipped but was previously unreachable.

### Added: stream cancellation

- **A cancelled stream now stops the producer.** Breaking out of a `for await`
  sends a cancellation notice to the server, which aborts the handler's
  `AbortSignal` and stops publishing. A handler that watches its signal stops
  doing the work; one that ignores it runs to completion but talks to nobody.
- **`{ signal }` option on streaming calls.** `break` only acts once the next
  chunk arrives, which is no use when the decision is made elsewhere, such as a Stop
  button in another request handler, or a client that disconnected. An
  `AbortSignal` fires immediately and composes with an HTTP request's own
  signal. Appended as a trailing optional argument, so existing calls are
  unchanged.
- **Handlers receive the framework context as a 4th argument**, carrying
  `signal` and `routingKey`. Previously only the raw connection API exposed it,
  so cooperative cancellation was impossible from a `MessageService`.
- **Delivery is best effort.** The notice is published once and never retried;
  if it is lost the producer runs to completion, exactly as before. Callers who
  need certainty should re-cancel when chunks keep arriving; the framework
  does not choose that policy for you.
- Cancellation travels over a new **fanout** exchange (`proto.bus.cancel`) with
  one exclusive auto-deleting queue per process, so every replica hears it and
  the one holding the correlation ID acts. A routed queue would deliver to one
  replica at random. If broker permissions forbid declaring the exchange, the
  service warns and runs without cancellation rather than failing to start.
- `sample/tokenStream/` demonstrates it against a real broker: 15 tokens
  generated with a Stop button, 9 with `break`, 246 uncancelled.

### Fixed: data corruption

- **proto3 zero values decoded as `undefined`.** proto3 omits any scalar equal
  to its default from the wire, and decoding did not supply the default, so a
  legitimate `0`, `""` or `false` arrived as `undefined`, indistinguishable
  from a field nobody set. A turn index of `0`, a count of `0`, an empty
  string: all silently lost. Decoding now passes `defaults: true`.

  Callers that tested `=== undefined` to detect an absent scalar will now see
  the proto3 default instead. proto3 has no field presence for scalars, so that
  test could never have been reliable; use a wrapper type or `optional` if you
  need to distinguish unset from zero.

- **A schema could not be registered twice under different service names.**
  Registration was keyed on the service name, so several instances sharing one
  `.proto` under distinct runtime names (`Combat.Player.player1`, `…player2`)
  re-parsed it and hit a protobufjs duplicate-name error. Schemas loaded from a
  proto directory are now recognised too. Conflicting definitions are still an
  error; identical schema text is a no-op.

- **A redelivered message clobbered the in-flight bookkeeping of its own
  earlier attempt.** RabbitMQ can have the same message in flight twice, and
  per-delivery state was keyed by correlation ID alone, so one attempt's
  cleanup removed another's entry, leaving cancellation with nothing to find.
  Each attempt now holds its own handle; cancelling stops every attempt for
  that correlation ID.

- **Dispatch checks rejected services whose runtime name differs from the name
  in their `.proto`.** The method-vs-routing-key and service-ownership checks
  are now expressed against the routing key, so addressing many instances of
  one schema works. Both security properties are unchanged: a request must
  belong to this service, and the method in the body must be the method the
  routing key names.

### Fixed: graceful shutdown

- **Cleanup ran while consumers were still delivering.** The sequence is now:
  stop accepting new messages (cancelling consumers but keeping channels open),
  drain in-flight work, then run the user's `cleanup()` hook, then close. A
  request could previously arrive after the handler's database connection had
  been closed.
- **In-flight handlers were never awaited.** `Connection.inFlightDeliveries`
  and `drainInFlight(ms)` are new; shutdown waits up to
  `SHUTDOWN_DRAIN_TIMEOUT_MS` (default 30000) and reports what it abandoned.
  Anything still running stays unacknowledged and is redelivered.
- **`process.exit()` truncated pending output.** Shutdown now sets
  `process.exitCode` and lets the event loop drain, with a bounded backstop
  (`SHUTDOWN_EXIT_GRACE_MS`, default 5000) that forces the exit if something
  else keeps the process alive.
- `MessageService.stopConsuming()` and `BaseListener.stopConsuming()` are new
  and public, for callers running their own shutdown sequence.

### Fixed: streaming

- **A lost chunk produced a silently truncated stream.** The server has always
  stamped `x-protobus-seq`; nothing read it. The client now validates the
  sequence, raising `StreamSequenceError` on a gap and dropping duplicates
  (broker redeliveries) rather than yielding them twice. A peer that sends no
  sequence header is unaffected, so 1.x servers keep working.

### Fixed: CLI

- `generate-types` used a fixed `.protobus-temp` directory and removed it with
  a recursive force delete, so concurrent runs clobbered each other and a
  pre-existing directory of that name was destroyed. It now uses `fs.mkdtemp`
  under the system temp directory.
- Reusable CLI functions threw `process.exit()` from inside library code,
  making them uncallable from a script or a test. They now throw; only the
  command wrapper exits.
- Service names from argv are validated (`assertSafeServiceName`) before being
  interpolated into paths. A name containing separators or `..` previously
  wrote outside the configured proto and services directories.

### Fixed: connection lifecycle

- **Concurrent `connect()` calls each opened a socket.** The slower one
  overwrote the handle, orphaning a live broker connection with no reference
  left to close it. Connects are now single-flight, shared with the reconnect
  timer so a manual connect racing an automatic retry cannot double up.
- **A manual `disconnect()` could be undone by an in-flight reconnect.**
  Clearing the reconnect timer cannot stop an attempt that has already fired,
  so a connection torn down deliberately came back up moments later. Teardown
  now bumps a generation token; a connect completing against a stale
  generation closes itself instead of installing.
- **The reconnection log always said "after 0 attempts".** A successful
  connect zeroes the counter, and the message read it afterwards. It now
  reports the real count however long the outage lasted.

### Fixed: information exposure

- **Message and event payloads were logged at `warn`, which is on by default.**
  The unhandled-message and unhandled-event handlers serialised whole bodies;
  `JSON.stringify` on a Buffer renders it as `{"type":"Buffer","data":[...]}`,
  so the payload reached the log as decimal bytes. Both now log size, type and
  correlationId only.
- **`x-last-error` carried raw exception text into retry and DLQ metadata**,
  where it persists in a queue and is read by dashboards and queue browsers.
  It now carries a `safeErrorSummary`: error class and `code`, never the
  message. A `HandledError` is deliberately exempt: its message is something
  the service chose to publish.

### Added: optional hardening

- `PROTOBUS_EXPOSE_INTERNAL_ERRORS` (**default `true`**, matching 1.x) controls
  whether an unhandled error's message reaches the caller. The audit
  recommended suppressing it by default; that was reconsidered because a
  protobus caller is another of your own services, already inside the trust
  boundary and already holding the broker credentials, unlike logs and DLQ
  metadata, which escape into systems with looser access control and are
  redacted unconditionally above. Set it to `false` where that assumption does
  not hold, chiefly a gateway relaying errors to untrusted clients. Callers
  then receive a generic message plus the correlationId while the real error
  still reaches the service's own log. `HandledError` always crosses either way.

### Fixed

- **A reply could be dropped and the caller left waiting out its timeout.** The
  dispatcher registered its reply callback *after* awaiting the publish. Once
  publishes took a broker round-trip, a fast service could answer before the
  callback existed, and `_onResult` discarded the reply. The callback is now
  armed before publishing, and released if the publish fails.
- **A failed settlement could terminate the process.** amqplib does not await
  the consume callback, so a rejection escaping it became an unhandled
  rejection. Settlement now publishes (reply, retry, DLQ) and can legitimately
  reject; failures are logged and the message is left unacknowledged for
  redelivery.
- **The streaming idle timeout leaked its pending-stream entry.** A rejecting
  `next()` never triggers `return()`/`throw()`, so the entry and its buffered
  chunks were retained for the dispatcher's lifetime. The park timer is also
  cleared when a chunk arrives rather than left to fire.
- **The RabbitMQ connection URL was logged with its credentials.** `redactUrl()`
  replaces the password while keeping scheme, user, host, port and vhost.

### Security

- **protobufjs upgraded 7.x → 8.x** (runtime and `protobufjs-cli` together).
  This clears the advisories in the locked 7.5.4 tree and breaks a peer
  deadlock: no `protobufjs-cli` newer than `2.0.0` supports protobufjs 7.x, and
  because `protobus generate-types` loads the CLI at runtime, consumers
  following its own install instructions hit a hard `ERESOLVE`. Production
  dependencies now audit clean.
- **CI gates releases.** `publish.yml` previously ran only lint, typecheck and
  build; neither the unit suite nor the RabbitMQ integration suite ran before
  publishing. A new `ci.yml` runs unit tests on Node 20/22/24, integration
  against a RabbitMQ service container, a tarball-contents assertion, and a
  production dependency audit; the publish job now depends on it. Publishing
  moved to Node 24 (trusted publishing needs Node ≥22.14 / npm ≥11.5.1) and
  third-party actions are pinned to commit SHAs.
- **The packed tarball is asserted; it was previously only printed.** `protobus@1.2.1`
  through `1.4.1` shipped a `.env` containing a live `NPM_TOKEN`; that token has
  been revoked. A test now fails the build if anything outside the allowlist
  (or matching a secret pattern) would be published.

## [1.5.0] - 2026-08-03 (never published)

Released as part of 2.0.0 rather than to npm. Recorded here because the commits
exist and 2.0.0 contains this work.

Audit follow-up: bug fixes, no new features. Every new parameter is optional and
no existing signature changed incompatibly.

Two caveats for anyone upgrading. `ServiceCluster` was **removed** (see
**Removed** below). It was released as a minor rather than a major because it had no
known users. And three behaviours deliberately changed because the old
behaviour was silently wrong; see **Changed behaviour**.

### Fixed: data corruption

- **Custom types nested inside a sub-message were silently encoded as zero.**
  `messageNeedsPreprocess` only recursed into fields protobufjs had already
  resolved, and protobufjs resolves lazily, so on the first call a nested
  `bigint`/`timestamp` field looked like a scalar, preprocessing was skipped,
  and the value went out empty. The decision was then cached, making it
  permanent for the process. A `bigint` one level deep round-tripped as `0`.
- **Self-referential message types crashed the encoder.** `message Tree { Tree
  child = 1; }` recursed without a cycle guard until the stack overflowed.
  Cycles are now resolved conservatively (always preprocess), which is correct
  if slightly slower for recursive schemas.
- The preprocess cache is per-`MessageFactory` instead of module-global; two
  factories with same-named types in different roots corrupted each other.
- **`bigint`/`timestamp` could not be used in a `.proto` loaded from disk.**
  `init()` called `loadSync()` (which resolves eagerly) *before* adding the
  custom types to the root, so `Context.init(url, [dir])` died with
  `no such type: 'bigint'`.

### Fixed: reliability

- **Unary RPC calls could hang forever.** Pending callbacks had no timeout and
  leaked their map entry. Added `RpcTimeoutError`, a `RPC_CALL_TIMEOUT_MS`
  setting (default 10 min, matching the processing-timeout default so existing
  slow handlers keep working), and an optional per-call `timeoutMs`.
- **`messageProcessingTimeout` did not time anything out.** The timer only set a
  flag, so a hung handler hung forever, and a handler that merely ran long had
  its *successful* result discarded afterwards. It now races the handler and
  passes an `AbortSignal` so cooperative handlers can stop.
- **Errors were dropped when acking early.** The whole retry/DLQ/error-reply
  block was gated on `lateAck`, so an early-ack consumer swallowed handler
  errors entirely and the caller waited out its full timeout. Early-ack
  consumers now still publish the error reply.
- **Event consumers ran with unlimited prefetch.** `EventListener` enabled late
  ack without setting `maxConcurrent`, and amqplib maps that to
  `prefetchCount: 0` (unlimited), letting the broker push an entire backlog
  into memory unacked. Late-ack consumers now fall back to `DEFAULT_PREFETCH`.
- **Publisher backpressure is honoured.** `publish` ignored amqplib's `false`
  return and never awaited `'drain'`, so a fast streaming producer grew the
  internal buffer without bound.
- amqplib delivers `null` when the broker cancels a consumer; that used to
  crash the process on `msg.properties`.
- A changed `retryDelayMs` now fails with `RetryQueueMismatchError` explaining
  that RabbitMQ fixes `x-message-ttl` at declare time, instead of an opaque
  `PRECONDITION_FAILED`.
- `RunnableService.start` exited **0** when startup failed, so orchestrators read
  a crash-on-boot as success. It now exits 1, and signal handlers are registered
  with `once` so calling `start()` twice no longer stacks shutdowns.

### Fixed: security

- **Dispatch ignored the broker routing key.** The method to run came from the
  message body, so a client able to publish to the bus chose the method
  regardless of what it was routed as, making RabbitMQ topic permissions
  unenforceable and allowing one service's request schema to be paired with
  another's handler. The routing key and the owning service name are now both
  enforced. `EventListener` likewise prefers the delivered routing key over the
  publisher-supplied topic in the body.
- **Payloads are no longer logged by default.** `Logger.debug` wrote to stdout
  unconditionally and several sites dumped full request/response bodies, so
  anything shipping stdout to a log aggregator shipped every credential and
  personal detail on the bus. Added `LogLevel` (default `Info`, `LOG_LEVEL` env
  override); every payload dump is gone.
- Proto discovery used `indexOf('.proto')`, which also matched
  `notes.protocol.txt` and `schema.proto.bak`. Now `endsWith`.

### Changed behaviour

- **`bigint` rejects out-of-range values.** It previously took the absolute
  value (`-5n` stored as `5n`) and truncated mod 2^256 (`2^256+7` stored as
  `7`), both silently. Now throws `RangeError`. Valid values are unaffected and
  the wire format is unchanged.
- **`lateAck` defaults to `true`** and is an explicit `IMessageServiceOptions`
  field rather than being inferred from `maxConcurrent`. Deriving durability
  from a concurrency knob meant a service constructed without options acked on
  delivery and silently discarded failures.
- **Debug logging is off by default** (see above). Set `LOG_LEVEL=debug` to
  restore the old verbosity, minus the payloads.

### Removed

- **`ServiceCluster`**, along with its docs and tests. Node is single-threaded,
  so co-locating services in one process bought no parallelism and only coupled
  their failure domains and deploys; it also could not pass
  `IMessageServiceOptions` through, leaving retry, DLQ and prefetch tuning
  unreachable for any service started through it. `MessageService` now registers
  its own schema during `init()`, so a service is self-sufficient:

  ```typescript
  // before
  const cluster = new ServiceCluster(context);
  cluster.use(MyService);
  await cluster.init();

  // after: one service per process
  await RunnableService.start(context, MyService, { maxConcurrent: 2 });
  ```

### Added to the top-level export

- `RpcTimeoutError`, `RetryQueueMismatchError`, and `LogLevel` / `setLogLevel` /
  `getLogLevel`, all of which the fixes above introduce.

### Performance

- `decodeRequest` decoded the payload twice and discarded the first result.
- `Config` no longer re-runs `parseInt` per access, and rejects malformed values
  rather than yielding `NaN`: `MESSAGE_PROCESSING_TIMEOUT=6oo000` produced
  `setTimeout(fn, NaN)`, which fires immediately and flagged every message as
  timed out.
- Encoded buffers are copied out of protobufjs's shared allocation pool instead
  of aliasing it, so each in-flight message no longer pins an 8 KB pool block.

### Testing

- Added unit coverage for the `connection.ts` ack/retry/DLQ state machine, the
  dispatcher timeout path, `Config` parsing, log levels, proto registration and
  the custom-type encode path: 100 unit tests, none requiring Docker. That
  machinery previously had no unit tests at all, which is why the defects above
  survived.

## [1.4.2] - 2026-08-03 (never published)

### Security

- **1.4.0 and 1.4.1 accidentally shipped a `.env` file inside the published
  npm tarball.** Those versions have been removed from the registry and the
  credential they contained has been revoked. If you installed either version,
  upgrade to 1.4.2. No library code changed between 1.4.1 and 1.4.2.

### Fixed

- Packaging now uses an explicit `files` allowlist in `package.json` instead of
  relying solely on `.npmignore`, so only `dist/` and the docs ship. `.env`,
  `.github/`, and key material are additionally denylisted.

## [1.4.1] - 2026-06-04

### Fixed

- Top-level package now re-exports the streaming error classes that landed in
  1.4.0 but were accidentally left out of `index.ts`. Code can now do
  `import { StreamTimeoutError, StreamingError, StreamBackpressureError,
  StreamClosedError } from 'protobus'` instead of reaching into
  `protobus/dist/lib/errors`. No runtime changes; this is purely a typings/export
  fix for a documented 1.4.0 feature.

## [1.4.0] - 2026-06-04

### Added

- **Server-streaming RPC.** Methods declared `rpc foo (Req) returns (stream Chunk)`
  in `.proto` return an `AsyncIterable<Chunk>` on the client (consumed with
  `for await`) and accept an `async *foo()` generator on the server. End-of-stream
  is signaled via the `x-protobus-final` AMQP header, with no `ResponseContainer`
  schema change. See [`docs/advanced/streaming.md`](docs/advanced/streaming.md).
- **Cross-language compatibility.** A TS client (`protobus@1.4.0`) drives a Python
  streaming server (`protobus-py==1.4.0`) identically to a Python client. New
  integration test at `test/integration/cross-language.test.ts`.
- New errors: `StreamingError`, `StreamTimeoutError`, `StreamBackpressureError`,
  `StreamClosedError`.
- New config: `STREAM_IDLE_TIMEOUT_MS` (default `60000` ms): idle timeout
  between streaming chunks.
- New public API: `Context.publishStreamingMessage()`,
  `MessageFactory.isStreamingMethod()`, `MessageDispatcher.publishStreaming()`.

### Fixed

- **Retry/DLQ was silently dead code.** A `new Promise(async (resolve, reject)
  => {...})` anti-pattern in `Connection.consume` swallowed handler rejections
  as unhandled promise rejections instead of routing them to the `.catch` arm
  where retry/DLQ logic lived. Replaced with a proper `try { ... } catch { ... }`
  so handler errors actually reach the retry path.
- **Retry queue redelivery dropped silently.** `sendToQueue` set the message's
  routing key to the queue name, so when the retry queue's TTL fired and the
  message dead-lettered back to the main bus exchange, the routing key no
  longer matched the consumer's `REQUEST.<service>.*` binding and the message
  disappeared. Fixed by publishing retried messages to a dedicated retry
  **topic exchange** (`<service>.Retry.Exchange`) bound to the retry queue
  with `#`, so the original routing key survives the round-trip.
- **HandledError vs unhandled error split now respected.** `HandledError`
  short-circuits and returns to the caller immediately (no retry). Unhandled
  errors trigger the retry chain. When retries exhaust on the DLQ path, an
  explicit error response is now published to the caller, so there are no more silent
  timeouts after DLQ exhaustion.

### Changed

- `MessageHandler` signature gained an optional third parameter for the
  incoming AMQP headers: `(content, correlationId, headers?) => ...`.
  Existing 2-arg handlers continue to work; the parameter is optional.
- `MessageHandler` may now return an `AsyncIterable<Buffer>` (in addition to
  `Buffer | void`) to drive a streaming reply.

### Notes

- Tests: 47/47 integration suite green (was 42/43 with one silent retry
  failure on `master`). Streaming adds 11 tests; cross-language adds 4;
  the previously-broken retry test is now fixed.

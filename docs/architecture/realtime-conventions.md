# Real-Time Conventions

The browser connects to [Socket.IO through Nginx](nginx-routing.md) at
`/socket.io/` on the application origin. The [gateway](../../backend/src/modules/realtime/realtime.gateway.ts)
authenticates the session cookie and assigns the session and user rooms.

## Channels / rooms

| Scope | How a socket joins | Server events |
|---|---|---|
| Environment | `topology:subscribe` | `topology:snapshot`, `topology:delta`, `topology:status` |
| Incident | `incident:join` with an existing incident ID | `incident:updated`, `timeline:entry_added` |
| User | Assigned by the server | `message:created` for sender and recipient, `presence:changed` for accepted friends |
| Session | Assigned by the server | Logout disconnects sockets for that session |

## Event naming

Names use a namespace and action separated by a colon. Clients leave with
`topology:unsubscribe` or `incident:leave`. They cannot select another user's private room.

## Event envelope

An example of a server notification after recovery follows.

```json
{
  "event": "topology:status",
  "payload": { "stale": false, "since": null },
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

## Acknowledgements and errors

A command acknowledgement contains `data` or `error`. A subscription acknowledgement
and the initial topology snapshot are separate messages. Use the
[API error codes](api-conventions.md#error-codes) and each feature's protocol
when handling a rejected command.

## Disconnect and reconnect

Reconnect with a valid session, resubscribe to the environment and rejoin any
open incident. Refresh [friend presence](user-management-v1.md#presence-behavior--implemented)
and [message history](direct-messaging-v1.md) after reconnecting.
The five-second presence grace period covers an ordinary last-socket disconnect.
Session expiry and logout remove the affected connections immediately.

## Synchronization rule

Use the [topology epoch and revision](realtime-topology.md) to detect gaps and request
`topology:resync`. A stale Collector feed can coexist with a healthy browser connection.
For the [Incident Room](incident-room-contract.md), join before loading REST state,
buffer events during the read and reconcile versions and timeline sequence numbers.
There is no global replay guarantee across rooms.

## Deferred decisions

The current deployment uses one backend process. Horizontal scaling would require
shared presence state and cross-process event delivery.

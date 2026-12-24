import {
  isId,
  isIdList,
  isRecord,
  isUtcTimestamp,
} from '../../../shared/validation/response-guards.js';
import type {
  CollectorContainer,
  CollectorNetwork,
  CollectorSnapshot,
  CollectorVolume,
  EventBatch,
} from './collector.types.js';

const states = new Set([
  'created', 'running', 'paused', 'restarting', 'removing', 'exited', 'dead',
]);
const health = new Set(['healthy', 'unhealthy', 'starting', 'none']);

const labels = (value: unknown) =>
  isRecord(value) && Object.values(value).every((v) => typeof v === 'string');

const hasResourceFields = (value: Record<string, unknown>) =>
  isId(value.name) && isId(value.driver) && labels(value.labels);

const isVolume = (value: unknown): value is CollectorVolume =>
  isRecord(value) && hasResourceFields(value);

const isNetwork = (value: unknown): value is CollectorNetwork =>
  isRecord(value) &&
  hasResourceFields(value) &&
  isId(value.id) &&
  typeof value.internal === 'boolean';

const portNumber = (n: unknown) =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 65535;

const port = (v: unknown) =>
  isRecord(v) &&
  portNumber(v.containerPort) &&
  portNumber(v.hostPort) &&
  isId(v.protocol) &&
  isId(v.hostIp);

// A newly created or exited container may have no address or network id yet.
const attachment = (v: unknown) =>
  isRecord(v) &&
  isId(v.name) &&
  typeof v.networkId === 'string' &&
  typeof v.ipv4Address === 'string';

const mount = (v: unknown) =>
  isRecord(v) &&
  isId(v.type) &&
  typeof v.source === 'string' &&
  isId(v.destination) &&
  typeof v.readOnly === 'boolean';

export function isContainer(v: unknown): v is CollectorContainer {
  if (!isRecord(v)) return false;
  const { compose } = v;

  return (
    isId(v.id) &&
    isId(v.name) &&
    typeof v.image === 'string' &&
    typeof v.state === 'string' &&
    states.has(v.state) &&
    typeof v.health === 'string' &&
    health.has(v.health) &&
    labels(v.labels) &&
    (compose === null ||
      (isRecord(compose) &&
        isId(compose.project) &&
        isId(compose.service) &&
        isIdList(compose.dependsOn))) &&
    Array.isArray(v.ports) &&
    v.ports.every(port) &&
    Array.isArray(v.networks) &&
    v.networks.every(attachment) &&
    Array.isArray(v.mounts) &&
    v.mounts.every(mount)
  );
}

function hasCheckpoint(v: unknown): v is Record<string, unknown> {
  return (
    isRecord(v) &&
    v.schemaVersion === 1 &&
    isId(v.streamId) &&
    isId(v.environmentId) &&
    typeof v.sequence === 'number' &&
    Number.isSafeInteger(v.sequence) &&
    v.sequence >= 0
  );
}

export function isSnapshot(v: unknown): v is CollectorSnapshot {
  return (
    hasCheckpoint(v) &&
    isUtcTimestamp(v.capturedAt) &&
    Array.isArray(v.containers) &&
    v.containers.every(isContainer) &&
    Array.isArray(v.networks) &&
    v.networks.every(isNetwork) &&
    Array.isArray(v.volumes) &&
    v.volumes.every(isVolume)
  );
}

function isEvent(v: unknown) {
  if (
    !hasCheckpoint(v) ||
    v.sequence === 0 ||
    !isId(v.eventId) ||
    !isUtcTimestamp(v.occurredAt) ||
    !isId(v.type) ||
    !isRecord(v.resource) ||
    !isId(v.resource.id) ||
    !isRecord(v.data)
  ) {
    return false;
  }

  const { kind, id } = v.resource;
  const { data } = v;

  switch (v.type) {
    case 'container.created':
    case 'container.started':
    case 'container.stopped':
    case 'container.health_changed':
      return (
        kind === 'container' &&
        isContainer(data.container) &&
        data.container.id === id
      );
    case 'container.died':
      return (
        kind === 'container' &&
        (data.exitCode === undefined || Number.isSafeInteger(data.exitCode)) &&
        (data.container === undefined ||
          (isContainer(data.container) && data.container.id === id))
      );
    case 'container.destroyed':
      return kind === 'container';
    case 'network.created':
      return (
        kind === 'network' && isNetwork(data.network) && data.network.id === id
      );
    case 'network.connected':
    case 'network.disconnected':
      return kind === 'network' && isId(data.containerId);
    case 'network.removed':
      return kind === 'network';
    case 'volume.created':
      return (
        kind === 'volume' && isVolume(data.volume) && data.volume.name === id
      );
    case 'volume.removed':
      return kind === 'volume';
    default:
      // Forward-compatible events still consume a sequence in the stream.
      return kind === 'container' || kind === 'network' || kind === 'volume';
  }
}

export function isBatch(v: unknown): v is EventBatch {
  return (
    isRecord(v) &&
    isId(v.streamId) &&
    Array.isArray(v.events) &&
    v.events.every(isEvent)
  );
}

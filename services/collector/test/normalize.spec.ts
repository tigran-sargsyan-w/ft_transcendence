import {
  describe,
  expect,
  it,
} from 'vitest';

import {
  normalizeContainer,
  normalizeNetwork,
  normalizeVolume,
} from '../src/normalize.js';

import type {
  DockerContainerInspect,
  DockerNetwork,
  DockerVolume,
} from '../src/docker-client.js';

function makeContainer(): DockerContainerInspect {
  return {
    Id: 'container-1',
    Name: '/collector',
    Config: {
      Image: 'collector:latest',
      Labels: null,
    },
    State: {
      Status: 'running',
    },
    NetworkSettings: {
      Ports: null,
      Networks: null,
    },
    Mounts: [],
  } as unknown as DockerContainerInspect;
}

describe('normalizeContainer', () => {
  it('normalizes basic container fields', () => {
    const result = normalizeContainer(
      makeContainer(),
    );

    expect(result).toMatchObject({
      id: 'container-1',
      name: 'collector',
      image: 'collector:latest',
      state: 'running',
      health: 'none',
      labels: {},
      compose: null,
      ports: [],
      networks: [],
      mounts: [],
    });
  });

  it('normalizes container health', () => {
    const container = makeContainer();

    container.State.Health = {
      Status: 'healthy',
    };

    const result =
      normalizeContainer(container);

    expect(result.health).toBe('healthy');
  });

  it('extracts Compose metadata and removes Compose labels from generic labels', () => {
    const container = makeContainer();

    container.Config.Labels = {
      'com.docker.compose.project':
        'transcendence',
      'com.docker.compose.service':
        'collector',
      'com.docker.compose.depends_on':
        'docker-proxy:service_started:false,postgres:service_healthy:false',
      'example.custom-label': 'visible',
    };

    const result =
      normalizeContainer(container);

    expect(result.compose).toEqual({
      project: 'transcendence',
      service: 'collector',
      dependsOn: [
        'docker-proxy',
        'postgres',
      ],
    });

    expect(result.labels).toEqual({
      'example.custom-label': 'visible',
    });

    expect(
      Object.keys(result.labels).some(
        (key) =>
          key.startsWith(
            'com.docker.compose.',
          ),
      ),
    ).toBe(false);
  });

  const dependencyCases: Array<{
    name: string;
    labels: Record<string, string>;
    expected: string[];
  }> = [
    {
      name: 'restores guarded startup dependencies with an empty standard label',
      labels: {
        'io.transcendence.depends_on': 'postgres,vault-backend-agent',
        'com.docker.compose.depends_on': '',
      },
      expected: ['postgres', 'vault-backend-agent'],
    },
    {
      name: 'uses the custom label even without a standard label',
      labels: { 'io.transcendence.depends_on': 'backend' },
      expected: ['backend'],
    },
    {
      name: 'uses only custom metadata when both sources disagree',
      labels: {
        'io.transcendence.depends_on': 'postgres',
        'com.docker.compose.depends_on': 'redis:service_started:false',
      },
      expected: ['postgres'],
    },
    {
      name: 'treats an explicit empty custom label as authoritative',
      labels: {
        'io.transcendence.depends_on': '',
        'com.docker.compose.depends_on': 'postgres:service_healthy:false',
      },
      expected: [],
    },
    {
      name: 'trims, removes empty tokens and deduplicates in first occurrence order',
      labels: {
        'io.transcendence.depends_on': ' redis, ,postgres,redis, vault_agent.v2,API-1, ',
      },
      expected: ['redis', 'postgres', 'vault_agent.v2', 'API-1'],
    },
    {
      name: 'rejects malformed custom tokens without interpreting standard suffixes',
      labels: {
        'io.transcendence.depends_on': 'postgres,db:service_healthy:false,other/project,with space,net>db',
        'com.docker.compose.depends_on': 'redis:service_started:false',
      },
      expected: ['postgres'],
    },
    {
      name: 'does not fall back when every custom token is invalid',
      labels: {
        'io.transcendence.depends_on': ' , invalid:name, other/project',
        'com.docker.compose.depends_on': 'redis:service_started:false',
      },
      expected: [],
    },
    {
      name: 'falls back to standard metadata when the custom label is absent',
      labels: {
        'com.docker.compose.depends_on': 'db:service_healthy:false,cache:service_started:true',
      },
      expected: ['db', 'cache'],
    },
    {
      name: 'returns an empty list when both dependency labels are absent',
      labels: {},
      expected: [],
    },
    {
      name: 'preserves an empty standard label for older containers',
      labels: { 'com.docker.compose.depends_on': '' },
      expected: [],
    },
  ];

  it.each(dependencyCases)('$name', ({ labels, expected }) => {
    const container = makeContainer();
    container.Config.Labels = {
      'com.docker.compose.project': 'transcendence',
      'com.docker.compose.service': 'collector',
      ...labels,
    };

    const result = normalizeContainer(container);

    expect(result.compose).toEqual({
      project: 'transcendence',
      service: 'collector',
      dependsOn: expected,
    });
    // The custom label remains ordinary non-secret metadata.
    if ('io.transcendence.depends_on' in labels) {
      expect(result.labels).toEqual({
        'io.transcendence.depends_on': labels['io.transcendence.depends_on'],
      });
    }
  });

  it.each([
    'com.docker.compose.project',
    'com.docker.compose.service',
  ])('does not create Compose identity when %s is missing', (missing) => {
    const container = makeContainer();
    const labels: Record<string, string> = {
      'com.docker.compose.project': 'transcendence',
      'com.docker.compose.service': 'collector',
      'io.transcendence.depends_on': 'backend',
    };
    delete labels[missing];
    container.Config.Labels = labels;

    expect(normalizeContainer(container).compose).toBeNull();
  });

  it('keeps a standalone container standalone even with custom metadata', () => {
    const container = makeContainer();
    container.Config.Labels = { 'io.transcendence.depends_on': 'backend' };

    expect(normalizeContainer(container).compose).toBeNull();
  });

  it('redacts bind-mount host paths but preserves volume names', () => {
    const container = makeContainer();

    container.Mounts = [
      {
        Type: 'bind',
        Source:
          '/home/user/private/project',
        Destination: '/app/data',
        RW: true,
      },
      {
        Type: 'volume',
        Name: 'postgres_data',
        Source:
          '/var/lib/docker/volumes/postgres_data/_data',
        Destination:
          '/var/lib/postgresql/data',
        RW: false,
      },
    ];

    const result =
      normalizeContainer(container);

    expect(result.mounts).toEqual([
      {
        type: 'bind',
        source: '[redacted]',
        destination: '/app/data',
        readOnly: false,
      },
      {
        type: 'volume',
        source: 'postgres_data',
        destination:
          '/var/lib/postgresql/data',
        readOnly: true,
      },
    ]);
  });

  it('normalizes published ports', () => {
    const container = makeContainer();

    container.NetworkSettings.Ports = {
      '3001/tcp': [
        {
          HostIp: '127.0.0.1',
          HostPort: '3001',
        },
      ],
      '8080/tcp': [
        {
          HostIp: '',
          HostPort: '8080',
        },
      ],
      '9000/tcp': null,
    };

    const result =
      normalizeContainer(container);

    expect(result.ports).toEqual([
      {
        containerPort: 3001,
        protocol: 'tcp',
        hostIp: '127.0.0.1',
        hostPort: 3001,
      },
      {
        containerPort: 8080,
        protocol: 'tcp',
        hostIp: '0.0.0.0',
        hostPort: 8080,
      },
    ]);
  });

  it('normalizes attached networks', () => {
    const container = makeContainer();

    container.NetworkSettings.Networks = {
      transcendence_default: {
        NetworkID: 'network-1',
        IPAddress: '172.19.0.3',
      },
      bridge: {
        NetworkID: 'network-2',
        IPAddress: '',
      },
    };

    const result =
      normalizeContainer(container);

    expect(result.networks).toEqual([
      {
        networkId: 'network-1',
        name: 'transcendence_default',
        ipv4Address: '172.19.0.3',
      },
      {
        networkId: 'network-2',
        name: 'bridge',
        ipv4Address: '',
      },
    ]);
  });

  it('keeps distinct port bindings with different host IPs', () => {
    const container = makeContainer();

    container.NetworkSettings.Ports = {
        '3001/tcp': [
        {
            HostIp: '127.0.0.1',
            HostPort: '3001',
        },
        {
            HostIp: '0.0.0.0',
            HostPort: '3001',
        },
        ],
    };

    const result =
        normalizeContainer(container);

    expect(result.ports).toEqual([
        {
        containerPort: 3001,
        protocol: 'tcp',
        hostIp: '127.0.0.1',
        hostPort: 3001,
        },
        {
        containerPort: 3001,
        protocol: 'tcp',
        hostIp: '0.0.0.0',
        hostPort: 3001,
        },
    ]);
    });
});

describe('normalizeNetwork', () => {
  it('normalizes a Docker network', () => {
    const network = {
      Id: 'network-1',
      Name: 'transcendence_default',
      Driver: 'bridge',
      Internal: false,
      Labels: {
        'example.label': 'value',
        'com.docker.compose.project':
          'transcendence',
      },
    } as DockerNetwork;

    expect(
      normalizeNetwork(network),
    ).toEqual({
      id: 'network-1',
      name: 'transcendence_default',
      driver: 'bridge',
      internal: false,
      labels: {
        'example.label': 'value',
      },
    });
  });
});

describe('normalizeVolume', () => {
  it('normalizes a Docker volume', () => {
    const volume = {
      Name: 'postgres_data',
      Driver: 'local',
      Labels: {
        'example.label': 'value',
        'com.docker.compose.project':
          'transcendence',
      },
    } as DockerVolume;

    expect(
      normalizeVolume(volume),
    ).toEqual({
      name: 'postgres_data',
      driver: 'local',
      labels: {
        'example.label': 'value',
      },
    });
  });
});
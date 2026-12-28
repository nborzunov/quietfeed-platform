import {
	bucket,
	defineRailway,
	github,
	image,
	postgres,
	project,
	redis,
	service,
	volume,
} from 'railway/iac'

export default defineRailway(() => {
	const Postgres = postgres('Postgres', { region: 'europe-west4-drams3a' })
	Postgres.deploy = {
		multiRegionConfig: { 'europe-west4-drams3a': { numReplicas: 1 } },
	}
	Postgres.networking = { privateNetworkEndpoint: 'postgres' }
	const Redis = redis('Redis', { region: 'europe-west4-drams3a' })
	Redis.deploy = {
		multiRegionConfig: { 'europe-west4-drams3a': { numReplicas: 1 } },
		startCommand:
			'/bin/sh -c "rm -rf $RAILWAY_VOLUME_MOUNT_PATH/lost+found/ && exec docker-entrypoint.sh redis-server --requirepass $REDIS_PASSWORD --save 60 1 --appendonly yes --maxmemory-policy noeviction --dir $RAILWAY_VOLUME_MOUNT_PATH"',
	}
	Redis.networking = { privateNetworkEndpoint: 'redis' }
	const minioVolume = volume('minio-volume', {
		alerts: { usage: { '100': {}, '80': {}, '95': {} } },
		allowOnlineResize: true,
		region: 'europe-west4-drams3a',
		sizeMB: 5000,
	})
	const redisVolume = volume('redis-volume', {
		alerts: { usage: { '100': {}, '80': {}, '95': {} } },
		allowOnlineResize: true,
		region: 'europe-west4-drams3a',
		sizeMB: 5000,
	})
	const postgresVolume = volume('postgres-volume', {
		alerts: { usage: { '100': {}, '80': {}, '95': {} } },
		allowOnlineResize: true,
		region: 'europe-west4-drams3a',
		sizeMB: 5000,
	})
	const searchVolume = volume('elasticsearch-volume', {
		alerts: { usage: { '100': {}, '80': {}, '95': {} } },
		allowOnlineResize: true,
		region: 'europe-west4-drams3a',
		sizeMB: 5000,
	})
	const minio = service('minio', {
		source: image('pgsty/minio:RELEASE.2026-08-04T00-00-00Z'),
		build: { buildEnvironment: 'V3', builder: 'RAILPACK' },
		start:
			'/bin/sh -c "minio server /data --address :9000 & until mc alias set local http://127.0.0.1:9000 $MINIO_ROOT_USER $MINIO_ROOT_PASSWORD >/dev/null 2>&1; do sleep 1; done; mc mb --ignore-existing local/media-crawler-images && mc anonymous set download local/media-crawler-images; wait"',
		replicas: { 'europe-west4-drams3a': 1 },
		volumeMounts: { '/data': minioVolume },
	})
	// App services rebuild from main once the Verify workflow passes (checkSuites = "Wait for CI").
	const api = service('api', {
		source: github('nborzunov/quietfeed-platform', {
			branch: 'main',
			checkSuites: true,
		}),
		build: {
			builder: 'DOCKERFILE',
			dockerfilePath: 'deploy/api.Dockerfile',
			watchPatterns: [
				'packages/api/**',
				'deploy/api.Dockerfile',
				'pnpm-lock.yaml',
			],
		},
		deploy: {
			// Readiness requires PostgreSQL; each replica migrates at start under an advisory lock.
			healthcheckPath: '/health/ready',
			healthcheckTimeout: 120,
			// Longer than the API's 30 s graceful shutdown.
			drainingSeconds: 35,
			restartPolicyType: 'ON_FAILURE',
			restartPolicyMaxRetries: 10,
			limitOverride: { containers: { cpu: 4, memoryBytes: 4_000_000_000 } },
		},
		// One is enough for today's load. With more, the private DNS name resolves to all of
		// them and the web proxy balances them.
		replicas: { 'europe-west4-drams3a': 1 },
	})
	// Global search: private, one node, no backups (rebuilt from PostgreSQL). ELASTIC_PASSWORD
	// and ES_JAVA_OPTS (a 512 MB heap) live in Railway.
	const elasticsearch = service('elasticsearch', {
		source: github('nborzunov/quietfeed-platform', {
			branch: 'main',
			checkSuites: true,
		}),
		build: {
			builder: 'DOCKERFILE',
			dockerfilePath: 'deploy/elasticsearch.Dockerfile',
			watchPatterns: ['deploy/elasticsearch*'],
		},
		deploy: {
			restartPolicyType: 'ON_FAILURE',
			restartPolicyMaxRetries: 10,
			limitOverride: { containers: { cpu: 2, memoryBytes: 1_073_741_824 } },
		},
		replicas: { 'europe-west4-drams3a': 1 },
		volumeMounts: { '/data': searchVolume },
	})
	const postgresBackupBucket = bucket('media-crawler-pg-backups', {
		region: 'ams',
	})
	const postgresBackup = service('postgres-backup', {
		source: github('nborzunov/quietfeed-platform', {
			branch: 'main',
			checkSuites: true,
		}),
		build: {
			builder: 'DOCKERFILE',
			dockerfilePath: 'deploy/postgres-backup.Dockerfile',
			watchPatterns: [
				'deploy/postgres-backup.Dockerfile',
				'deploy/postgres-backup.sh',
			],
		},
		deploy: { cronSchedule: '0 2 * * *', restartPolicyType: 'NEVER' },
		replicas: { 'europe-west4-drams3a': 1 },
	})
	// The only public service: static build, /api to every API replica, /media to the archive.
	const web = service('web', {
		source: github('nborzunov/quietfeed-platform', {
			branch: 'main',
			checkSuites: true,
		}),
		build: {
			builder: 'DOCKERFILE',
			dockerfilePath: 'deploy/web.Dockerfile',
			watchPatterns: [
				'packages/web/**',
				'packages/api/src/**',
				'deploy/web.Dockerfile',
				'deploy/web.Caddyfile',
				'pnpm-lock.yaml',
			],
		},
		deploy: {
			healthcheckPath: '/robots.txt',
			restartPolicyType: 'ON_FAILURE',
			restartPolicyMaxRetries: 10,
		},
		replicas: { 'europe-west4-drams3a': 1 },
		networking: {
			serviceDomains: {
				'web-production-f949fa7e.up.railway.app': { port: 8080 },
			},
		},
	})

	return project('media-crawler', {
		variables: { managed: false },
		resources: [
			minio,
			api,
			elasticsearch,
			Postgres,
			postgresBackup,
			postgresBackupBucket,
			Redis,
			web,
			minioVolume,
			searchVolume,
			redisVolume,
			postgresVolume,
		],
	})
})

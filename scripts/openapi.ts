/** Writes docs/openapi.json from the routes the API really registers. */
import { readFileSync, writeFileSync } from 'node:fs';
import { errorSchema } from '../packages/contracts/src/index';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';

const { routes } = createApp(
  loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'http://localhost:5173',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/unused',
    SESSION_SECRET: 'not-used-because-nothing-is-served-0',
  }),
);

type Schema = NonNullable<(typeof routes)[number]['query']>;

const schema = (type: Schema, io: 'input' | 'output') => {
  const result = type.toJSONSchema({ io, unrepresentable: 'any' });
  delete result.$schema;
  return result;
};
const content = (type: Schema, io: 'input' | 'output') => ({
  'application/json': { schema: schema(type, io) },
});

const paths: Record<string, Record<string, unknown>> = {};
for (const route of routes) {
  const path = route.path.replace(/:(\w+)/g, '{$1}');
  const parameters: object[] = [...route.path.matchAll(/:(\w+)/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
  if (route.query) {
    const { properties = {}, required = [] } = schema(route.query, 'input') as {
      properties?: Record<string, object>;
      required?: string[];
    };
    for (const [name, value] of Object.entries(properties)) {
      parameters.push({ name, in: 'query', required: required.includes(name), schema: value });
    }
  }
  if (route.method === 'post' && route.access !== 'public') {
    const header = { name: 'X-CSRF-Token', in: 'header', required: true };
    parameters.push({ ...header, schema: { type: 'string' } });
  }
  (paths[path] ??= {})[route.method] = {
    summary: route.summary,
    description: `Access: ${route.access}.`,
    ...(route.access === 'public' ? { security: [] } : {}),
    parameters,
    ...(route.upload
      ? {
          requestBody: {
            required: true,
            content: {
              [route.upload]: {
                schema: { type: route.upload === 'text/csv' ? 'string' : 'object' },
              },
            },
          },
        }
      : {}),
    ...(route.body
      ? { requestBody: { required: true, content: content(route.body, 'input') } }
      : {}),
    responses: {
      ...(route.file
        ? {
            200: {
              description: 'A CSV file',
              content: { 'text/csv': { schema: { type: 'string' } } },
            },
          }
        : route.response
          ? { 200: { description: 'OK', content: content(route.response, 'output') } }
          : { 204: { description: 'Done' } }),
      default: { description: 'Error', content: content(errorSchema, 'output') },
    },
  };
}

const document = `${JSON.stringify(
  {
    openapi: '3.1.0',
    info: { title: 'AXIS Commerce API', version: '0.1.0' },
    servers: [{ url: '/api/v1' }],
    security: [{ session: [] }],
    components: {
      securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'axis_session' } },
    },
    paths,
  },
  null,
  2,
)}\n`;

const target = new URL('../docs/openapi.json', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== document) {
    console.error('docs/openapi.json is out of date. Run pnpm openapi.');
    process.exit(1);
  }
} else {
  writeFileSync(target, document);
  console.log(`Wrote ${routes.length} operations.`);
}

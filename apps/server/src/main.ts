// Telemetry first (D91): the undici instrumentation patches `fetch` at load, before any module that calls it.
import { shutdownTelemetry } from './server-telemetry';
import { telemetry } from './telemetry';
import { logger, logPort } from './logging';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { requestSpans } from './request-spans';
import { authRoutes } from './routes/auth';
import { healthRoutes } from './routes/health';
import { checkDevLogin } from './auth';
import { api } from './routes/api';
import { adminRoutes } from './routes/admin';
import { headerRoutes } from './routes/header';
import { appearanceRoutes } from './routes/appearance';
import { appearance } from './composition/appearance';
import {
  boardingWritable,
  competenceWritable,
  connectorReconcile,
  dialogueWritable,
  talksWritable,
} from './composition';
import { applyAllRows, syncBundledRows, watchConnectors } from './connectors/reconcile';
import { connectorRoutes } from './routes/connectors';
import { mountProtocol } from './routes/protocol';
import { CONNECTOR_CALL_MS, registry } from './connectors/registry';
import { loadConnectors } from './connectors/remote';
import { startAssistantProbe } from './composition';
import { startDurableRuntime } from './dbos/runtime';
import { bindLiveActivities } from './dbos/activities';
import { failure } from './context';
import { signingAuthority } from './connectors/signing';
import { STARTING, startupReadiness } from './startup';
import { databaseAnswers } from '@clew/db';
import { startRefresh } from './composition/refresh';
import { startJobs } from './composition/jobs';
import { scimRoutes } from './routes/scim';
import { SCIM_CONTENT_TYPE, ScimError } from './modules/people/contracts';
import { staffRoutes } from './routes/staff';
import { entityRoutes } from './routes/entities';
import { actionRoutes } from './routes/actions';
import { entities, entityActions } from './composition/entities';
import { recordRoutes } from './routes/records';
import { recordActions } from './composition/records';
import { directoryPhotoReader, scim } from './composition/people';
import { personPhotoRoutes } from './routes/person-photo';
import { talkRoutes } from './routes/talks';
import { talks } from './composition/talks';
import { invitations } from './composition/calendar';
import { dialogueRoutes } from './routes/dialogue';
import { dialogue } from './composition/dialogue';
import { competenceRoutes } from './routes/competence';
import { competence, startCompetenceCopy } from './composition/competence';
import { boardingRoutes } from './routes/boarding';
import { boarding } from './composition/boarding';
import { yearPlanRoutes } from './routes/year-plan';
import { yearPlan } from './composition/year-plan';
import { entranceRoutes } from './routes/entrances';
import { favouriteRoutes } from './routes/favourites';
import { entrances } from './composition/entrances';
import { toolRoutes } from './routes/tools';
import { tools } from './composition/tools';

// Local secrets written by `bun run auth:setup`. Never committed, never read by the browser bundle.
for (const file of ['.env.local']) {
  try {
    process.loadEnvFile(resolve(import.meta.dirname, '..', file));
  } catch {
    /* absent in CI */
  }
}

// The development sign-in (D6) is refused outright anywhere but the local stack.
checkDevLogin();

const app = new Hono();
// One server span per request when export is on (D91). The URL on the span is the path alone, with an entity's key
// as `:key`: the sign-in callback's query carries the authorization code, and a person's key may be their user name.
if (telemetry.enabled) app.use(requestSpans());
const startup = startupReadiness({
  initialize: async () => {
    await signingAuthority();
    await syncBundledRows(connectorReconcile);
    await applyAllRows(connectorReconcile);
  },
  onReady: () => {
    bindLiveActivities();
    const engine = startDurableRuntime({ tracingEnabled: telemetry.enabled });
    watchConnectors(connectorReconcile);
    startJobs(engine);
    startCompetenceCopy();
    startAssistantProbe();
    startRefresh();
    void loadConnectors(registry, { callTimeouts: CONNECTOR_CALL_MS })
      .then(() => applyAllRows(connectorReconcile))
      .catch(error => logger.error({ scope: 'connectors', error }, 'loading connectors failed'));
  },
  onError: error =>
    logger.error({ scope: 'startup', error }, 'startup initialization failed; retrying in five seconds'),
  retry: run => {
    setTimeout(run, 5000).unref();
  },
});
// Ready once startup has finished and while the database answers within a second (routes/health.ts).
app.route('/api', healthRoutes({ started: startup.ready, databaseAnswers }));
// Signing in does not expose connector data and must not depend on connector startup.
app.route('/api/auth', authRoutes);
// The installation's theme and logo (D98): public and needed by the sign-in page, so it waits for nothing but the database.
app.route('/api/appearance', appearanceRoutes(appearance));
// The protocol is a contract, not data: public, and generated from code, so it needs nothing to have started (D60).
mountProtocol(app, { log: logPort('protocol', 'error') });
// What a connector reaches of Clew needs no session: the key set is public and the callback carries Clew's own grant,
// so both are mounted before the session guard. A connector reads them in the protocol's shape, Clew starting included,
// so they answer that themselves, ahead of the startup gate below, as SCIM answers it in its own shape.
app.route('/api/connectors', connectorRoutes(startup.ready));
app.use('/api/*', async (c, next) => {
  if (!startup.ready()) return c.json({ error: STARTING }, 503);
  await next();
});
// SCIM (D68) authenticates with a provisioner's token, not a session; a machine reads its answers, so they are English.
app.use('/scim/*', async (c, next) => {
  if (!startup.ready())
    return c.body(JSON.stringify(new ScimError(503, 'The service is starting. Retry shortly.').body()), 503, {
      'Content-Type': SCIM_CONTENT_TYPE,
      'Retry-After': '5',
    });
  await next();
});
app.route('/scim/v2', scimRoutes(scim, logPort('scim', 'error')));
app.route('/api/admin', adminRoutes);
// Personal (D94): a manager's people, scoped by the use case.
app.route('/api/staff', staffRoutes);
app.route('/api/people', personPhotoRoutes(directoryPhotoReader(process.env.DIRECTORY_PHOTO_ORIGINS)));
// Entities (D97): a person or a unit and what the sources about it say, behind the core rule of who may be asked about,
// and an action from its menu, which becomes a card (D8).
app.route('/api/entities', entityRoutes({ entities, actions: entityActions }));
// Actions about a record (D137): what a record's page offers under its title, started or decided as an entity's are.
app.route('/api/records', recordRoutes({ actions: recordActions }));
// Actions that stand by themselves, about nobody (the system design for entrances, section 3), started or decided as an
// entity's are, through the same use cases.
app.route('/api/actions', actionRoutes({ actions: entityActions }));
// The talks module's writes (D96), only while Clew's own module answers the talks profile for the person.
app.route('/api/talks', talkRoutes({ talks, invitations, writable: talksWritable }));
// The follow-up dialogue (D118), only while Clew's own module is switched on and visible to the person.
app.route('/api/dialogue', dialogueRoutes({ dialogue, writable: dialogueWritable }));
// The competence module's catalogue and registrations (D108), only while the built-in module is switched on for the person.
app.route('/api/competence', competenceRoutes({ competence, writable: competenceWritable }));
// Introduction and leaving plans (D124), only while the built-in module is switched on for the person.
app.route('/api/boarding', boardingRoutes({ boarding, writable: boardingWritable }));
// The year plan (D168): what a manager's Hem shows today, and their year.
app.route('/api/year-plan', yearPlanRoutes(yearPlan));
// Audience entrances (D178): the published entrances a reader may read, and one resolved for them.
app.route('/api/entrances', entranceRoutes({ entrances }));
// A person's stars on things of entrances, "Mina verktyg" on their Start: resolved for them whenever they are read.
app.route('/api/favourites', favouriteRoutes({ entrances }));
// Tools of connected systems (D179): what the person may run, a tool's form, a run started by their press, its state,
// result, documents and release. Nothing of a run is kept but its audit row.
app.route('/api/tools', toolRoutes({ tools }));
// The shared header (D88): what the person's header connector lists for them.
app.route('/api/header', headerRoutes);
app.route('/api', api);
app.notFound(c => c.json({ error: 'Okänd adress.' }, 404));
// Hono hands handler errors to onError, not to the middleware chain: map auth, calendar and input errors here.
app.onError((error, c) => failure(c, error));

const port = Number(process.env.PORT ?? 3000);
// Loopback by default (Vite proxies to it in dev); a container stack sets HOST=0.0.0.0 so connector services can call back.
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? '127.0.0.1' }, info => {
  logger.info(
    { scope: 'server', address: info.address, port: info.port },
    `Clew BFF listening on http://${info.address}:${info.port}`,
  );
  void startup.start();
});
// A rejection nobody caught is a bug worth a record, not a silent exit; an exception out of the loop ends the process
// after the telemetry buffer is flushed, and the container runtime restarts it.
process.on('unhandledRejection', reason => logger.error({ scope: 'process', error: reason }, 'unhandled rejection'));
process.on('uncaughtException', error => {
  logger.fatal({ scope: 'process', error }, 'uncaught exception');
  void shutdownTelemetry().finally(() => process.exit(1));
});
process.once('SIGTERM', () => void shutdownTelemetry().finally(() => process.exit(0)));

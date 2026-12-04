/** Generate integrator references from real contracts and manifests; --check never writes files. */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openApiDocument,
  protocolSchema,
  PROTOCOL_VERSION,
  ManifestCapabilitySchema,
  ManifestAreaSchema,
} from '../packages/connectors/src/protocol';
import { parseManifest } from '../packages/connectors/src/remote';
import { themeFileSchema } from '../packages/contracts/src/theme-file';
import { manifestReference, referenceMarkdown, shapeOf } from '../packages/connectors/src/reference';
import { manifest as hello } from '../connectors/hello/connector.mjs';
import { manifest as phonebook } from '../connectors/phonebook/connector.mjs';
import { manifest as hr } from '../connectors/hr/connector.mjs';
import { manifest as finance } from '../connectors/finance/connector.mjs';
import { manifest as incidents } from '../connectors/incidents/connector.mjs';
import { manifest as communication } from '../connectors/communication/connector.mjs';
import { manifest as timesheet } from '../connectors/timesheet/connector.mjs';
import { manifest as payroll } from '../connectors/payroll/connector.mjs';
import { manifest as appraisals } from '../connectors/appraisals/connector.mjs';
import { manifest as moodle } from '../connectors/moodle/manifest.mjs';
import { manifest as servicedesk } from '../connectors/servicedesk/connector.mjs';
import { modelResultsMarkdown, type ModelResults } from './model-results';
import { planted, scenarios, WHO } from '../tests/assistant-scenarios';

const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const generated = new Map<string, string>();
const table = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
function files(directory: string): string[] {
  return readdirSync(resolve(root, directory), { withFileTypes: true })
    .flatMap(entry => {
      const path = `${directory}/${entry.name}`;
      return entry.isDirectory() ? files(path) : [path];
    })
    .sort();
}
function metadata(source: string, field: string) {
  return (
    source
      .replaceAll('**', '')
      .match(new RegExp(`(?:^| · )${field}:\\s*([^\\n·]+)`, 'm'))?.[1]
      ?.trim() ?? ''
  );
}
const titleOf = (source: string) => source.match(/^# (.+)$/m)?.[1] ?? '';
const decisions = files('docs/decisions')
  .filter(path => /\/D\d+-.+\.md$/.test(path))
  .map(path => {
    const source = read(path),
      name = path.split('/').at(-1)!;
    const record = {
      key: name.slice(0, -3),
      number: Number(name.match(/^D(\d+)/)![1]),
      path,
      title: titleOf(source),
      status: metadata(source, 'Status'),
      date: metadata(source, 'Date'),
      area: metadata(source, 'Area'),
    };
    if (!record.title || !record.status || !record.date || !record.area)
      throw new Error(`Missing decision metadata: ${path}`);
    return record;
  })
  .sort((a, b) => a.number - b.number || a.path.localeCompare(b.path));
/**
 * A record's standing is the first word of its status; the rest of the status is the record's own prose. The digest
 * of decisions in force is drawn from it, so a status that starts with anything else fails the generation.
 */
const STANDINGS = ['accepted', 'provisional', 'proposed', 'superseded', 'withdrawn'] as const;
type Standing = (typeof STANDINGS)[number];
function standingOf(record: { path: string; status: string }): Standing {
  const word = record.status.toLowerCase().match(/^[a-z]+/)?.[0];
  const standing = STANDINGS.find(s => s === word);
  if (!standing)
    throw new Error(
      `${record.path}: the status must start with one of ${STANDINGS.join(', ')} (it starts "${record.status.slice(0, 40)}")`,
    );
  return standing;
}
const duplicates = [
  ...new Set(
    decisions.filter(a => decisions.some(b => a.number === b.number && a.path !== b.path)).map(d => `D${d.number}`),
  ),
];
const reviews = files('docs/reviews')
  .filter(path => /\/\d{4}-\d{2}-\d{2}-.+\.md$/.test(path))
  .map(path => ({ path, title: titleOf(read(path)) }));
// The runnable examples: the two documentation connectors, the seven fixture connectors of the development stack (the
// service desk the first to answer the requests profile, D123), the fixture that answers the talks profile (D96) and the
// Moodle connector, the first source of the holdings profile (D108).
const manifests = [
  parseManifest(hello, 'hello'),
  parseManifest(phonebook, 'phonebook'),
  parseManifest(hr, 'hr'),
  parseManifest(finance, 'finance'),
  parseManifest(incidents, 'incidents'),
  parseManifest(communication, 'communication'),
  parseManifest(timesheet, 'timesheet'),
  parseManifest(payroll, 'payroll'),
  parseManifest(servicedesk, 'servicedesk'),
  parseManifest(appraisals, 'appraisals'),
  parseManifest(moodle, 'moodle'),
];
const banner = '<!-- Generated by scripts/docs.ts. Edit the source, then run bun run docs:generate. -->\n\n';
// Which models carry the assistant's flows: the flows as the scenarios define them now, the models from what
// `scripts/model-matrix.ts --publish` recorded, none until a run is published.
const modelResultsFile = 'docs/reference/model-results.json';
generated.set(
  'docs/reference/models.md',
  banner +
    modelResultsMarkdown(
      existsSync(resolve(root, modelResultsFile)) ? (JSON.parse(read(modelResultsFile)) as ModelResults) : undefined,
      scenarios.map(s => ({
        id: s.id,
        flow: s.flow,
        who: WHO[s.persona],
        says: s.turns.map(t => t.say),
        ...(s.plant ? { planted: planted(s)! } : {}),
        holdsWhen: s.holdsWhen,
        judged: s.turns.some(t => t.model),
      })),
    ),
);
generated.set('docs/protocol/connector-protocol.schema.json', json(protocolSchema()));
generated.set('docs/protocol/theme-file.schema.json', json(themeFileSchema()));
generated.set('docs/protocol/connector-protocol.openapi.json', json(openApiDocument()));
for (const manifest of manifests) generated.set(`docs/generated/${manifest.id}.manifest.json`, json(manifest));

const shape = shapeOf;
const protocol = protocolSchema();
const documentedShapes: Record<string, any> = {
  ...protocol.$defs,
  ManifestCapability: ManifestCapabilitySchema,
  ManifestArea: ManifestAreaSchema,
};
const fieldTables = [
  'ConnectorManifest',
  'ManifestCapability',
  'ManifestArea',
  'Actor',
  'CallRequest',
  'ThreadDraft',
  'ExecuteResult',
  'CallbackRequest',
].map(name => {
  const schema = documentedShapes[name];
  return (
    `## ${name}\n\n| Field | Required | Shape | Description |\n|---|---|---|---|\n` +
    Object.entries(schema.properties as Record<string, any>)
      .map(
        ([key, value]) =>
          `| \`${key}\` | ${schema.required?.includes(key) ? 'yes' : 'no'} | ${table(shape(value))} | ${table(value.description ?? '')} |`,
      )
      .join('\n')
  );
});
const decisionLink = (number: string, record?: string) => {
  if (record) {
    // A number that names two records is linked by the record a rule names (`Rule.record`); a wrong one fails the run.
    const named = decisions.find(d => `D${d.number}` === number && d.path.split('/').at(-1) === record);
    if (!named) throw new Error(`Rule names decision record ${record}, which is not ${number}.`);
    return `../decisions/${record}`;
  }
  const hits = decisions.filter(d => `D${d.number}` === number);
  return hits.length === 1
    ? `../decisions/${hits[0]!.path.split('/').at(-1)}`
    : hits.length
      ? '../decisions/README.md'
      : undefined;
};
generated.set(
  'docs/generated/manifest-reference.md',
  banner + referenceMarkdown(manifestReference(manifests), { decisionLink }),
);
generated.set(
  'docs/generated/README.md',
  banner +
    '# Generated connector reference\n\n' +
    `Protocol version: **${PROTOCOL_VERSION}**. Generated from [protocol.ts](../../packages/connectors/src/protocol.ts), its imported contracts and the real connector manifest exports. ` +
    'The tables are field summaries; use the [JSON Schema bundle](../protocol/connector-protocol.schema.json) for nested fields, constraints, required properties and unions, and the [OpenAPI document](../protocol/connector-protocol.openapi.json) for the routes. A running Clew serves both, a viewer and a manifest dry run under `/api/protocol` (D60), generated from the same code as these files. Schema validation does not replace [behavioral validation](../guides/testing-and-deployment.md).\n\n' +
    'The manifest field by field, with examples and the rules between fields, is [manifest-reference.md](manifest-reference.md).\n\n' +
    '## Complete runnable examples\n\n' +
    manifests
      .map(
        m =>
          `- [${m.id} manifest](${m.id}.manifest.json), from [connector.mjs](../../connectors/${m.id}/connector.mjs): ${m.capabilities.length} capabilities; ${m.scan ? 'scan enabled' : 'no scan'}.`,
      )
      .join('\n') +
    '\n\nThese JSON files are complete, generated inputs, not abbreviated pseudocode. They contain no credentials. The [signed walkthrough](../../scripts/docs-smoke.ts) runs the phone book fixture; the [quickstart](../guides/creating-a-connector.md) explains how to adapt it.\n\n' +
    fieldTables.join('\n\n') +
    '\n',
);

generated.set(
  'docs/decisions/README.md',
  banner +
    '# Decision log\n\n' +
    'For the decisions that bind today, one line each, read [Decisions in force](in-force.md). This index lists every record.\n\n' +
    'These records preserve why choices were made. The status below is copied from each original record, not inferred from code. An accepted decision may be partly implemented, and an older status may lag delivery. Use [implementation status](../reference/status.md) and the [current protocol](../reference/connector-protocol.md) when building a connector.\n\n' +
    'Since [D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md) a record is `proposed`, `provisional` (chosen, but tested by nothing outside the repository) or `accepted`, and later `superseded` or `withdrawn`; the status starts with that word; a one-screen adjustment is not a numbered record; and a number is taken from this index on the day the change lands on `main`.\n\n' +
    `Historical numbering collisions: **${duplicates.join(', ')}** each identify more than one file. The full filename is the unique key. Keep existing filenames and links; never interpret a bare collided number without its title. No decisions were renumbered or accepted by this index.\n\n` +
    '| Record | Area | Date | Recorded status |\n|---|---|---|---|\n' +
    decisions
      .map(d => `| [${table(d.title)}](${d.path.split('/').at(-1)}) | ${d.area} | ${d.date} | ${table(d.status)} |`)
      .join('\n') +
    '\n\n## Add a decision\n\n' +
    `Use [TEMPLATE.md](TEMPLATE.md) and a new unused number (currently D${Math.max(...decisions.map(d => d.number)) + 1}). Include status, date, area, decision, rationale and what it replaces. ` +
    'Preserve earlier decision bodies; record supersession explicitly. Refer to the full filename when a number is ambiguous. Update the implementation-status guide when delivery changes, say what changed and why in the commit message, and run `bun run docs:generate` followed by `bun run docs:check`. The generated context map includes every record.\n',
);
// The digest: which decisions bind today, one line each, grouped by the first area a record names.
const AREAS = ['product', 'integrations', 'identity', 'platform', 'ui'];
const fileOf = (d: { path: string }) => d.path.split('/').at(-1)!;
const primaryArea = (d: { area: string }) => d.area.split(',')[0]!.trim().toLowerCase();
/**
 * The later decisions a status names ("refined by D95", "amended by D100"): read together with the record. Only a
 * number above the record's own counts: a later record can refine, amend or replace it, while an earlier number in a
 * status ("built against the freeze of D101", "left with D81") is context, not a change to the record.
 */
const namedIn = (d: (typeof decisions)[number]) =>
  [...new Set([...d.status.matchAll(/\bD(\d+)\b/g)].map(m => Number(m[1])))]
    .filter(n => n > d.number)
    .sort((a, b) => a - b)
    .map(n => {
      const hits = decisions.filter(o => o.number === n);
      return hits.length ? `[D${n}](${hits.length === 1 ? fileOf(hits[0]!) : 'README.md'})` : `D${n}`;
    })
    .join(', ');
const inForce = decisions.filter(d => ['accepted', 'provisional'].includes(standingOf(d)));
const proposedRecords = decisions.filter(d => standingOf(d) === 'proposed');
const retired = decisions.filter(d => ['superseded', 'withdrawn'].includes(standingOf(d)));
const digestAreas = [...AREAS, ...[...new Set(inForce.map(primaryArea))].filter(a => !AREAS.includes(a)).sort()].filter(
  area => inForce.some(d => primaryArea(d) === area),
);
generated.set(
  'docs/decisions/in-force.md',
  banner +
    '# Decisions in force\n\n' +
    "Which decisions bind work today, one line each. This page is drawn from the first word of every record's status; the [full index](README.md) lists every record with its complete status, and each record holds the reasoning.\n\n" +
    `**${inForce.length} in force**: ${inForce.filter(d => standingOf(d) === 'accepted').length} accepted and ${inForce.filter(d => standingOf(d) === 'provisional').length} provisional (chosen, but tested by nothing outside the repository, [D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)). ` +
    `${proposedRecords.length} proposed and not decided. ${retired.length} no longer in force.\n\n` +
    'In force does not mean built: [implementation status](../reference/status.md) says what works. "Read with" names the later decisions that a record\'s status says refine, amend or replace part of it.\n\n' +
    digestAreas
      .map(
        area =>
          `## ${area === 'ui' ? 'Interface' : area[0]!.toUpperCase() + area.slice(1)}\n\n` +
          '| Decision | Date | Standing | Read with |\n|---|---|---|---|\n' +
          inForce
            .filter(d => primaryArea(d) === area)
            .map(d => `| [${table(d.title)}](${fileOf(d)}) | ${d.date} | ${standingOf(d)} | ${namedIn(d)} |`)
            .join('\n'),
      )
      .join('\n\n') +
    '\n\n## Proposed, not decided\n\n' +
    '| Decision | Area | Date | Read with |\n|---|---|---|---|\n' +
    proposedRecords
      .map(d => `| [${table(d.title)}](${fileOf(d)}) | ${d.area} | ${d.date} | ${namedIn(d)} |`)
      .join('\n') +
    '\n\n## No longer in force\n\n' +
    '| Decision | Date | Standing | See |\n|---|---|---|---|\n' +
    retired
      .map(d => `| [${table(d.title)}](${fileOf(d)}) | ${d.date} | ${standingOf(d)} | ${namedIn(d)} |`)
      .join('\n') +
    '\n',
);
generated.set(
  'docs/reviews/README.md',
  banner +
    '# Reviews and explorations\n\n' +
    'Dated evidence, design explorations and recommendations. They are historical context, not the current integration contract or instructions to implement every recommendation. Later outcomes belong in an Outcome section or a new review; decisions remain in the [decision log](../decisions/README.md). Start integration work with the [documentation home](../README.md).\n\n' +
    reviews.map(r => `- [${r.title}](${r.path.split('/').at(-1)})`).join('\n') +
    '\n',
);

const canonical = {
  protocol: 'packages/connectors/src/protocol.ts',
  contracts: 'packages/contracts/src/index.ts',
  transport: 'packages/connectors/src/remote.ts',
  registry: 'packages/connectors/src/index.ts',
  viewValidation: 'packages/connectors/src/views.ts',
  signingAuthority: 'apps/server/src/connectors/authority.ts',
  standaloneVerifier: 'connectors/hello/verification.mjs',
  callbacks: 'apps/server/src/routes/connectors.ts',
  conformance: 'packages/connectors/src/check.ts',
  manifestPreview: 'packages/connectors/src/preview.ts',
  servedProtocol: 'apps/server/src/routes/protocol.ts',
  executableWalkthrough: 'scripts/docs-smoke.ts',
  supportStatus: 'docs/reference/status.md',
};
const entrypoints = [
  'docs/README.md',
  'docs/overview.md',
  'docs/architecture/overview.md',
  'docs/reference/status.md',
  'docs/guides/creating-a-connector.md',
  'docs/reference/connector-protocol.md',
  'docs/guides/authorization.md',
];
const docPaths = [
  ...new Set([
    'README.md',
    'CLAUDE.md',
    'llms.txt',
    ...files('docs'),
    ...files('connectors').filter(p => p.endsWith('.md')),
    ...generated.keys(),
  ]),
]
  .filter(p => p.endsWith('.md') || p === 'llms.txt')
  .sort();
const category = (path: string) =>
  path.startsWith('docs/history/')
    ? 'session-history'
    : path === 'CLAUDE.md'
      ? 'repository-instructions'
      : path.startsWith('docs/decisions/D')
        ? 'decision-history'
        : path.startsWith('docs/reviews/')
          ? 'review-history'
          : path === 'docs/architecture/reliability-and-authorization-plan.md'
            ? 'implementation-plan'
            : path.startsWith('docs/architecture/')
              ? 'architecture-guide'
              : path.startsWith('docs/maintainers/')
                ? 'maintainer-guide'
                : path.startsWith('docs/generated/')
                  ? 'generated-reference'
                  : 'integrator-guide';
generated.set(
  'docs/context.json',
  json({
    formatVersion: 1,
    generatedBy: 'scripts/docs.ts',
    pathBase: 'repository-root',
    protocolVersion: PROTOCOL_VERSION,
    authorityOrder: [
      'implementation-and-behavioral-tests',
      'generated-contracts-and-examples',
      'current-guides',
      'decision-intent',
      'historical-reviews-and-session-notes',
    ],
    entrypoints,
    canonical,
    commands: {
      generate: 'bun run docs:generate',
      check: 'bun run docs:check',
      smoke: 'bun run docs:smoke',
      hostPrefix: 'docker exec -w /workspace clew-app-1',
    },
    examples: manifests.map(m => ({
      id: m.id,
      source: `connectors/${m.id}/connector.mjs`,
      manifest: `docs/generated/${m.id}.manifest.json`,
      capabilities: m.capabilities.map(c => c.name),
    })),
    duplicateDecisionNumbers: duplicates,
    decisions,
    documents: docPaths.map(path => {
      const source = generated.get(path) ?? read(path);
      return {
        path,
        title: titleOf(source),
        category: category(path),
        headings: [...source.matchAll(/^## (.+)$/gm)].map(m => m[1]),
      };
    }),
  }),
);

const failures: string[] = [];
// Every number that names two records has a line in the status page's guide to the decision history, which links each
// of its records: a guide that leaves one out tells a reader less than the index does.
const historyGuide = read('docs/reference/status.md');
for (const d of decisions.filter(d => duplicates.includes(`D${d.number}`)))
  if (!historyGuide.includes(`](../decisions/${fileOf(d)})`))
    failures.push(`docs/reference/status.md: link ${fileOf(d)}, one of the records numbered D${d.number}`);
for (const [path, content] of generated) {
  if (check) {
    if (!existsSync(resolve(root, path)) || read(path) !== content)
      failures.push(`Generated file is stale: ${path}; run bun run docs:generate`);
  } else {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), content);
  }
}

/** Validate repository-relative Markdown links, including heading fragments; never fetch remote URLs. */
const withoutFences = (text: string) => text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
function headingIds(source: string) {
  const counts = new Map<string, number>();
  return [...withoutFences(source).matchAll(/^#{1,6}\s+(.+)$/gm)].map(match => {
    const slug = match[1]!
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    const n = counts.get(slug) ?? 0;
    counts.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  });
}
for (const path of docPaths) {
  const source = withoutFences(generated.get(path) ?? read(path));
  for (const match of source.matchAll(/\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const href = match[1]!.replace(/^<|>$/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) continue;
    const [target, fragment] = href.split('#');
    let destination: string;
    try {
      destination = target
        ? resolve(dirname(resolve(root, path)), decodeURIComponent(target.split('?')[0]!))
        : resolve(root, path);
    } catch {
      failures.push(`${path}: malformed link ${href}`);
      continue;
    }
    const local = relative(root, destination).split(sep).join('/');
    if (local.startsWith('../') || (!generated.has(local) && !existsSync(destination))) {
      failures.push(`${path}: missing local link ${href}`);
      continue;
    }
    if (fragment && local.endsWith('.md') && (generated.has(local) || statSync(destination).isFile())) {
      if (!headingIds(generated.get(local) ?? read(local)).includes(decodeURIComponent(fragment)))
        failures.push(`${path}: missing heading ${href}`);
    }
  }
}
for (const path of [...Object.values(canonical), ...entrypoints])
  if (!existsSync(resolve(root, path))) failures.push(`Missing canonical source: ${path}`);
if (failures.length) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}
console.log(
  `Documentation ${check ? 'check' : 'generation'} passed: ${generated.size} generated files, ${decisions.length} decisions, ${docPaths.length} documents; local links checked.`,
);

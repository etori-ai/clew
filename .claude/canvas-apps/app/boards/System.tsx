// A system sketch for the canvas: how the parts of the proposal hang together, with Eneo,
// the connectors and the tool runtime. A drawing, not a screen of Clew: hand-written SVG, in the page's own colours.
// What is proposed is filled; what exists today is outlined; what is outside Clew is grey.
import type { ReactNode } from 'react';

type Kind = 'exists' | 'proposed' | 'outside';
const FILL: Record<Kind, string> = { exists: '#ffffff', proposed: '#e6effb', outside: '#eef0f3' };
const STROKE: Record<Kind, string> = { exists: '#1c2733', proposed: '#1d5fb8', outside: '#6b7480' };
const INK = '#1c2733';
const SOFT = '#4a5563';

function Box({
  x,
  y,
  w,
  h,
  title,
  lines = [],
  kind = 'exists',
  tag,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  lines?: string[];
  kind?: Kind;
  tag?: string;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={10} fill={FILL[kind]} stroke={STROKE[kind]} strokeWidth={1.5} />
      <text x={x + 14} y={y + 27} fontSize={15} fontWeight={700} fill={INK}>
        {title}
      </text>
      {lines.map((line, i) => (
        <text key={line} x={x + 14} y={y + 49 + i * 17} fontSize={12.5} fill={SOFT}>
          {line}
        </text>
      ))}
      {tag && (
        <text
          x={x + w - 12}
          y={y + h - 11}
          fontSize={10.5}
          fontWeight={700}
          letterSpacing={1}
          textAnchor="end"
          fill={STROKE.proposed}
        >
          {tag}
        </text>
      )}
    </g>
  );
}
/** An arrow along the given points, with what it carries written on it. */
function Arrow({
  points,
  label,
  at,
  dashed = false,
  anchor = 'middle',
}: {
  points: [number, number][];
  label?: string;
  at?: [number, number];
  dashed?: boolean;
  anchor?: 'start' | 'middle' | 'end';
}) {
  return (
    <g>
      <polyline
        points={points.map(p => p.join(',')).join(' ')}
        fill="none"
        stroke={INK}
        strokeWidth={1.5}
        strokeDasharray={dashed ? '6 5' : undefined}
        markerEnd="url(#arrow)"
      />
      {label && at && (
        <text
          x={at[0]}
          y={at[1]}
          fontSize={11.5}
          textAnchor={anchor}
          fill={INK}
          stroke="#ffffff"
          strokeWidth={4}
          paintOrder="stroke"
        >
          {label}
        </text>
      )}
    </g>
  );
}
const Note = ({ x, y, children }: { x: number; y: number; children: ReactNode }) => (
  <text x={x} y={y} fontSize={12.5} fill={SOFT}>
    {children}
  </text>
);

export default function System() {
  return (
    <figure
      style={{ margin: 0, padding: 24, background: '#ffffff', color: INK, fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      <svg
        viewBox="0 40 1800 1110"
        width="1752"
        height="1080"
        role="img"
        aria-label="How the parts hang together: people use Clew's web app; an entrance stores references that the registry resolves for each reader; connected systems, Eneo among them, are reached through connectors; a tool is built and run in Eneo and drawn by Clew."
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="8"
            markerHeight="8"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill={INK} />
          </marker>
        </defs>

        {/* People */}
        <Box x={30} y={150} w={240} h={70} title="Reader" lines={['an employee, a manager']} kind="outside" />
        <Box
          x={30}
          y={330}
          w={240}
          h={70}
          title="Editor"
          lines={['the department that owns an entrance']}
          kind="outside"
        />
        <Box x={30} y={640} w={240} h={70} title="Administrator" lines={['of the installation']} kind="outside" />
        <Box
          x={30}
          y={965}
          w={240}
          h={70}
          title="Directory and sign-in"
          lines={['a SCIM provisioner, OIDC']}
          kind="outside"
        />

        {/* Clew */}
        <rect x={340} y={60} width={860} height={1020} rx={14} fill="none" stroke={INK} strokeWidth={2} />
        <text x={360} y={92} fontSize={17} fontWeight={700} fill={INK} letterSpacing={1.5}>
          CLEW
        </text>
        <Note x={430} y={92}>
          one server and one web app; everything in the frame is Clew's own
        </Note>

        <Box
          x={370}
          y={110}
          w={800}
          h={90}
          title="Web app"
          lines={[
            "an entrance · a guidance page · a tool · a view's page · a conversation · Att göra · Administration",
          ]}
        />

        <Box
          x={370}
          y={260}
          w={170}
          h={150}
          kind="proposed"
          title="Entrances"
          lines={['one document per', 'entrance, a draft and', 'a published one:', 'references, editors']}
        />
        <Box
          x={580}
          y={260}
          w={170}
          h={150}
          kind="proposed"
          title="Pages and blocks"
          lines={['guidance pages from', 'eleven kinds of block:', 'a text guide']}
          tag="WRITTEN HERE"
        />
        <Box
          x={790}
          y={260}
          w={380}
          h={150}
          kind="proposed"
          title="Tools, drawn by Clew"
          lines={[
            'a tool that a connected system declares:',
            'its form, the file it takes, and its result',
            'beside the rest of the work',
          ]}
          tag="DRAWN HERE"
        />

        <Box
          x={370}
          y={520}
          w={240}
          h={160}
          title="Assistant"
          lines={[
            "Clew's own, about Clew's things.",
            'A file or a wider question is',
            "handed to an assistant of Eneo's",
          ]}
        />
        <Box
          x={650}
          y={520}
          w={240}
          h={160}
          title="Work items, human decision"
          lines={['Att göra. An action becomes an', 'item; an execute runs only', 'after a person decides']}
        />
        <Box
          x={930}
          y={520}
          w={240}
          h={160}
          title="Registry"
          lines={['connectors and their audience.', 'Per person: views, figures,', 'actions, assistants']}
        />

        <Box
          x={370}
          y={840}
          w={800}
          h={80}
          title="Clew's PostgreSQL"
          lines={['entrance documents, work items, and an audit row for every change']}
        />
        <Box
          x={370}
          y={960}
          w={800}
          h={80}
          title="People, groups and capabilities"
          lines={['pushed by the provisioner; audiences and editors are tested against them']}
        />

        {/* Outside, to the right */}
        <Box x={1290} y={470} w={220} h={70} kind="outside" title="A connector" lines={['its own container']} />
        <Box
          x={1560}
          y={470}
          w={210}
          h={70}
          kind="outside"
          title="Source systems"
          lines={['HR, finance, service desk …']}
        />
        <Box x={1290} y={590} w={220} h={70} kind="outside" title="Eneo's connector" lines={['its own container']} />
        <Box
          x={1560}
          y={575}
          w={210}
          h={300}
          kind="outside"
          title="Eneo"
          lines={[
            'Builds and runs tools',
            'Assistants, Skills, Flows',
            'Files and the tool runtime',
            'Models, classifications',
            '',
            "Knowledge: also reads Clew's",
            'published pages',
          ]}
        />
        <Box
          x={1290}
          y={735}
          w={220}
          h={70}
          kind="outside"
          title="Model endpoint"
          lines={["Eneo's, where Eneo is installed"]}
        />

        {/* People to Clew */}
        <Arrow
          points={[
            [270, 185],
            [370, 160],
          ]}
          label="opens an entrance"
          at={[150, 242]}
        />
        <Arrow
          points={[
            [270, 365],
            [370, 340],
          ]}
          label="writes pages, places items"
          at={[150, 422]}
        />
        <Arrow
          points={[
            [270, 675],
            [340, 675],
          ]}
          label="registers connectors,"
          at={[150, 735]}
        />
        <text x={150} y={751} fontSize={11.5} textAnchor="middle" fill={INK}>
          names editors
        </text>
        <Arrow
          points={[
            [270, 1000],
            [370, 1000],
          ]}
          label="pushes people and groups (SCIM)"
          at={[150, 1057]}
        />

        {/* Inside Clew */}
        <Arrow
          points={[
            [455, 410],
            [455, 465],
            [1010, 465],
            [1010, 520],
          ]}
          label="resolves each reference for the reader"
          at={[732, 459]}
        />
        <Arrow
          points={[
            [540, 335],
            [580, 335],
          ]}
          label="lists"
          at={[560, 322]}
        />
        <Arrow
          points={[
            [1090, 520],
            [1090, 410],
          ]}
          label="declared tools"
          at={[1100, 447]}
          anchor="start"
        />
        <Arrow
          points={[
            [890, 600],
            [930, 600],
          ]}
          label="sends"
          at={[910, 587]}
        />
        <Arrow
          points={[
            [530, 680],
            [530, 735],
            [1010, 735],
            [1010, 680],
          ]}
          label="tools: the reads the person may call"
          at={[770, 729]}
        />
        <Arrow
          points={[
            [430, 680],
            [430, 775],
            [1290, 775],
          ]}
          label="completion and tool calls"
          at={[770, 769]}
        />

        {/* Clew to the outside */}
        <Arrow
          points={[
            [1170, 570],
            [1290, 510],
          ]}
          label="connector protocol,"
          at={[1210, 692]}
          anchor="start"
        />
        <text x={1210} y={707} fontSize={11.5} fill={INK}>
          as the person
        </text>
        <Arrow
          points={[
            [1170, 625],
            [1290, 625],
          ]}
        />
        <Arrow
          points={[
            [1510, 505],
            [1560, 505],
          ]}
          label="own API"
          at={[1535, 492]}
        />
        <Arrow
          points={[
            [1510, 625],
            [1560, 625],
          ]}
          label="API"
          at={[1535, 612]}
        />
        <Arrow
          points={[
            [1510, 770],
            [1560, 770],
          ]}
          label="is"
          at={[1535, 757]}
          dashed
        />

        {/* Legend */}
        <rect
          x={370}
          y={1110}
          width={26}
          height={18}
          rx={4}
          fill={FILL.exists}
          stroke={STROKE.exists}
          strokeWidth={1.5}
        />
        <Note x={406} y={1124}>
          exists today
        </Note>
        <rect
          x={520}
          y={1110}
          width={26}
          height={18}
          rx={4}
          fill={FILL.proposed}
          stroke={STROKE.proposed}
          strokeWidth={1.5}
        />
        <Note x={556} y={1124}>
          proposed
        </Note>
        <rect
          x={650}
          y={1110}
          width={26}
          height={18}
          rx={4}
          fill={FILL.outside}
          stroke={STROKE.outside}
          strokeWidth={1.5}
        />
        <Note x={686} y={1124}>
          outside Clew
        </Note>
        <Note x={810} y={1124}>
          Written in Clew: entrances and pages · Built and run in Eneo: tools · Other systems: through connectors
        </Note>
      </svg>
      <figcaption style={{ fontSize: 14, color: SOFT, marginTop: 8, maxWidth: 1500 }}>
        An entrance stores references, never copies. When a reader opens it, the registry answers what that reader may
        use, and each item opens where the thing already lives: a view on its own page, an action as a work item a
        person decides, an assistant in a conversation. A tool is built and run in Eneo; Clew draws its form and its
        result.
      </figcaption>
    </figure>
  );
}

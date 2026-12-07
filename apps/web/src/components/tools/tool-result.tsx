import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { DocumentBundle } from '@clew/contracts';
import { isToolDocuments, type ToolAnswer, type ToolProgress, type ToolResult } from '@clew/contracts/tools';
import {
  ArrowDownTrayIcon,
  Button,
  DocumentSurface,
  HStack,
  Icon,
  ProgressBar,
  Selector,
  StackItem,
  Text,
  UntrustedMarkdown,
  VStack,
  useAnnounce,
} from '@clew/ui';
import { ApiError } from '../../api';
import { toolDocumentQuery } from '../../queries';
import { errorMessage } from '../../query-policy';
import { saveFile } from '../../save-file';
import {
  documentFileName,
  markdownHeadingStart,
  progressCount,
  progressLine,
  valueOutput,
  valueView,
} from '../../tool-run';
import { DeclaredView } from '../views/view';

/** The tool whose result is drawn: its connector, its key in the source, the system's name, and the run. */
export interface ToolOfResult {
  connector: string;
  ref: string;
  source: string;
  run: string;
}

/**
 * A run's result as its declaration says it answers (D166 item 5): a text drawn as Markdown, as an assistant's answer is
 * (`UntrustedMarkdown`: no raw HTML, an image as its words), its first headings right under the result's own
 * (`markdownHeadingStart`); a value in one of the
 * two views of Clew's closed catalogue, by the one renderer (`DeclaredView`: a detail's facts, a table's rows); and
 * documents in Clew's own reader (`ToolDocuments`).
 */
export function ToolResultBody({
  name,
  answer,
  result,
  tool,
  tableQuery,
}: {
  /** The tool's name, over a table's rows. */
  name: string;
  answer: ToolAnswer;
  result: ToolResult;
  tool: ToolOfResult;
  /** From which width of the column a table is drawn as one (the view's own line where it is not given). */
  tableQuery?: string | undefined;
}) {
  if (isToolDocuments(result)) return <ToolDocuments bundle={result} tool={tool} />;
  if ('text' in result)
    return result.text.trim() ? (
      <UntrustedMarkdown headingLevelStart={markdownHeadingStart(result.text)}>{result.text}</UntrustedMarkdown>
    ) : (
      <Text type="supporting">Verktyget svarade med en tom text.</Text>
    );
  if (answer.kind !== 'value') return null;
  return (
    <DeclaredView
      view={valueView(answer, tool)}
      output={valueOutput(result.value)}
      headingLevel={3}
      {...(tableQuery ? { tableQuery } : {})}
      // A detail is its facts alone: the result's heading already names it. A table's head is the tool's name with its
      // system and its count, as a read's under an answer (`EmbedHeader`), not an area's mark: a tool is no area's.
      {...(answer.view === 'detail' ? { part: 'facts' as const } : { heading: name })}
    />
  );
}

/** The size of a file as its download button's tooltip says it: "180 kB". */
const kilobytes = (bytes: number) => `${(bytes / 1024).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} kB`;

/**
 * A run's documents (D166 item 10) in Clew's own reader (`DocumentSurface`, D79): a choice among them where there are
 * several, and "Hämta" that saves the chosen one. Every document's bytes are read when the result arrives and held while
 * it is on the page (`toolDocumentQuery`, within the profile's bounds: at most 20 of at most 25 MiB), since a run that is
 * not kept is erased 15 minutes from `done`: a document chosen later is never one the source has erased meanwhile, and
 * what is saved is what was read. The name it is saved under is the source's made safe (`documentFileName`). A run its
 * source has erased before its bytes were read answers 404: the reader says, and says aloud, that the result is erased,
 * a fact and not an error.
 */
function ToolDocuments({ bundle, tool }: { bundle: DocumentBundle; tool: ToolOfResult }) {
  const announce = useAnnounce();
  const [selected, setSelected] = useState(bundle.documents[0]!.id);
  const index = Math.max(
    0,
    bundle.documents.findIndex(d => d.id === selected),
  );
  const document = bundle.documents[index]!;
  const contents = useQueries({
    queries: bundle.documents.map(d =>
      toolDocumentQuery({
        connector: tool.connector,
        tool: tool.ref,
        run: tool.run,
        document: d.id,
        revision: bundle.revision,
        documentRevision: d.revision,
      }),
    ),
  });
  const content = contents[index]!;
  const erased = content.isError && content.error instanceof ApiError && content.error.status === 404;
  useEffect(() => {
    if (erased) announce('Resultatet är raderat.');
  }, [erased, document.id]);
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="end" wrap="wrap">
        {bundle.documents.length > 1 && (
          <StackItem size="fill">
            <Selector
              label="Dokument"
              value={document.id}
              onChange={setSelected}
              width="100%"
              options={bundle.documents.map(d => ({ value: d.id, label: d.title }))}
            />
          </StackItem>
        )}
        {content.data && (
          <Button
            variant="secondary"
            label="Hämta dokumentet"
            icon={<Icon icon={ArrowDownTrayIcon} />}
            tooltip={`${documentFileName(document.filename, document.mediaType)}, ${kilobytes(content.data.byteLength)}`}
            onClick={() =>
              saveFile(
                new Blob([content.data], { type: document.mediaType }),
                documentFileName(document.filename, document.mediaType),
              )
            }
          />
        )}
      </HStack>
      {erased ? (
        <Text as="p">Resultatet är raderat.</Text>
      ) : content.isPending || content.isFetching ? (
        <Text role="status">Hämtar dokumentet …</Text>
      ) : content.isError ? (
        <VStack gap={2}>
          <Text as="p" role="alert">
            {errorMessage(content.error, 'Dokumentet kunde inte hämtas.')}
          </Text>
          <HStack>
            <Button label="Försök igen" variant="secondary" onClick={() => void content.refetch()} />
          </HStack>
        </VStack>
      ) : (
        <DocumentSurface
          key={`${bundle.revision}:${document.id}:${document.revision}`}
          bytes={content.data}
          document={document}
        />
      )}
    </VStack>
  );
}

/**
 * How far a running run has come (D166, amended 2026-12-03), as the source says it: Astryx's `ProgressBar`, the one
 * documented progress indicator for a task whose amount of work is known, determinate at `done` of `of`, named by the
 * tool that runs, its value said in words and never as a percentage the page would invent (`progressCount`); and one
 * line of plain text under it, the step's name as the source's author wrote it, with the count. The name is another
 * system's text: a string child, never Markdown or HTML, and it wraps within the panel however long its words are.
 */
export function RunProgress({ name, progress }: { name: string; progress: ToolProgress }) {
  const count = progressCount(progress);
  return (
    <VStack gap={2}>
      <ProgressBar
        label={`${name} körs`}
        isLabelHidden
        value={progress.done}
        max={progress.of}
        formatValueLabel={() => count}
      />
      <Text type="supporting">{progressLine(progress)}</Text>
    </VStack>
  );
}

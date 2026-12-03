import {
  Button,
  Divider,
  HStack,
  Icon,
  LinkIcon,
  PrinterIcon,
  Text,
  Toolbar,
  VStack,
  useClipboard,
  useToast,
} from '@clew/ui';
import { stockholmDate } from '@clew/contracts';

/** The page's buttons by name, and the toolbar's (D167 item 8). */
export const READER_TOOLS = 'Sidans verktyg';
export const SHARE = 'Dela';
export const PRINT = 'Skriv ut';
/** What a screen reader hears once the address is copied. */
export const COPIED = 'Länken är kopierad';

const day = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A day as the page says it: "2 december 2026", the day in Sweden. */
export const updatedDay = (instant: string) => day.format(new Date(stockholmDate(instant) + 'T12:00:00Z'));

/**
 * The row under a guidance page's text (D167 item 8, the design proposal): when the page last changed, which is when its
 * entrance was published, since a page is published with its entrance; then Astryx's `Toolbar` with "Dela", which copies
 * the page's address (`href`, the page's whole address as the reader has it) and says so (Astryx's `useClipboard`, a
 * polite announcement), and "Skriv ut", the browser's print.
 * No favourite: nothing in Clew keeps one. The row wraps under 320 px, the toolbar under the date.
 */
export function ReaderRow({ href, publishedAt }: { href: string; publishedAt?: string | undefined }) {
  const { copy, isCopied } = useClipboard({ announce: COPIED });
  const toast = useToast();
  const share = () =>
    void copy(href).then(ok => {
      if (!ok)
        toast({
          type: 'error',
          body: 'Länken kunde inte kopieras. Kopiera adressen i webbläsarens adressfält.',
          uniqueID: 'reader-share',
        });
    });
  return (
    <VStack gap={4}>
      <Divider />
      <HStack gap={4} vAlign="center" justify="between" wrap="wrap">
        {publishedAt ? (
          <Text type="supporting" color="secondary">
            Senast uppdaterad {updatedDay(publishedAt)}
          </Text>
        ) : null}
        <Toolbar
          label={READER_TOOLS}
          startContent={
            <>
              <Button
                variant="secondary"
                size="sm"
                label={SHARE}
                icon={<Icon icon={isCopied ? 'check' : LinkIcon} />}
                onClick={share}
              />
              <Button
                variant="secondary"
                size="sm"
                label={PRINT}
                icon={<Icon icon={PrinterIcon} />}
                onClick={() => window.print()}
              />
            </>
          }
        />
      </HStack>
    </VStack>
  );
}

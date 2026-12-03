import { Banner, Icon, LightBulbIcon, VisuallyHidden } from '@clew/ui';
import type { BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';

type Tone = BlockOf<'notice'>['tone'];
/**
 * Each tone as Astryx's banner draws it and as it is said (the contract's words for it): something important to know
 * is the information banner, a warning the warning banner, and a tip the success banner with a light bulb in place of
 * its tick. The banner's icon is drawn for the eye alone, so the tone's word is said before the title.
 */
const TONES: Record<Tone, { status: 'info' | 'success' | 'warning'; word: string }> = {
  info: { status: 'info', word: 'Viktigt att veta' },
  tip: { status: 'success', word: 'Tips' },
  warning: { status: 'warning', word: 'Varning' },
};

/**
 * A notice (D165 item 3; board 12 draws one of each of two tones): Astryx's `Banner`, open, its title and the text under
 * it. Nothing in it moves or can be put away: it is part of the page.
 */
export function NoticeBlock({ block, level }: { block: BlockOf<'notice'>; level: 2 | 3 }) {
  const tone = TONES[block.tone];
  return (
    <Banner
      status={tone.status}
      {...(block.tone === 'tip' ? { icon: <Icon icon={LightBulbIcon} /> } : {})}
      title={
        <>
          <VisuallyHidden>{`${tone.word}: `}</VisuallyHidden>
          {block.title}
        </>
      }
      {...(block.text ? { description: <PageMarkdown level={level}>{block.text}</PageMarkdown> } : {})}
      collapsible={false}
    />
  );
}

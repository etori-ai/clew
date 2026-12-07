import { useId, useRef } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import './inline-text.css';

/**
 * Text written where it stands (D169; the product owner's exception of 2026-12-04, recorded in D130): Astryx has no
 * field that reads as the text it holds (`bun run astryx search` for in-place editing finds none, and `TextInput` has
 * no quiet variant), so this one is Clew's own. A native `<input>` named by `label`, drawn as the heading or the line it
 * holds (`kind`) in Astryx's tokens alone (`inline-text.css`): a dashed rule under it says it can be written in, the
 * pointer over it Astryx's hover overlay, the focus Astryx's focus ring. Every keystroke is the value at once
 * (`onChange`); Enter keeps what is written and Escape puts back what the field held when the focus came, and the
 * focus stays. `problem` stands under it and marks it invalid; `waiting` keeps it from being written and says why on
 * hover and focus, as an Astryx field's `disabledMessage` does.
 *
 * It is a field, not a heading: where it stands for a heading, the page keeps the heading in its outline (a section's
 * heading drawn visually hidden by `BoardSection`).
 */
export function InlineText({
  id,
  label,
  value,
  kind,
  placeholder,
  problem,
  waiting,
  onChange,
}: {
  id: string;
  /** What the field is named for assistive technology: "Rubrik för avsnittet Verktyg". */
  label: string;
  value: string;
  kind: 'heading' | 'line';
  placeholder?: string | undefined;
  /** Why what it holds cannot be saved, under it. */
  problem?: string | undefined;
  /** Why nothing may be written now. */
  waiting?: string | undefined;
  onChange: (value: string) => void;
}) {
  const ids = useId();
  const held = useRef(value);
  const described = [problem ? `${ids}-problem` : null, waiting ? `${ids}-waiting` : null].filter(Boolean).join(' ');
  const field = (
    <input
      id={id}
      className={`clew-inline-text clew-inline-text--${kind}`}
      type="text"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      autoComplete="off"
      readOnly={!!waiting}
      aria-disabled={waiting ? true : undefined}
      aria-invalid={problem ? true : undefined}
      aria-describedby={described || undefined}
      onFocus={() => {
        held.current = value;
      }}
      onChange={event => {
        if (!waiting) onChange(event.target.value);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          held.current = value;
        } else if (event.key === 'Escape' && value !== held.current) {
          // Put back what was there; the Escape goes no further, so a dialog or a fold around it stays open.
          event.preventDefault();
          event.stopPropagation();
          onChange(held.current);
        }
      }}
    />
  );
  return (
    <VStack gap={0.5}>
      {waiting ? (
        <Tooltip content={waiting} hasHoverIndication={false}>
          {field}
        </Tooltip>
      ) : (
        field
      )}
      {waiting && (
        <VisuallyHidden>
          <span id={`${ids}-waiting`}>{waiting}</span>
        </VisuallyHidden>
      )}
      {problem && (
        <Text id={`${ids}-problem`} type="supporting" color="error">
          {problem}
        </Text>
      )}
    </VStack>
  );
}

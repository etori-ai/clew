/**
 * The values Clew's theme adds to Astryx's components (`theme.ts`, Astryx's documented `prop:value` extension), typed
 * here in one place so a component's prop accepts them. A value is declared here in the change that adds it to the
 * theme and removed in the change that removes it; nothing else in the repository augments an Astryx module.
 */

declare module '@astryxdesign/core/Card' {
  interface CardVariantMap {
    /** A figure that needs the person: the card's ground with an error-coloured outline (D54, `figure.tsx`). */
    alert: true;
    /** A row that needs the person: the ground's colour with an edge in its status colour (D130, `status-row.tsx`). */
    'row-error': true;
    'row-warning': true;
    'row-info': true;
    'row-success': true;
    'row-neutral': true;
    /** A row the assistant made: its edge in the assistant's purple (D167, the web app's `drafted.tsx`). */
    'row-ai': true;
    /** Hem's ask pill and the round mark at its start (D130, the web app's `start.tsx`). */
    ask: true;
    'ai-mark': true;
    /** The service card's arrow: Astryx's arrow in a round quiet surface, a mark and not a button (D167 item 7). */
    'service-arrow': true;
    /** A service card that is coming and leads nowhere yet: no ground, a dashed edge (D167 item 7). */
    coming: true;
  }
}

declare module '@astryxdesign/core/Badge' {
  interface BadgeVariantMap {
    /** What the assistant made, as a status: light purple with a thin purple edge (D167, "Förslag, inte bokat"). */
    ai: true;
  }
}

declare module '@astryxdesign/core/Button' {
  interface ButtonVariantMap {
    /** The assistant's own button: a pill in the assistant's light purple with a thin purple border (D130, D167). */
    ai: true;
  }
}

declare module '@astryxdesign/core/theme' {
  interface CustomTextTypes {
    /** A label in small capitals: a key figure's, a register's column heading (D130, `key-figure.tsx`). */
    eyebrow: true;
  }
}

declare module '@astryxdesign/core/Text' {
  interface TextColorMap {
    /** The status colours as text colours, for a key figure's value; its word stands beside it (1.4.1). */
    success: true;
    warning: true;
    error: true;
  }
}

export {};

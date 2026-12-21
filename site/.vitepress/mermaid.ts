type Token = { info: string; content: string; map?: [number, number] };
type Render = (
  tokens: Token[],
  index: number,
  options: unknown,
  env: { relativePath?: string },
  self: unknown,
) => string;
type Markdown = { renderer: { rules: Record<string, Render | undefined> } };

/** Per-render options keep two diagrams or a theme switch from changing each other's colours. */
export function diagramConfig(dark: boolean) {
  return { securityLevel: 'strict', theme: dark ? 'dark' : 'default' } as const;
}

/** Check exactly the fences VitePress publishes, including those from Markdown includes. */
export function mermaidDiagrams() {
  const sources = new Map<string, string>();

  function configure(md: Markdown) {
    const fence = md.renderer.rules.fence!;
    let count = 0;
    md.renderer.rules.fence = (tokens, index, options, env, self) => {
      const token = tokens[index]!;
      if (token.info.trim() !== 'mermaid') return fence(tokens, index, options, env, self);
      sources.set(`${env.relativePath}:${(token.map?.[0] ?? 0) + 1}`, token.content);
      return `<Mermaid id="mermaid-${++count}" code="${encodeURIComponent(token.content)}" />\n`;
    };
  }

  // Mermaid 13 can render without a DOM. Keep the source in the static page for readers without JavaScript.
  async function check() {
    const { render } = await import('mermaid');
    for (const [location, source] of sources) {
      try {
        await render('check', source, { config: diagramConfig(false) });
        await render('check', source, { config: diagramConfig(true) });
      } catch (cause) {
        throw new Error(`Cannot render diagram in ${location}`, { cause });
      }
    }
    console.info(`Checked ${sources.size} Mermaid diagrams in light and dark mode.`);
  }

  return { configure, check };
}

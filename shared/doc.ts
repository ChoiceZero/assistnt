export type Block = { kind: 'title' | 'section' | 'item' | 'step' | 'text'; text: string }

/**
 * The documents people also read on GitHub, cut into pieces that can be translated one by one.
 * shortcut: one line per paragraph or point, `##` headings and `**bold**`; a full Markdown library if they need more.
 */
export const blocks = (doc: string): Block[] => doc.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
  const [, mark, text] = /^(# |## |- |\d+\. )?(.*)$/.exec(line)!
  return { kind: mark === '# ' ? 'title' : mark === '## ' ? 'section' : mark === '- ' ? 'item' : mark ? 'step' : 'text', text }
})

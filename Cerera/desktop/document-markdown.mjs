import MarkdownIt from 'markdown-it';

export const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true }).disable('image');
markdown.validateLink = url => /^https?:\/\//i.test(url);
markdown.core.ruler.after('inline', 'underline', state => {
  for (const inline of state.tokens) {
    if (inline.type !== 'inline') continue;
    inline.children = inline.children.flatMap(token => {
      if (token.type !== 'text' || !token.content.includes('++')) return [token];
      return token.content.split(/(\+\+[^+\n]+\+\+)/g).filter(Boolean).flatMap(part => {
        const value = new state.Token('text', '', 0);
        if (!part.startsWith('++') || !part.endsWith('++') || part.length <= 4) { value.content = part; return [value]; }
        value.content = part.slice(2, -2);
        return [new state.Token('u_open', 'u', 1), value, new state.Token('u_close', 'u', -1)];
      });
    });
  }
});

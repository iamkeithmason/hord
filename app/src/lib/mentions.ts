// Notion's page mentions came across in the import as raw tags: <mention url="…">Title</mention>. They read as
// links: a markdown link where markdown is drawn, the title alone where only plain text fits (a table cell, a card).
const TAG = /<mention\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mention>)/g;
const urlOf = (attrs: string) => /\burl="([^"]*)"/.exec(attrs)?.[1] ?? "";

export const mentionsToMarkdown = (text: string) =>
  text.includes("<mention") ? text.replace(TAG, (_, attrs: string, label = "") => {
    const url = urlOf(attrs), name = label.trim().replace(/([[\]])/g, "\\$1");
    return url ? `[${name || url}](${url})` : name;
  }) : text;

export const mentionsToPlain = (text: string) =>
  text.includes("<mention") ? text.replace(TAG, (_, attrs: string, label = "") => label.trim() || urlOf(attrs)) : text;

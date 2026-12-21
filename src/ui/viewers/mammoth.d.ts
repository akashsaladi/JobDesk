// mammoth's ready-made browser build (it bundles its own Buffer and zip code), so
// Vite doesn't have to deal with the Node parts of the main package.
declare module "mammoth/mammoth.browser.js" {
  type Message = { type: "warning" | "error"; message: string };
  export function convertToHtml(input: { arrayBuffer: ArrayBuffer }, options?: { ignoreEmptyParagraphs?: boolean; styleMap?: string | string[] }): Promise<{ value: string; messages: Message[] }>;
  const mammoth: { convertToHtml: typeof convertToHtml };
  export default mammoth;
}

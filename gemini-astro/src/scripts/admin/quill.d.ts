// Minimal typings for Quill 1.x (the package ships none), covering only what
// the project editor uses.
declare module 'quill' {
  interface QuillOptions {
    theme?: string;
    placeholder?: string;
    modules?: Record<string, unknown>;
  }
  export default class Quill {
    constructor(container: Element, options?: QuillOptions);
    root: HTMLElement;
    clipboard: { convert(html: string): unknown };
    setContents(delta: unknown, source?: string): void;
    getText(): string;
    on(event: 'text-change', handler: (delta: unknown, oldDelta: unknown, source: string) => void): void;
  }
}

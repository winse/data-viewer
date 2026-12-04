export * from './shell';
export * from './tabular';

declare global {
  interface Window {
    vscode?: {
      postMessage: (message: Record<string, unknown>) => void;
    };
  }
}

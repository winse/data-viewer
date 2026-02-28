/**
 * Hook to communicate with VS Code extension host
 */
export function useVscodeMessage() {
    const postMessage = (message: { type: string; data?: unknown }) => {
        if (window.vscode) {
            window.vscode.postMessage(message);
        }
    };

    return { postMessage };
}
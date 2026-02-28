import { useState, useEffect, useMemo } from 'react';

export interface UseDataViewerReturn {
    schema: any;
    records: any[];
    header: string[];
    loading: boolean;
    error: string | null;
    progress: number;
    total: number;
    filteredRecords: any[];
}

/**
 * Generic hook for loading data from a VS Code webview extension.
 * Works identically for Avro, Parquet and other data viewers.
 * 
 * @param label Optional label for log messages (e.g. 'Avro', 'Parquet')
 */
export function useDataViewer(label = 'DataViewer'): UseDataViewerReturn {
    const [schema, setSchema] = useState<any>(null);
    const [records, setRecords] = useState<any[]>([]);
    const [header, setHeader] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [progress, setProgress] = useState(0);
    const [total, setTotal] = useState(0);

    useEffect(() => {
        console.log(`[${label}] Initializing...`);

        const handleMessage = (event: MessageEvent) => {
            const message = event.data;

            switch (message.type) {
                case 'loading':
                    setLoading(true);
                    setProgress(message.progress || 0);
                    break;

                case 'metadata':
                    setSchema(message.schema);
                    break;

                case 'data':
                    setSchema(message.schema);
                    setRecords(message.records);
                    setHeader(message.header);
                    setTotal(message.total);
                    setLoading(false);
                    setError(null);
                    break;

                case 'progress':
                    setProgress(message.current);
                    break;

                case 'error':
                    console.error(`[${label}] Error:`, message.message);
                    setError(message.message);
                    setLoading(false);
                    break;
            }
        };

        window.addEventListener('message', handleMessage);

        // Request data from the extension
        window.vscode?.postMessage({ type: 'getData' });

        return () => {
            window.removeEventListener('message', handleMessage);
        };
    }, [label]);

    const filteredRecords = useMemo(() => {
        return records;
    }, [records]);

    return {
        schema,
        records,
        header,
        loading,
        error,
        progress,
        total,
        filteredRecords,
    };
}

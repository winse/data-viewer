import {
    Button,
    ButtonGroup,
    Divider,
    Navbar,
    NonIdealState,
    ProgressBar,
    Spinner,
    Tag,
} from '@blueprintjs/core';
import React, { useState } from 'react';
import { type UseDataViewerReturn } from '../hooks/useDataViewer';
import { useIsDarkTheme } from '../hooks/useTheme';

export interface DataViewerAppProps {
    /** Display label, e.g. "Avro" or "Parquet" */
    label: string;
    /** Custom schema panel component */
    schemaPanel: React.ReactNode;
    /** Custom records panel component */
    recordsPanel: React.ReactNode;
    /** Data hook return value */
    data: UseDataViewerReturn;
}

/**
 * Generic data viewer shell providing the toolbar, layout modes, and loading/error states.
 * Consumers supply their own schema and records panels.
 */
export const DataViewerApp: React.FC<DataViewerAppProps> = ({
    label,
    schemaPanel,
    recordsPanel,
    data,
}) => {
    const [viewMode, setViewMode] = useState<'both' | 'schema' | 'records'>('both');
    const [leftWidth, setLeftWidth] = useState(30);
    const [isResizing, setIsResizing] = useState(false);
    const viewModePreferenceReceivedRef = React.useRef(false);

    const { loading, error, schema, records, progress, total, filteredRecords } = data;

    // Listen for initial viewMode from extension
    React.useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            const message = event.data;
            if (message && message.type === 'viewModePreference' && message.viewMode) {
                setViewMode(message.viewMode as 'both' | 'schema' | 'records');

                setTimeout(() => {
                    viewModePreferenceReceivedRef.current = true;
                }, 0);
            }
        };
        window.addEventListener('message', handleMessage);

        window.vscode?.postMessage({ type: 'getViewModePreference' });

        return () => window.removeEventListener('message', handleMessage);
    }, []);

    // Save viewMode when it changes
    React.useEffect(() => {
        if (window.vscode && viewModePreferenceReceivedRef.current) {
            window.vscode.postMessage({ type: 'saveViewModePreference', viewMode });
        }
    }, [viewMode]);

    const handleMouseMove = React.useCallback((e: MouseEvent) => {
        if (!isResizing) return;

        const newWidth = (e.clientX / window.innerWidth) * 100;
        if (newWidth > 15 && newWidth < 85) {
            setLeftWidth(newWidth);
        }
    }, [isResizing]);

    const handleMouseUp = React.useCallback(() => {
        setIsResizing(false);
    }, []);

    React.useEffect(() => {
        if (isResizing) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
        }

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isResizing, handleMouseMove, handleMouseUp]);

    const handleExport = (format: 'csv' | 'json') => {
        if (window.vscode) {
            window.vscode.postMessage({
                type: format === 'csv' ? 'exportCSV' : 'exportJSON',
                data: filteredRecords,
            });
        }
    };

    if (loading) {
        return (
            <div className="loading-container">
                <Spinner size={50} />
                <div className="loading-text">Loading {label} data...</div>

                {progress > 0 && progress < total && (
                    <ProgressBar
                        value={total > 0 ? progress / total : 0}
                        intent="primary"
                        stripes={false}
                    />
                )}

                <Tag minimal>
                    {progress} / {total}
                </Tag>
            </div>
        );
    }

    if (error) {
        return (
            <NonIdealState
                icon="error"
                title={`Error Loading ${label} File`}
                description={error}
            />
        );
    }

    if (!schema && !records.length) {
        return (
            <NonIdealState
                icon="search"
                title="No Data"
                description={`No ${label} data found in this file.`}
            />
        );
    }

    return (
        <div
            className="app-container"
            style={{ '--left-width': `${leftWidth}%` } as React.CSSProperties}
        >
            <Navbar className="app-navbar">
                <Navbar.Group align="left">
                    <ButtonGroup>
                        <Button
                            icon="exchange"
                            active={viewMode === 'both'}
                            onClick={() => setViewMode('both')}
                            title="Split View"
                        />
                        <Button
                            icon="document"
                            active={viewMode === 'schema'}
                            onClick={() => setViewMode('schema')}
                            title="Schema ONLY"
                        />
                        <Button
                            icon="th"
                            active={viewMode === 'records'}
                            onClick={() => setViewMode('records')}
                            title="Records ONLY"
                        />
                    </ButtonGroup>
                </Navbar.Group>
                <Navbar.Group align="right">
                    <ButtonGroup minimal>
                        <Button icon="export" intent="primary" onClick={() => handleExport('csv')}  >
                            CSV
                        </Button>
                        <Button icon="code" intent="primary" onClick={() => handleExport('json')}  >
                            JSON
                        </Button>
                    </ButtonGroup>
                </Navbar.Group>
            </Navbar>

            <div className={`main-content mode-${viewMode}`}>
                {(viewMode === 'both' || viewMode === 'schema') && (
                    <div className="panel schema-section">
                        {schemaPanel}
                    </div>
                )}

                {viewMode === 'both' && (
                    <Divider
                        className={`resize-divider ${isResizing ? 'is-resizing' : ''}`}
                        onMouseDown={(e) => {
                            e.preventDefault();

                            setIsResizing(true);
                        }}
                    />
                )}

                {(viewMode === 'both' || viewMode === 'records') && (
                    <div className="panel records-section">
                        {recordsPanel}
                    </div>
                )}
            </div>
        </div>
    );
};

export interface ThemedDataViewerProps {
    children: React.ReactNode;
}

/**
 * Wraps children with the correct Blueprint dark/light theme class based on VS Code theme.
 */
export const ThemedDataViewer: React.FC<ThemedDataViewerProps> = ({ children }) => {
    const isDark = useIsDarkTheme();
    return <div className={isDark ? 'bp6-dark' : ''}>{children}</div>;
};

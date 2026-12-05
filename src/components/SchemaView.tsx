import { Button, Collapse, Icon, Section, SectionCard, Tag, Tooltip } from '@blueprintjs/core';
import Prism from 'prismjs';
import 'prismjs/components/prism-json';
import React, { useEffect, useState } from 'react';

export type SchemaViewMode = 'fields' | 'json';

export interface SchemaField {
  name: string;
  type: string;
  children?: SchemaField[];
  [key: string]: unknown;
}

export interface SchemaViewProps {
  extraInfo?: React.ReactNode;

  schema: unknown;

  onCopySchema?: () => void;

  /** 启用复杂类型（嵌套结构）的树形展示 */
  enableComplexTypes?: boolean;
  /** 额外的元数据信息（如 Parquet row groups） */
  metadata?: Record<string, unknown>;
}

interface TypeInfo {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon: any;
  tone: 'number' | 'date' | 'bool' | 'string' | 'complex';
}

const getObjectChildren = (node: unknown): Record<string, unknown>[] => {
  if (!node || typeof node !== 'object') return [];

  const record = node as Record<string, unknown>;
  if (Array.isArray(record.children)) return record.children as Record<string, unknown>[];
  if (Array.isArray(record.fields)) return record.fields as Record<string, unknown>[];

  return [];
};

const isNullSchemaType = (type: unknown): boolean => {
  if (type === 'null') return true;
  if (type && typeof type === 'object') {
    return (type as Record<string, unknown>).type === 'null';
  }
  return false;
};

const getNonNullUnionBranches = (types: unknown[]): unknown[] => {
  return types.filter((branch) => !isNullSchemaType(branch));
};

const normalizeType = (type: unknown): string => {
  if (typeof type === 'string') return type;

  if (Array.isArray(type)) {
    const nonNullBranches = getNonNullUnionBranches(type);
    if (nonNullBranches.length === 1 && nonNullBranches.length < type.length) {
      const baseType = normalizeType(nonNullBranches[0]);
      return baseType.endsWith('?') ? baseType : `${baseType}?`;
    }
    return JSON.stringify(type);
  }

  if (type && typeof type === 'object') {
    const record = type as Record<string, unknown>;
    const typeValue = record.type;
    if (typeof typeValue === 'string') {
      if (typeValue === 'array') {
        const itemType = normalizeType(record.items);
        return `${itemType}[]`;
      }
      return typeValue;
    }

    return JSON.stringify(type);
  }

  return 'unknown';
};

const extractNestedChildrenFromType = (type: unknown): Record<string, unknown>[] => {
  if (Array.isArray(type)) {
    for (const branch of getNonNullUnionBranches(type)) {
      const nested = extractNestedChildrenFromType(branch);
      if (nested.length > 0) return nested;
    }
    return [];
  }

  if (!type || typeof type !== 'object') return [];

  const record = type as Record<string, unknown>;
  const directChildren = getObjectChildren(record);
  if (directChildren.length > 0) return directChildren;

  if (record.items !== undefined) {
    const itemChildren = extractNestedChildrenFromType(record.items);
    if (itemChildren.length > 0) return itemChildren;
  }

  if (record.values !== undefined) {
    const valueChildren = extractNestedChildrenFromType(record.values);
    if (valueChildren.length > 0) return valueChildren;
  }

  if (record.type !== undefined && record.type !== type) {
    const nestedTypeChildren = extractNestedChildrenFromType(record.type);
    if (nestedTypeChildren.length > 0) return nestedTypeChildren;
  }

  return [];
};

const normalizeField = (field: unknown, fallbackName: string): SchemaField => {
  const record = (field && typeof field === 'object' ? field : {}) as Record<string, unknown>;
  const directChildren = getObjectChildren(record);
  const nestedChildren = directChildren.length > 0 ? directChildren : extractNestedChildrenFromType(record.type);
  const normalizedChildren = nestedChildren.map((child, idx) => normalizeField(child, `field-${idx}`));

  return {
    ...record,
    name: typeof record.name === 'string' && record.name ? record.name : fallbackName,
    type: normalizeType(record.type),
    children: normalizedChildren.length > 0 ? normalizedChildren : undefined,
  } as SchemaField;
};

const getTypeTag = (type: string): TypeInfo => {
  const normalizedType = String(type || '').toLowerCase();
  if (normalizedType.includes('[]') || normalizedType.includes('array') || normalizedType.includes('list')) {
    return { icon: 'array', tone: 'complex' };
  }
  if (normalizedType.includes('record') || normalizedType.includes('struct')) {
    return { icon: 'curly-braces', tone: 'complex' };
  }
  if (normalizedType.includes('map')) {
    return { icon: 'map', tone: 'complex' };
  }
  if (normalizedType.includes('bytes') || normalizedType.includes('binary')) {
    return { icon: 'binary-number', tone: 'number' };
  }
  if (normalizedType.includes('binary')) {
    return { icon: 'binary-number', tone: 'number' };
  }
  if (normalizedType.includes('timestamp')) {
    return { icon: 'time', tone: 'date' };
  }
  if (normalizedType.includes('date')) {
    return { icon: 'calendar', tone: 'date' };
  }
  if (normalizedType.includes('bool')) {
    return { icon: 'segmented-control', tone: 'bool' };
  }
  if (normalizedType.includes('float') || normalizedType.includes('double') || normalizedType.includes('decimal')) {
    return { icon: 'floating-point', tone: 'number' };
  }
  if (
    normalizedType.includes('byte')
    || normalizedType.includes('short')
    || normalizedType.includes('int')
    || normalizedType.includes('long')
    || normalizedType.includes('uint')
  ) {
    return { icon: 'numerical', tone: 'number' };
  }
  // Handle union types (e.g., "unionType" or ["string", "null"])
  if (normalizedType.includes('union') || type.startsWith('[')) {
    return { icon: 'issue', tone: 'complex' };
  }
  // Handle enum
  if (normalizedType.includes('enum')) {
    return { icon: 'citation', tone: 'string' };
  }
  return { icon: 'citation', tone: 'string' };
};

export const SchemaView: React.FC<SchemaViewProps> = ({
  schema,
  onCopySchema,
  extraInfo,
  enableComplexTypes = true,
  metadata
}) => {
  const [viewMode, setViewMode] = useState<SchemaViewMode>('fields');
  const [expandedFields, setExpandedFields] = useState<Set<string>>(new Set());
  const jsonCodeRef = React.useRef<HTMLElement | null>(null);

  const jsonSchema = schema ? JSON.stringify(schema, null, 2) : '{}';

  const fields = React.useMemo(() => {
    const rootChildren = getObjectChildren(schema);
    return rootChildren.map((field, idx) => normalizeField(field, `field-${idx}`));
  }, [schema]);

  useEffect(() => {
    if (viewMode !== 'json' || !jsonCodeRef.current) return;

    const rafId = window.requestAnimationFrame(() => {
      if (jsonCodeRef.current) {
        Prism.highlightElement(jsonCodeRef.current);
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [viewMode, jsonSchema]);

  const handleCopySchema = () => {
    navigator.clipboard.writeText(jsonSchema).then(() => {
      if (window.vscode) {
        window.vscode.postMessage({ type: 'showNotification', message: 'Schema copied to clipboard', level: 'info' });
      }
      onCopySchema?.();
    });
  };

  const getColumnCount = () => {
    return fields.length;
  };

  // Toggle field expansion for nested types
  const toggleFieldExpansion = (fieldPath: string) => {
    setExpandedFields(prev => {
      const next = new Set(prev);
      if (next.has(fieldPath)) {
        next.delete(fieldPath);
      } else {
        next.add(fieldPath);
      }
      return next;
    });
  };

  const renderFieldRows = (items: SchemaField[], depth = 0, parentPath = ''): React.ReactNode => {
    return items.map((field: SchemaField, index: number) => {
      const fieldId = field?.name || `field-${index}`;
      const fieldPath = `${parentPath}/${fieldId}-${index}`;
      const typeInfo = getTypeTag(field.type);
      const hasChildren = Boolean(field.children && field.children.length > 0);
      const isExpanded = expandedFields.has(fieldPath);

      return (
        <div key={fieldPath} className="schema-field-item">
          <div
            className={`schema-field-row ${depth > 0 ? 'schema-field-child' : ''}`}
            style={{ paddingLeft: `${12 + depth * 24}px` }}
            onClick={() => hasChildren && enableComplexTypes && toggleFieldExpansion(fieldPath)}
          >
            {hasChildren && enableComplexTypes ? (
              <Icon
                icon={isExpanded ? 'chevron-down' : 'chevron-right'}
                size={12}
                className="expand-icon"
              />
            ) : (
              <span className="expand-icon-placeholder" />
            )}
            <Tooltip content={field?.type || 'Unknown type'} placement="right">
              <span className={`schema-field-type ${typeInfo.tone}`}>
                <Icon icon={typeInfo.icon} size={12} />
              </span>
            </Tooltip>
            <span className="schema-field-name">{field?.name || '(unnamed)'}</span>
            <Tag minimal className="schema-field-type-tag">{field.type}</Tag>
          </div>

          {hasChildren && enableComplexTypes && (
            <Collapse isOpen={isExpanded}>
              <div className="schema-field-children">
                {renderFieldRows(field.children!, depth + 1, fieldPath)}
              </div>
            </Collapse>
          )}
        </div>
      );
    });
  };

  // Render fields list view with expandable nested types
  const renderFieldsView = () => {
    if (fields.length === 0) {
      return <div className="schema-empty">No fields in schema</div>;
    }

    return (
      <div className="schema-field-list">
        {renderFieldRows(fields)}
      </div>
    );
  };

  return (
    <Section
      title="Schema"
      icon={<Icon icon="document" size={14} />}
      rightElement={(
        <>
          <Button
            minimal
            small
            icon={<Icon icon={viewMode === 'fields' ? 'list' : 'code'} size={12} />}
            title={viewMode === 'fields' ? 'Switch to JSON' : 'Switch to fields'}
            onClick={() => setViewMode(prev => (prev === 'fields' ? 'json' : 'fields'))}
          />
          <Button
            minimal
            small
            icon={<Icon icon="duplicate" size={12} />}
            onClick={handleCopySchema}
          />
        </>
      )}
      className="panel schema-section-container"
    >
      <SectionCard padded={false} className="panel-card schema-section-card">
        <div className="schema-content">
          {viewMode === 'fields' && renderFieldsView()}

          {viewMode === 'json' && (
            <pre><code ref={jsonCodeRef} className="language-json">{jsonSchema}</code></pre>
          )}
        </div>
      </SectionCard>
      <div className="panel-footer" style={{ flexShrink: 0 }}>
        <Tag>Columns: {getColumnCount()}</Tag>
        {extraInfo}
        {/* Render metadata info if provided */}
        {metadata && Object.entries(metadata).map(([key, value]) => (
          <Tag key={key} intent="primary">{key}: {String(value)}</Tag>
        ))}
      </div>
    </Section>
  );
};

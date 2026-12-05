import React, { createContext, useContext, useMemo, useState } from 'react';

export type Locale = 'en' | 'zh';

const MESSAGES: Record<Locale, Record<string, string>> = {
  en: {
    'mode.client': 'In-Memory',
    'mode.streaming': 'Streaming',
    'view.both': 'Split',
    'view.schema': 'Schema',
    'view.records': 'Data',
    'view.metadata': 'Metadata',
    'search.placeholder': 'Search…',
    'search.title': 'Search',
    'filter.title': 'Filter expression',
    'expression.placeholder': 'Filter expr (e.g. amount > 100 && status != "FAILED")',
    'export.button': 'Export',
    'export.csv': 'Export CSV',
    'export.json': 'Export JSON',
    'export.jsonl': 'Export JSONL',
    'export.filtered': 'Filtered',
    'export.all': 'All',
    'copy.tsv': 'Copy as TSV (Ctrl/Cmd+C)',
    'copy.csv': 'Copy as CSV',
    'copy.json': 'Copy as JSON',
    'copy.markdown': 'Copy as Markdown',
    'copy.sqlIn': 'Copy as SQL IN (...)',
    'edit.modeToggle': 'Staging Edit Mode (Double-click or F2 on any cell to edit)',
    'edit.inlineCell': 'Edit Cell Inline (Double-Click / F2)',
    'edit.setNull': 'Set Cell to NULL',
    'edit.cut': 'Cut Selection to NULL (Ctrl/Cmd+X)',
    'edit.paste': 'Paste Block (Ctrl/Cmd+V)',
    'edit.resetAll': 'Discard Staged Edits',
    'edit.modifiedCells': 'edited',
    'edit.undo': 'Undo',
    'edit.redo': 'Redo',
    'edit.nothingToUndo': 'Nothing to undo',
    'edit.nothingToRedo': 'Nothing to redo',
    'edit.copyGuard': 'Selection exceeds 10,000 cells — use Stream Export instead',
    'edit.enableHint': 'Enable Staging Edit Mode (pencil icon or double-click cell) to paste or cut',
    'edit.binaryUnsupported': 'Binary cells are read-only and cannot be edited inline',
    'pin.column': 'Pin up to this column',
    'unpin.columns': 'Unpin columns',
    'preview.title': 'Cell Preview',
    'preview.tree': 'Tree',
    'preview.raw': 'Raw',
    'preview.binary': 'Binary',
    'preview.timestamp': 'Timestamp',
    'profile.title': 'Column Profile',
    'profile.nullRate': 'Null Rate',
    'profile.distinct': 'Distinct',
    'profile.min': 'Min',
    'profile.max': 'Max',
    'profile.mean': 'Mean',
    'profile.clickToFilter': 'Click a bar to filter by value',
    'pagination.pageSize': 'Rows',
    'pagination.total': 'rows',
    'pagination.of': '/',
    'status.rows': 'rows',
    'status.matched': 'matched',
    'status.pruned': 'Pruned RGs',
    'empty.noRecords': 'No matching records',
    'loading.data': 'Loading data…',
    'error.title': 'Failed to load data',
  },
  zh: {
    'mode.client': '内存模式',
    'mode.streaming': '流式模式',
    'view.both': '分屏',
    'view.schema': '结构',
    'view.records': '数据',
    'view.metadata': '元数据',
    'search.placeholder': '搜索…',
    'search.title': '搜索',
    'filter.title': '表达式过滤',
    'expression.placeholder': '表达式过滤（如 amount > 100 && status != "FAILED"）',
    'export.button': '复制 / 导出',
    'export.csv': '导出 CSV',
    'export.json': '导出 JSON',
    'export.jsonl': '导出 JSONL',
    'export.filtered': '当前筛选',
    'export.all': '全部行',
    'copy.tsv': '复制为 TSV (Ctrl/Cmd+C)',
    'copy.csv': '复制为 CSV',
    'copy.json': '复制为 JSON',
    'copy.markdown': '复制为 Markdown 表格',
    'copy.sqlIn': '复制为 SQL IN (...)',
    'edit.modeToggle': '暂存编辑模式（双击单元格或按 F2 即可内联修改，支持导出）',
    'edit.inlineCell': '内联编辑单元格 (双击 / F2)',
    'edit.setNull': '置为 NULL',
    'edit.cut': '剪切选区并置为 NULL (Ctrl/Cmd+X)',
    'edit.paste': '粘贴块数据 (Ctrl/Cmd+V)',
    'edit.resetAll': '还原全部修改',
    'edit.modifiedCells': '处修改',
    'edit.undo': '撤销',
    'edit.redo': '重做',
    'edit.nothingToUndo': '没有可撤销的操作',
    'edit.nothingToRedo': '没有可重做的操作',
    'edit.copyGuard': '选区超过 10,000 个单元格，请使用流式导出',
    'edit.enableHint': '请先点击工具栏铅笔图标（或直接双击单元格）开启“暂存编辑模式”',
    'edit.binaryUnsupported': '二进制单元格不支持直接内联编辑',
    'pin.column': '冻结到此列',
    'unpin.columns': '取消列冻结',
    'preview.title': '单元格预览',
    'preview.tree': '树形',
    'preview.raw': '源码',
    'preview.binary': '二进制',
    'preview.timestamp': '时间戳',
    'profile.title': '列分布画像',
    'profile.nullRate': '空值率',
    'profile.distinct': '唯一值',
    'profile.min': '最小值',
    'profile.max': '最大值',
    'profile.mean': '均值',
    'profile.clickToFilter': '点击柱条一键过滤该值',
    'pagination.pageSize': '每页',
    'pagination.total': '条',
    'pagination.of': '/',
    'status.rows': '行',
    'status.matched': '命中',
    'status.pruned': '已剪枝行组',
    'empty.noRecords': '无匹配记录',
    'loading.data': '正在加载数据…',
    'error.title': '加载失败',
  },
};

export function detectLocale(override?: string): Locale {
  const candidate = (
    override ||
    (typeof document !== 'undefined' ? document.documentElement.lang : '') ||
    (typeof navigator !== 'undefined' ? navigator.language : '') ||
    'en'
  ).toLowerCase();
  return candidate.startsWith('zh') ? 'zh' : 'en';
}

export function translate(locale: Locale, key: string, fallback?: string): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? fallback ?? key;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: (key, fallback) => translate('en', key, fallback),
});

export const I18nProvider: React.FC<{ initialLocale?: string; children: React.ReactNode }> = ({
  initialLocale,
  children,
}) => {
  const [locale, setLocale] = useState<Locale>(() => detectLocale(initialLocale));
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, fallback) => translate(locale, key, fallback),
    }),
    [locale],
  );
  return React.createElement(I18nContext.Provider, { value }, children);
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
